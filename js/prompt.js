export const LENGTHS = {
  curta: { label: 'Curta', tokens: 350, hint: 'Escreva de 1 a 2 parágrafos curtos.' },
  media: { label: 'Média', tokens: 800, hint: 'Escreva de 2 a 4 parágrafos.' },
  longa: { label: 'Longa', tokens: 1600, hint: 'Escreva de 5 a 8 parágrafos ricos em detalhes.' },
};
export const KEEP_RECENT = 12;
export const text = m => m.variants[m.v];
const names = (s, char, set) => (s || '').replaceAll('{{char}}', char.name).replaceAll('{{user}}', set.userName || 'Você');

export function systemPrompt(char, chat, set) {
  const user = set.userName || 'Você';
  const part = (title, body) => body?.trim() ? `\n\n## ${title}\n${names(body.trim(), char, set)}` : '';
  return `Você é coautor de uma ficção interativa particular para adultos. Você interpreta ${char.name} e os personagens secundários; ${user} é interpretado pela pessoa que escreve com você.

Como escrever:
- Português do Brasil, natural e vivo, a menos que a história peça outra língua. Ações entre *asteriscos*, falas entre "aspas".
- Nunca decida falas, ações ou sentimentos de ${user}.
- Mantenha a personalidade de ${char.name}, com vontades, defeitos e opiniões próprias. Não seja agradável à força.
- Faça a cena avançar com detalhes concretos. Evite clichês, repetição e resumos do que acabou de acontecer.
- Fique na ficção: sem sermões, avisos ou comentários de IA. Violência, terror, moral ambígua, romance e sexo explícito entre adultos são permitidos quando a história levar a isso.
- ${LENGTHS[set.length].hint}

Limites fixos: todo personagem em situação romântica ou sexual é adulto (18+), sem exceção e sem aparência ou comportamento infantil. Nada sexual com pessoas reais. Se ${user} sair da história para falar sério, responda com cuidado, fora do personagem.`
    + part(`${char.name}, ${char.age} anos`, char.personality)
    + part('Cenário', char.scenario)
    + part('Exemplos do jeito de falar', char.examples)
    + part(`Quem é ${user}`, set.persona)
    + part('Fatos que não podem ser esquecidos', chat.pinned)
    + part('A história até aqui', chat.summary);
}

const live = chat => chat.messages.filter(m => !m.summarized);
export function buildMessages(char, chat, set, extra) {
  const out = [{ role: 'system', content: systemPrompt(char, chat, set) },
    ...live(chat).map(m => ({ role: m.role, content: names(text(m), char, set) }))];
  if (extra) out.push({ role: 'user', content: extra });
  return out;
}

// Mensagens antigas que já devem virar resumo (mantém as mais recentes por inteiro).
export function toSummarize(chat, budget) {
  const msgs = live(chat);
  const size = msgs.reduce((n, m) => n + text(m).length, 0);
  return size > budget && msgs.length > KEEP_RECENT ? msgs.slice(0, -KEEP_RECENT) : [];
}
export function summaryMessages(char, chat, set, msgs) {
  const user = set.userName || 'Você';
  const log = msgs.map(m => `${m.role === 'user' ? user : char.name}: ${names(text(m), char, set)}`).join('\n\n');
  return [
    { role: 'system', content: 'Você mantém a memória de uma ficção para adultos. Atualize o resumo com os novos trechos, em português, em até 500 palavras. Preserve fatos, promessas, relações, lugares, objetos e a situação atual. Seja factual, sem floreios. Responda só com o resumo.' },
    { role: 'user', content: `Resumo atual:\n${chat.summary || '(vazio)'}\n\nNovos trechos:\n${log}` },
  ];
}
