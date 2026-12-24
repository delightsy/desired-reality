// Regras de mesa: atributos, dados e as marcações que a IA usa para interagir.
export const ATTRS = ['Força', 'Vitalidade', 'Velocidade', 'Presença', 'Vigor'];
export const POINTS = 10, MAX_POINTS = 4;
export const plain = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const findAttr = s => ATTRS.find(a => plain(s).includes(plain(a)));

// Lê [imagem: 2], [escolha: a | b] e [teste: Força 12 | motivo] e devolve o texto sem elas.
export function parseDirectives(raw) {
  const out = { images: [], choices: [], check: null };
  out.clean = raw.replace(/\[\s*(imagem|escolhas?|teste)\s*:\s*([^\]]*)\]/gi, (_, kind, body) => {
    kind = plain(kind);
    if (kind === 'imagem') { const n = parseInt(body.match(/\d+/)?.[0], 10); if (n && !out.images.includes(n)) out.images.push(n); }
    else if (kind === 'teste') {
      const [head, ...why] = body.split('|'), attr = findAttr(head), dc = parseInt(head.match(/\d+/)?.[0] ?? '12', 10);
      if (attr) out.check = { attr, dc: Math.min(20, Math.max(5, dc)), why: why.join('|').replace(/^\s*(o que está em jogo|motivo)\s*:\s*/i, '').trim() };
    } else out.choices = body.split('|').map(s => s.trim()).filter(Boolean).slice(0, 5);
    return '';
  }).replace(/\[[^\]\n]*$/, '').trim(); // esconde marcação ainda chegando
  if (out.choices.length < 2) out.choices = [];
  if (out.check) out.choices = [];
  return out;
}

const POWER_HINTS = [
  ['Força', /super ?forca|forca|brutamontes|musculos/], ['Velocidade', /veloc|rapid|agil|teleport|voa|reflexo/],
  ['Vitalidade', /regener|cura|imortal|vampir|invulner/], ['Vigor', /resist|folego|duro|blind|pele de/],
  ['Presença', /telepat|carism|persua|manipul|hipno|seduc|ilus|encant|lider/],
];
export const guessBonus = power => POWER_HINTS.find(([, re]) => re.test(plain(power)))?.[0];

// O dado é do app, não da IA: ela não tem como favorecer ninguém.
export const d20 = () => { const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= 4294967280); return a[0] % 20 + 1; };
export function resolve(check, player, bonus, roll = d20()) {
  const mod = Number(player?.attrs?.[check.attr] || 0) + (bonus?.attr === check.attr ? 1 : 0), total = roll + mod;
  const result = roll === 20 ? 'Sucesso crítico' : roll === 1 ? 'Falha crítica' : total >= check.dc ? 'Sucesso' : total >= check.dc - 3 ? 'Falha por pouco' : 'Falha';
  return { roll, mod, total, result, text: `🎲 Teste de ${check.attr}${check.why ? ` (${check.why})` : ''}: ${roll} + ${mod} = ${total}, dificuldade ${check.dc}. ${result}.` };
}

// Separa uma resposta em blocos "CHAVE: texto", tolerando markdown e falta de acento.
export function parseSections(text, keys) {
  const out = {}; let cur = null;
  for (const line of String(text).split('\n')) {
    const bare = line.replace(/^[\s#*\-_\d.]+/, '');
    const key = keys.find(k => plain(bare).startsWith(plain(k)) && /^[\s*_]*(:|$)/.test(bare.slice(k.length)) && bare.slice(0, k.length) === bare.slice(0, k.length).toUpperCase());
    if (key) { cur = key; out[key] = bare.slice(key.length).replace(/^[\s*_]*:?[\s*_]*/, ''); }
    else if (cur) out[cur] += '\n' + line;
  }
  for (const k in out) out[k] = out[k].trim();
  return out;
}
