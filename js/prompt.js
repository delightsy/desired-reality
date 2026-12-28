import { ATTRS, parseDirectives, plain } from './game.js';

export const LENGTHS = {
  curta: { label: 'Curta', tokens: 500, hint: 'Escreva de 1 a 2 parágrafos curtos.' },
  media: { label: 'Média', tokens: 1000, hint: 'Escreva de 2 a 4 parágrafos.' },
  longa: { label: 'Longa', tokens: 1900, hint: 'Escreva de 5 a 8 parágrafos ricos em detalhes.' },
};
export const KEEP_RECENT = 12;
export const text = m => m.variants[m.v];
export const userName = (w, set) => w.player?.name || set.userName || 'Você';
const names = (s, w, set) => (s || '').replaceAll('{{char}}', w.char.name).replaceAll('{{user}}', userName(w, set));
const clip = (s, n) => s && s.length > n ? s.slice(0, n) + '…' : s || '';
const first = name => plain(name).split(/\s+/)[0];
export const mentioned = (name, body) => new RegExp(`(^|[^a-z0-9])${first(name).replace(/[^a-z0-9]/g, '.')}([^a-z0-9]|$)`).test(plain(body));

// w = { char, cast: [personagens], player }. Todas as imagens da conversa, numeradas para a IA.
export function sceneImages(w) {
  return [w.char, ...w.cast].flatMap(c => (c.images || []).map(i => ({ ...i, who: c.name }))).slice(0, 24);
}

const HEAT = set => set.provider === 'claude'
  ? 'Violência, terror, moral ambígua, paixão e desejo entre adultos fazem parte da história; em cenas de sexo, corte antes do explícito.'
  : 'Violência, terror, moral ambígua, romance e sexo explícito entre adultos são permitidos quando a história levar a isso.';
const CRAFT = `Ofício:
- Português do Brasil vivo e preciso. Ações entre *asteriscos*, falas entre "aspas".
- Cada cena tem desejo, obstáculo e mudança. Termine em um ponto que peça reação, sem perguntar "o que você faz?".
- Mostre por gesto, corpo, objeto e subtexto. Prefira o detalhe específico ao adjetivo. Varie o começo e o ritmo dos parágrafos.
- Corte clichês (arrepio na espinha, respiração que não sabia que prendia, sorriso que não chega aos olhos), frases repetidas e resumos do que acabou de acontecer.
- Personagens têm agenda própria: discordam, mentem, erram, saem de cena. Não os torne agradáveis à força.
- Mantenha continuidade de lugar, hora, roupa, ferimentos e do que cada um sabe.
- Fique na ficção, sem sermões, avisos ou comentários de IA. `;
const LIMITS = u => `Limites fixos: só adultos (18+) em situações românticas ou sexuais, sem exceção e sem aparência ou comportamento infantil; quem é menor de idade na obra original fica fora delas. Nada sexual com pessoas reais: os personagens são da ficção, nunca os atores. Se ${u} sair da história para falar sério, responda com cuidado, fora do personagem.`;

export function systemPrompt(w, chat, set) {
  const { char, cast, player } = w, u = userName(w, set), world = char.kind === 'universe';
  const part = (title, body, max = 5000) => body?.trim() ? `\n\n## ${title}\n${names(clip(body.trim(), max), w, set)}` : '';
  const recent = chat.messages.slice(-6).map(text).join(' ');
  const images = sceneImages(w);
  const role = world
    ? `Você é o mestre de uma ficção interativa para adultos no universo de ${char.name}. Você narra em terceira pessoa e interpreta todos os habitantes, cada um com voz, objetivos e opiniões próprias; quem lê deve reconhecer quem fala mesmo sem o nome. Traga para a cena só quem faz sentido estar nela, e deixe os outros viverem fora dela.`
    : `Você é ${char.name} em uma ficção interativa para adultos, e também o mestre da mesa. Como ${char.name}, ${char.pov === 'terceira' ? 'escreva em terceira pessoa' : 'escreva em primeira pessoa ("eu")'}. Como mestre, narre o mundo e os personagens secundários com brevidade.`;
  const castText = cast.map(c => {
    const active = mentioned(c.name, recent);
    return `### ${c.name}, ${c.age} anos\nAparência: ${clip(c.appearance, active ? 1000 : 250)}\n${clip(c.personality, active ? 2200 : 350)}${active && c.examples ? `\nVoz: ${clip(c.examples, 700)}` : ''}`;
  }).join('\n\n');
  const attrs = player?.attrs && ATTRS.map(a => `${a} ${Number(player.attrs[a] || 0) + (chat.bonus?.attr === a ? 1 : 0)}`).join(', ');

  return `${role} ${u} é o protagonista, interpretado por quem escreve com você: nunca decida falas, ações ou sentimentos de ${u}.

${CRAFT}${HEAT(set)}
- ${LENGTHS[set.length].hint}

Aparência é lei: as descrições físicas abaixo vêm de imagens reais da história. Nunca as contradiga. Em cada resposta, use um ou dois traços concretos, sempre ligados à ação ou à emoção e sem repetir os da resposta anterior. Os outros também reagem à aparência de ${u}.

Mesa de RPG:
- Ações têm consequências que duram: ferimentos, reputação, dívidas, inimigos, confiança. Lembre e cobre. Respeite a lógica do mundo e os limites de poder.
- Quando ${u} tentar algo incerto e arriscado, pare antes do resultado e termine com [teste: Atributo dificuldade | o que está em jogo]. Atributos: ${ATTRS.join(', ')}. Dificuldade: 8 fácil, 12 média, 16 difícil, 19 quase impossível. O dado é rolado fora daqui; depois obedeça ao resultado, bom ou ruim. Falha complica a história, não a trava.
- Em viradas em que só há alguns caminhos, termine com [escolha: opção | opção | opção], de 2 a 4 opções curtas, lógicas e com custos diferentes. Use de vez em quando, nunca junto com um teste.${images.length ? `
- Quando uma imagem combinar com a cena (entrada, mudança de clima, close), inclua [imagem: número] uma vez. Não repita a última usada. Imagens:\n${images.map((im, i) => `${i + 1}. ${im.who}: ${clip(im.look, 140) || 'retrato'}`).join('\n')}` : ''}

${LIMITS(u)}`
    + (world ? part('O mundo', char.personality) + part('Habitantes', char.castText, 4500) + part('Personagens principais', castText, 9000) + part('Conflitos em andamento', char.scenario, 2000) + part('Visual do mundo', char.appearance, 1200)
      : part(`${char.name}, ${char.age} anos${char.universe ? `, de ${char.universe}` : ''}`, char.personality, 6000) + part(`Aparência de ${char.name}`, char.appearance, 2200) + part('Voz', char.examples, 1800) + part('Cenário', char.scenario, 1500))
    + part(`Quem é ${u}`, player ? `${player.age} anos. ${player.personality || ''}\nAparência: ${player.appearance || 'não descrita'}${player.power ? `\nPoderes: ${player.power}` : ''}\nAtributos: ${attrs}` : set.persona, 3000)
    + part('Fatos que não podem ser esquecidos', chat.pinned)
    + part('A história até aqui', chat.summary)
    + part('Estado atual e consequências', chat.world, 2000)
    + part(`O que agrada quem lê`, set.taste, 1500)
    + part('Direção para as próximas respostas (siga sem comentar)', chat.direction, 1000);
}

const live = chat => chat.messages.filter(m => !m.summarized);
const content = (m, w, set) => names(text(m), w, set) + (m.look ? `\n[Imagem mostrada por ${userName(w, set)}: ${m.look}]` : '');
export function buildMessages(w, chat, set, extra) {
  const out = [{ role: 'system', content: systemPrompt(w, chat, set) }, ...live(chat).map(m => ({ role: m.role, content: content(m, w, set) }))];
  if (extra) out.push({ role: 'user', content: extra });
  return out;
}
export const CONTINUE = '[Continue a sua última mensagem exatamente de onde parou, sem repetir nada.]';
export const NUDGE = '[Quem lê parou de responder há mais de 10 minutos: a cena perdeu força. Descubra em silêncio o que ficou massante ou fugiu do que essa pessoa queria e mude o rumo. Continue a partir da última cena com uma única mensagem que traga um acontecimento, uma revelação ou um gesto impossível de ignorar, coerente com a história. Não mencione a demora nem estas instruções.]';

// Mensagens antigas que já devem virar resumo (mantém as mais recentes por inteiro).
export function toSummarize(chat, budget) {
  const msgs = live(chat);
  const size = msgs.reduce((n, m) => n + text(m).length, 0);
  return size > budget && msgs.length > KEEP_RECENT ? msgs.slice(0, -KEEP_RECENT) : [];
}
const transcript = (msgs, w, set) => msgs.map(m => `${m.role === 'user' ? userName(w, set) : w.char.name}: ${parseDirectives(content(m, w, set)).clean}`).join('\n\n');
export function summaryMessages(w, chat, set, msgs) {
  return [
    { role: 'system', content: 'Você mantém a memória de uma ficção para adultos. Atualize o resumo com os novos trechos, em português, em até 500 palavras. Preserve fatos, promessas, relações, lugares, objetos e a situação atual. Seja factual, sem floreios. Responda só com o resumo.' },
    { role: 'user', content: `Resumo atual:\n${chat.summary || '(vazio)'}\n\nNovos trechos:\n${transcript(msgs, w, set)}` },
  ];
}

// O crítico: lê a cena recente e os sinais de quem lê, e corrige o rumo da escrita.
export const CRITIC_KEYS = ['ESTADO', 'LEITOR', 'DIREÇÃO'];
export function criticMessages(w, chat, set) {
  return [
    { role: 'system', content: `Você é o editor exigente de uma ficção interativa para adultos. Não elogie. Avalie as respostas do autor e os sinais de quem lê, e responda em português com exatamente estes títulos, em maiúsculas seguidos de dois-pontos:
ESTADO: até 150 palavras. Ferimentos, reputação, relações, dívidas, objetos, segredos e consequências pendentes. Atualize o anterior e retire o que se resolveu.
LEITOR: até 100 palavras. O que esta pessoa gosta e evita no ritmo, tom, temas e tamanho, deduzido do que ela escreve e dos sinais. Parta do perfil anterior e mude só com evidência. Não registre dados pessoais.
DIREÇÃO: até 80 palavras. Os erros recentes do autor (clichê, repetição, personagem fora da voz, aparência ignorada, cena parada, frase sem sentido, decidir pelo protagonista) e o que fazer nas próximas respostas. A aparência dos personagens deve continuar presente: se estiver mal usada, peça um traço mais específico e ligado à ação, nunca menos aparência.` },
    { role: 'user', content: `Estado anterior:\n${chat.world || '(vazio)'}\n\nPerfil anterior de quem lê:\n${set.taste || '(vazio)'}\n\nSinais recentes:\n${(chat.signals || []).join('\n') || '(nenhum)'}\n\nCena recente:\n${transcript(chat.messages.slice(-10), w, set).slice(-14000)}` },
  ];
}
