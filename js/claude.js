// Versão artefato: o Claude responde, pesquisa e vê imagens, e os dados ficam na conta de quem usa.
export const inClaude = typeof window !== 'undefined' && typeof window.claude?.use === 'function';
const use = name => window.claude.use(name).catch(() => null);

const MESSAGES = {
  not_granted: 'O Claude precisa da sua permissão. Recarregue a página e toque em permitir.',
  sampling_disabled: 'O Claude não está disponível nesta conta.',
  rate_limited: 'Muitos pedidos agora, ou seu limite de uso do Claude acabou. Tente mais tarde.',
  session_expired: 'Sua sessão expirou. Entre de novo no Claude.',
  refused: 'O Claude recusou esta cena. Mude o pedido e tente de novo.',
  images_unavailable: 'Não dá para enviar imagens nesta visualização.',
  image_rejected: 'O Claude não aceitou essa imagem. Tente outra.',
  prompt_too_large: 'A conversa ficou grande demais. Diminua a memória recente em Ajustes.',
};
const failure = e => {
  if (e?.code === 'cancelled') return new DOMException('cancelado', 'AbortError');
  return Object.assign(new Error(MESSAGES[e?.code] || 'O Claude não respondeu agora. Tente de novo.'), { code: e?.code || 'upstream_error' });
};
const toBlob = url => {
  const [head, data] = url.split(','), bin = atob(data);
  return new Blob([Uint8Array.from(bin, c => c.charCodeAt(0))], { type: head.match(/data:([^;]+)/)[1] });
};

// Mesmo formato das outras IAs: recebe mensagens e entrega pedaços de texto.
export async function* claudeComplete({ set, messages, signal, webSearch, onSources }) {
  const sample = await use('sample');
  if (!sample) throw new Error('O Claude não está disponível nesta visualização. Abra o artefato pelo claude.ai, com sua conta.');
  const images = [], input = messages.map(m => {
    let content = m.content;
    if (Array.isArray(content)) {
      images.push(...content.filter(p => p.type === 'image_url').map(p => toBlob(p.image_url.url)));
      content = content.filter(p => p.type === 'text').map(p => p.text).join('\n');
    }
    return { role: m.role === 'assistant' ? 'assistant' : 'user', content: content || '…' };
  });
  const limits = await sample.limits().catch(() => null);
  if (images.length && !limits?.images) throw failure({ code: 'images_unavailable' });
  const opts = { cache: false, signal, modelTier: set.tier || 'default' };
  if (images.length) opts.images = images.slice(0, limits.images.maxCount);
  if (webSearch && limits?.webSearch) opts.webSearch = true;
  const queue = []; let wake, end;
  const push = () => { wake?.(); wake = null; };
  opts.onText = ({ delta }) => { queue.push(delta); push(); };
  sample(input, opts).then(r => { onSources?.(r.sources || []); end = {}; }, e => { end = { error: failure(e) }; }).finally(push);
  while (true) {
    while (queue.length) yield queue.shift();
    if (end) { if (end.error) throw end.error; return; }
    await new Promise(r => { wake = r; });
  }
}

export async function saveFile(filename, data) {
  const downloads = await use('downloads');
  if (!downloads) throw new Error('Não dá para baixar arquivos nesta visualização.');
  await downloads.save({ filename, data });
}

/* ---------- Dados na conta ----------
   lists/ent: um documento por ficha ou conversa (em partes, se for grande).
   lists/img: imagens, cada uma em seu documento, citadas como "@img:<hash>". */
const PART = 120000, IMG = /data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/g, REF = /@img:([a-f0-9]+)/g;
let ent, img;
const cache = new Map(), heads = new Map(), pictures = new Map(), queues = new Map();
const key = (s, id) => `${s}-${id}`;
const refs = json => new Set([...json.matchAll(REF)].map(m => m[1]));
const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');

export async function openStore() {
  const [base, user] = await Promise.all([use('db'), use('user')]);
  const me = await user?.id();
  if (!base || !me) return false;
  ent = base.collection(`data/users/${me}/lists/ent`);
  img = base.collection(`data/users/${me}/lists/img`);
  const docs = new Map((await ent.limit(1000).get()).docs.map(d => [d.id, d.data()]));
  for (const [id, d] of docs) {
    if (!d.s) continue; // parte de um documento grande
    let json = d.json;
    if (d.n) json = Array.from({ length: d.n }, (_, i) => docs.get(`${id}.${d.rev}.${i}`)?.text).join('');
    heads.set(id, d); cache.set(id, json);
  }
  return true;
}
async function inflate(json) {
  await Promise.all([...refs(json)].filter(h => !pictures.has(h)).map(async h => { const d = await img.doc(h).get(); if (d.exists) pictures.set(h, d.data().d); }));
  return JSON.parse(json.replace(REF, (_, h) => pictures.get(h) || ''));
}
// Uma gravação por vez em cada documento.
const inLine = (k, fn) => { const p = (queues.get(k) || Promise.resolve()).catch(() => {}).then(fn); queues.set(k, p); return p; };
async function dropParts(k, head) { for (let i = 0; i < (head?.n || 0); i++) await ent.doc(`${k}.${head.rev}.${i}`).delete(); }
async function dropUnused(old) {
  const used = new Set([...cache.values()].flatMap(j => [...refs(j)]));
  for (const h of refs(old || '')) if (!used.has(h)) { pictures.delete(h); await img.doc(h).delete(); }
}
export const store = {
  all: s => Promise.all([...cache].filter(([k]) => heads.get(k)?.s === s).map(([, j]) => inflate(j))),
  get: async (s, id) => { const j = cache.get(key(s, id)); return j && inflate(j); },
  put: async (s, v) => {
    const k = key(s, v.id); let json = JSON.stringify(v);
    const found = [...new Set(json.match(IMG) || [])];
    return inLine(k, async () => {
      for (const d of found) {
        const h = await hash(d);
        if (!pictures.has(h)) { await img.doc(h).set({ d }); pictures.set(h, d); }
        json = json.replaceAll(d, `@img:${h}`);
      }
      const old = cache.get(k), head = heads.get(k);
      if (old === json) return;
      let next = { s, json };
      if (json.length > PART) {
        const rev = Date.now().toString(36), n = Math.ceil(json.length / PART);
        for (let i = 0; i < n; i++) await ent.doc(`${k}.${rev}.${i}`).set({ text: json.slice(i * PART, (i + 1) * PART) });
        next = { s, rev, n };
      }
      await ent.doc(k).set(next); // só aqui a versão nova passa a valer
      heads.set(k, next); cache.set(k, json);
      await dropParts(k, head).catch(() => {}); await dropUnused(old).catch(() => {});
    });
  },
  del: (s, id) => {
    const k = key(s, id);
    return inLine(k, async () => {
      const old = cache.get(k), head = heads.get(k);
      await ent.doc(k).delete(); cache.delete(k); heads.delete(k);
      await dropParts(k, head).catch(() => {}); await dropUnused(old).catch(() => {});
    });
  },
};
