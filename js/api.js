const BASE = 'https://openrouter.ai/api/v1';
// Bons para roleplay, com menos recusas. Aparecem primeiro na busca vazia.
const SUGGESTED = ['aion-labs/aion-3.5', 'aion-labs/aion-2.0', 'thedrummer/cydonia-24b-v4.1', 'cognitivecomputations/dolphin-mistral-24b-venice-edition'];
const THINKING_TOKENS = 4000;
const MESSAGES = {
  401: 'Chave inválida. Confira em Ajustes.',
  402: 'Sem créditos no OpenRouter.',
  403: 'O provedor recusou este conteúdo. Tente outro modelo.',
  404: 'Nenhum provedor atende a este modelo com os seus ajustes de privacidade. Troque o modelo ou desligue a opção.',
  429: 'Muitos pedidos agora. Espere um pouco ou troque de modelo.',
};
const failure = (code, detail) => new Error(MESSAGES[code] || `Erro do modelo (${code}): ${detail || 'sem detalhes'}`);

export async function models() {
  const r = await fetch(`${BASE}/models`);
  if (!r.ok) throw failure(r.status);
  const rank = m => { const i = SUGGESTED.indexOf(m.id); return i < 0 ? SUGGESTED.length : i; };
  return (await r.json()).data
    .filter(m => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'))
    .map(m => ({ id: m.id, name: m.name, context: m.context_length, input: m.pricing?.prompt * 1e6, output: m.pricing?.completion * 1e6,
      suggested: SUGGESTED.includes(m.id), thinking: m.reasoning ? (m.reasoning.supported_efforts?.includes('low') ? 'low' : 'on') : '' }))
    .sort((a, b) => rank(a) - rank(b));
}

// Lê o stream SSE e entrega os pedaços de texto.
export async function* readStream(body) {
  const reader = body.getReader(), decoder = new TextDecoder();
  let buf = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buf += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        const json = JSON.parse(data);
        if (json.error) throw failure(json.error.code, json.error.message);
        const piece = json.choices?.[0]?.delta?.content;
        if (piece) yield piece;
      }
      if (done) return;
    }
  } finally { reader.cancel().catch(() => {}); }
}

export async function* complete({ set, messages, maxTokens, temperature = set.temperature, signal }) {
  const body = { model: set.model, messages, max_tokens: maxTokens, temperature, stream: true };
  // Modelos que "pensam" gastam tokens antes do texto: dá folga para a resposta não ser cortada.
  if (set.thinking) {
    body.max_tokens += THINKING_TOKENS;
    body.reasoning = { exclude: true, ...(set.thinking === 'low' && { effort: 'low' }) };
  }
  // Só usa provedores que não guardam os dados para treino.
  if (set.private) body.provider = { data_collection: 'deny' };
  let r;
  try {
    r = await fetch(`${BASE}/chat/completions`, {
      method: 'POST', signal, body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${set.apiKey}`, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('Não consegui falar com o OpenRouter. Verifique a internet.');
  }
  if (!r.ok) {
    const detail = await r.json().catch(() => null);
    throw failure(r.status, detail?.error?.message);
  }
  yield* readStream(r.body);
}
