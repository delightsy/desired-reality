import { claudeComplete } from './claude.js';

const BASE = 'https://openrouter.ai/api/v1';
// AI Horde: gratuito, rodado por voluntários. Sem chave própria, usa a anônima.
const HORDE = 'https://oai.aihorde.net/v1';
const HORDE_ANON = '0000000000';
// Modo automático: as três primeiras faixas passaram nos testes de escrita em português; o resto é reserva.
const HORDE_PREFER = [/rpbizkit|cydonia|skyfall|magidonia/i, /gemma-?4-(26|31)b.*(heretic|uncensored)/i, /gemma-?4-(26|31)b/i, /meromero|glummer|tutu|rocinante/i, /(2[4-9]|3\d|70)b/i];
const HORDE_TESTED = 3;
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
const HORDE_BUSY = 'Nenhum voluntário livre para este modelo agora. Tente de novo ou use o modo Automático.';
Object.assign(MESSAGES, { 408: HORDE_BUSY, 503: HORDE_BUSY, no_eligible_worker: HORDE_BUSY, ChatRequestTimeout: HORDE_BUSY });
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

export async function hordeModels() {
  const r = await fetch(`${HORDE}/models`);
  if (!r.ok) throw failure(r.status);
  const rank = id => { const i = HORDE_PREFER.findIndex(p => p.test(id)); return i < 0 ? HORDE_PREFER.length : i; };
  return (await r.json()).data
    .map(m => ({ id: m.id, name: m.id.split('/').pop(), context: m.context_length || 0, vision: Boolean(m.architecture?.input_modalities?.includes('image')), max: m.top_provider?.max_completion_tokens || 0,
      queued: m.x_horde?.queued || 0, rank: rank(m.id), thinking: !m.supported_parameters?.includes('reasoning_effort') }))
    .sort((a, b) => a.rank - b.rank || a.queued - b.queued);
}
// Até 5 modelos: o primeiro voluntário livre de qualquer um deles responde.
export function autoModels(list, { vision = false, tokens = 0 } = {}) {
  list = list.filter(m => m.context >= tokens && (!vision || m.vision));
  const good = list.filter(m => m.rank < HORDE_PREFER.length && m.context >= 16000 && m.max >= 1000 && !m.thinking);
  const best = good.filter(m => m.rank < HORDE_TESTED);
  return (best.length ? best : good.length ? good : list.filter(m => m.context >= 8000 && !m.thinking)).slice(0, 5).map(m => m.id);
}
async function hordeRequest(set, body) {
  const vision = body.messages.some(m => Array.isArray(m.content));
  let models = [set.hordeModel];
  if (vision || set.hordeModel === 'auto') {
    const chars = body.messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 3000 * m.content.length), 0);
    models = autoModels(await hordeModels(), { vision, tokens: chars / 3.2 + body.max_tokens });
  }
  if (!models.length) throw new Error(HORDE_BUSY);
  return { url: `${HORDE}/chat/completions`, key: set.hordeKey || HORDE_ANON, body: { ...body, models, reasoning_effort: 'none' } };
}
function openRouterRequest(set, body) {
  body = { ...body, model: set.model };
  // Modelos que "pensam" gastam tokens antes do texto: dá folga para a resposta não ser cortada.
  if (set.thinking) {
    body.max_tokens += THINKING_TOKENS;
    body.reasoning = { exclude: true, ...(set.thinking === 'low' && { effort: 'low' }) };
  }
  // Só usa provedores que não guardam os dados para treino.
  if (set.private) body.provider = { data_collection: 'deny' };
  return { url: `${BASE}/chat/completions`, key: set.apiKey, body };
}
export const ready = set => set.provider !== 'openrouter' || Boolean(set.apiKey && set.model);

// Lê o stream SSE e entrega os pedaços de texto. Avisa a posição na fila do Horde.
export async function* readStream(body, onQueue) {
  const reader = body.getReader(), decoder = new TextDecoder();
  let buf = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buf += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        const queue = line.match(/^: horde queue_position=(\d+) wait_time=(\d+)/);
        if (queue) onQueue?.(Number(queue[1]), Number(queue[2]));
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

export async function* complete(opts) {
  const { set, messages, maxTokens, temperature = set.temperature, signal, onQueue } = opts;
  if (set.provider === 'claude') return yield* claudeComplete(opts);
  const base = { messages, max_tokens: maxTokens, temperature, stream: true };
  let r;
  try {
    const { url, key, body } = await (set.provider === 'horde' ? hordeRequest : openRouterRequest)(set, base);
    signal?.throwIfAborted();
    r = await fetch(url, {
      method: 'POST', signal, body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    if (!(e instanceof TypeError)) throw e;
    throw new Error('Não consegui falar com o serviço de IA. Verifique a internet.');
  }
  if (!r.ok) {
    const detail = await r.json().catch(() => null);
    throw failure(r.status, detail?.error?.message);
  }
  yield* readStream(r.body, onQueue);
}

// Pedido de bastidor (pesquisa, visão, crítico): devolve o texto inteiro e tenta de novo uma vez.
export async function ask(opts) {
  for (let last = false; ; last = true) {
    try {
      let out = '';
      for await (const p of complete(opts)) out += p;
      if (out.trim() || last) return out.trim();
    } catch (e) { if (last || e.name === 'AbortError' || opts.set.provider === 'claude') throw e; }
    await new Promise(r => setTimeout(r, 2000));
    opts.signal?.throwIfAborted();
  }
}
