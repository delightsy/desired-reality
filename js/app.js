import * as db from './db.js';
import * as api from './api.js';
import { esc, format } from './format.js';
import { LENGTHS, CONTINUE, NUDGE, CRITIC_KEYS, text, userName, mentioned, sceneImages, buildMessages, toSummarize, summaryMessages, criticMessages } from './prompt.js';
import { ATTRS, POINTS, MAX_POINTS, parseDirectives, parseSections, guessBonus, findAttr, resolve } from './game.js';
import { research } from './research.js';
import { resize, readImages } from './vision.js';
import { inClaude, saveFile } from './claude.js';
import { STARTERS } from './starters.js';

const VERSION = 4;

const app = document.getElementById('app');
const $ = (q, el = app) => el.querySelector(q);
const uid = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
const IDLE = 10 * 60 * 1000, LEARN_EVERY = 4, MAX_IMAGES = 6;
const KINDS = {
  character: { one: 'personagem', title: 'Novo personagem', tab: 'Personagens' },
  universe: { one: 'universo', title: 'Novo universo', tab: 'Universos' },
  player: { one: 'ficha', title: 'Sua ficha', tab: 'Você' },
};
let job = null;          // geração em andamento: { ctrl, done }
let leave = () => {};    // limpeza da tela atual
let tab = 'character', toastTimer;

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = '', 6000);
}
// Mantém a tela acesa enquanto a IA trabalha: se o celular dormir, a conexão cai.
async function awake(promise) {
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  try { return await promise; } finally { lock?.release().catch(() => {}); }
}
// No artefato o endereço não pode guardar rotas, então elas ficam em memória.
let path = '#/';
const go = h => {
  if (inClaude) { path = h; return route(); }
  location.hash === h ? route() : location.hash = h;
};
if (inClaude) document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#/"]');
  if (a) { e.preventDefault(); go(a.getAttribute('href')); }
});
function sure(msg) {
  const d = document.createElement('dialog');
  d.className = 'sure';
  d.innerHTML = `<form method="dialog"><p>${esc(msg)}</p><button class="btn primary" value="yes">Confirmar</button><button class="btn" value="no">Cancelar</button></form>`;
  document.body.append(d); d.showModal();
  return new Promise(ok => d.addEventListener('close', () => { d.remove(); ok(d.returnValue === 'yes'); }));
}
const kindOf = c => c.kind || 'character';
const face = c => c.images?.[0]?.data || c.avatar;
const avatar = c => face(c)
  ? `<img class="avatar" src="${esc(face(c))}" alt="">`
  : `<span class="avatar" aria-hidden="true">${esc(c.name[0]?.toUpperCase())}</span>`;
const newChat = (c, playerId, bonus) => ({ id: uid(), characterId: c.id, playerId, bonus, created: Date.now(), updated: Date.now(), pinned: '', summary: '', world: '', direction: '', signals: [], turns: 0,
  messages: c.greeting ? [{ id: uid(), role: 'assistant', variants: [c.greeting], v: 0, at: Date.now() }] : [] });
const chatsOf = async id => (await db.all('chats')).filter(c => c.characterId === id).sort((a, b) => b.updated - a.updated);
const wait = (p, w) => `na fila: ${p}º, cerca de ${w < 60 ? `${w} s` : `${Math.ceil(w / 60)} min`}`;

/* ---------- Início ---------- */
async function home() {
  const [chars, chats] = await Promise.all([db.all('characters'), db.all('chats')]);
  const last = id => chats.filter(c => c.characterId === id).sort((a, b) => b.updated - a.updated)[0];
  chars.sort((a, b) => (last(b.id)?.updated ?? b.created) - (last(a.id)?.updated ?? a.created));
  const list = chars.filter(c => kindOf(c) === tab);
  const ready = STARTERS.filter(s => s.kind === tab && !chars.some(c => c.id === s.id));
  const empty = { character: 'Ninguém por aqui ainda.<br>Diga um nome e a IA pesquisa o resto.', universe: 'Escolha uma obra e entre no mundo inteiro dela.', player: 'Crie quem você é na história: aparência, poderes e atributos.' };
  app.innerHTML = `<header><h1>Desired Reality</h1><a class="icon" href="#/ajustes" aria-label="Ajustes">⚙</a></header>
  <div class="tabs" role="tablist">${Object.entries(KINDS).map(([k, v]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${v.tab}</button>`).join('')}</div>
  <section class="page">
    ${api.ready(db.settings()) ? '' : '<a class="notice" href="#/ajustes">Falta conectar um modelo. Toque aqui para configurar.</a>'}
    ${list.length ? '' : `<p class="empty">${empty[tab]}</p>`}
    <div class="grid">${list.map(c => {
      const m = last(c.id)?.messages.at(-1);
      return `<a class="tile" href="#/${tab === 'player' ? 'editar' : 'abrir'}/${c.id}">${face(c) ? `<img src="${esc(face(c))}" alt="">` : `<i aria-hidden="true">${esc(c.name[0])}</i>`}<span><b>${esc(c.name)}</b><small>${esc((m ? parseDirectives(text(m)).clean : c.tagline || '').slice(0, 80))}</small></span></a>`;
    }).join('')}</div>
    <a class="btn primary" href="#/novo/${tab}">Criar ${KINDS[tab].one}</a>
    ${ready.length ? `<h2>Prontos para jogar</h2><div class="list">${ready.map(s => `<button class="card starter" data-starter="${s.id}"><span><b>${esc(s.name)}</b><small class="wrap">${esc(s.tagline)}</small></span></button>`).join('')}</div>` : ''}
  </section>`;
  app.querySelectorAll('[data-starter]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    await db.put('characters', { ...STARTERS.find(s => s.id === b.dataset.starter), images: [], created: Date.now() });
    go(`#/comecar/${b.dataset.starter}`);
  });
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; home(); });
}

async function openEntity(id) {
  const chat = (await chatsOf(id))[0];
  go(chat ? `#/chat/${chat.id}` : `#/comecar/${id}`);
}
async function startView(id) {
  const c = await db.get('characters', id);
  if (!c) return go('#/');
  const players = (await db.all('characters')).filter(x => kindOf(x) === 'player');
  app.innerHTML = `<header><a class="icon" href="#/" aria-label="Voltar">‹</a><h1>${esc(c.name)}</h1></header>
  <form class="page">
    ${face(c) ? `<img class="cover" src="${esc(face(c))}" alt="">` : ''}
    <p class="hint">${esc(c.tagline)}</p>
    <h2>Quem você vai ser?</h2>
    <div class="list">${players.map((p, i) => `<label class="card pick"><input type="radio" name="player" value="${p.id}" ${i ? '' : 'checked'}>${avatar(p)}<span><b>${esc(p.name)}</b><small>${esc(p.tagline || p.power || '')}</small></span></label>`).join('')}
      <label class="card pick"><input type="radio" name="player" value="" ${players.length ? '' : 'checked'}><span><b>Entrar sem ficha</b><small>Os dados rolam sem bônus.</small></span></label></div>
    <a class="btn" href="#/novo/player">Criar uma ficha</a>
    <button class="btn primary">Começar</button>
    <a class="btn" href="#/editar/${c.id}">Editar ${KINDS[kindOf(c)].one}</a>
  </form>`;
  $('form').onsubmit = async e => {
    e.preventDefault();
    const chat = newChat(c, new FormData(e.target).get('player') || '');
    await db.put('chats', chat);
    go(`#/chat/${chat.id}`);
  };
}

/* ---------- Criação ---------- */
const field = (name, label, value, hint = '', rows = 4) => `<label>${label}${hint ? `<small>${hint}</small>` : ''}
  <textarea name="${name}" rows="${rows}">${esc(value)}</textarea></label>`;
const input = (name, label, value, attrs = '', hint = '') => `<label>${label}${hint ? `<small>${hint}</small>` : ''}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;

async function editor(id, kind) {
  const old = id ? await db.get('characters', id) : null;
  if (id && !old) return go('#/');
  kind = old ? kindOf(old) : KINDS[kind] ? kind : 'character';
  const c = old || { id: uid(), kind, created: Date.now(), name: '', age: '' };
  const isUniverse = kind === 'universe', isPlayer = kind === 'player';
  let images = (c.images || (c.avatar ? [{ id: uid(), data: c.avatar, look: '' }] : [])).map(i => ({ ...i }));
  let links = c.links || [], busy = null;
  const others = isUniverse ? (await db.all('characters')).filter(x => kindOf(x) === 'character') : [];
  const attrs = { ...Object.fromEntries(ATTRS.map(a => [a, 0])), ...c.attrs };

  app.innerHTML = `<header><a class="icon" href="${id && !isPlayer ? `#/abrir/${id}` : '#/'}" aria-label="Voltar">‹</a><h1>${id ? 'Editar' : KINDS[kind].title}</h1></header>
  <form class="page">
    ${input('name', isUniverse ? 'Obra ou universo' : 'Nome', c.name, 'required maxlength="80"')}
    ${kind === 'character' ? input('universe', 'De qual obra?', c.universe, 'maxlength="80" placeholder="Marvel, The Vampire Diaries…"', 'Deixe vazio se o personagem é seu.') : ''}
    ${isPlayer ? '' : `<button type="button" class="btn accent" id="research">🔎 Pesquisar e montar tudo</button><p class="hint" id="step" role="status">${inClaude ? 'O Claude pesquisa na web e preenche tudo. Leva um ou dois minutos.' : 'A IA lê as wikis da obra e preenche tudo. No serviço grátis pode levar alguns minutos: deixe esta tela aberta.'}</p>`}
    <h2>Imagens</h2>
    <p class="hint">${isUniverse ? 'Lugares, pôsteres, clima.' : 'Até 6 imagens da mesma pessoa: rosto, corpo, roupas, expressões.'} A IA lê cada detalhe e usa na história. ${inClaude ? 'O Claude' : 'O serviço escolhido em Ajustes'} recebe as imagens: não envie fotos de pessoas sem o consentimento delas.</p>
    <div class="shots" id="shots"></div>
    <label class="btn">Adicionar imagens<input id="pics" type="file" accept="image/*" multiple hidden></label>
    ${field('appearance', isUniverse ? 'Visual do mundo' : 'Aparência', c.appearance, 'Extraída das imagens. É tratada como lei na história.', 7)}
    ${isUniverse ? '' : input('age', 'Idade', c.age, 'type="number" inputmode="numeric" min="18" required', 'Só adultos, a partir de 18 anos.')}
    ${input('tagline', 'Frase curta', c.tagline, 'maxlength="200"')}
    ${field('personality', isUniverse ? 'O mundo' : isPlayer ? 'História e personalidade' : 'Personalidade e história', c.personality, '', 9)}
    ${isUniverse ? field('castText', 'Habitantes', c.castText, 'Um por linha.', 8) : ''}
    ${isUniverse && others.length ? `<fieldset><legend>Seus personagens neste universo</legend><p class="hint">Entram com dossiê e imagens completos.</p>${others.map(o => `<label class="card pick"><input type="checkbox" name="cast" value="${o.id}" ${c.cast?.includes(o.id) ? 'checked' : ''}>${avatar(o)}<span><b>${esc(o.name)}</b></span></label>`).join('')}</fieldset>` : ''}
    ${isPlayer ? `${field('power', 'Poderes', c.power, 'Se tiver, dão 1 ponto extra no atributo que combina com eles.', 3)}
      <fieldset id="attrs"><legend>Atributos</legend><p class="hint">Distribua ${POINTS} pontos, no máximo ${MAX_POINTS} em cada. <b id="left"></b></p>${ATTRS.map(a => `<div class="attr"><span>${a}</span><button type="button" data-a="${a}" data-d="-1" aria-label="Tirar de ${a}">−</button><output></output><button type="button" data-a="${a}" data-d="1" aria-label="Pôr em ${a}">+</button></div>`).join('')}</fieldset>` : `
    ${field('scenario', isUniverse ? 'Conflitos em andamento' : 'Cenário', c.scenario)}
    ${field('greeting', 'Cena de abertura', c.greeting, 'Use {{user}} para o nome de quem joga.', 7)}`}
    ${kind === 'character' ? `${field('examples', 'Voz e exemplos de fala', c.examples, '', 6)}
      <label>Narração<select name="pov"><option value="primeira">Primeira pessoa</option><option value="terceira" ${c.pov === 'terceira' ? 'selected' : ''}>Terceira pessoa</option></select></label>` : ''}
    <p class="hint" id="links"></p>
    <button class="btn primary">Salvar</button>
    ${id ? `<button type="button" class="btn danger" id="del">Apagar ${KINDS[kind].one}</button>` : ''}
  </form>`;
  const form = $('form'), step = $('#step');
  const say = s => step ? step.textContent = s : toast(s);
  const drawLinks = () => { $('#links').innerHTML = links.length ? `Fontes: ${links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.title)}</a>`).join(', ')}` : ''; };
  const drawImages = () => {
    $('#shots').innerHTML = images.map((im, i) => `<figure><img src="${esc(im.data)}" alt="${esc(im.look || 'Imagem enviada')}"><button type="button" data-rm="${i}" aria-label="Remover imagem">×</button>${i ? `<button type="button" data-top="${i}">Capa</button>` : ''}</figure>`).join('');
  };
  drawImages(); drawLinks();

  // Só uma tarefa de IA por vez nesta tela; sair cancela.
  async function task(fn) {
    if (busy) return toast('Espere a tarefa atual terminar.');
    const set = db.settings();
    if (!api.ready(set)) return toast('Escolha a chave e o modelo em Ajustes.');
    busy = new AbortController();
    form.classList.add('busy');
    try { await awake(fn(set, busy.signal)); } catch (e) { if (e.name !== 'AbortError') { say(e.message); toast(e.message); } }
    finally { busy = null; form.classList.remove('busy'); }
  }
  leave = () => busy?.abort();
  $('#shots').onclick = e => {
    const { rm, top } = e.target.dataset;
    if (busy) return toast('Espere a leitura terminar.');
    if (rm) images.splice(rm, 1);
    if (top) images.unshift(...images.splice(top, 1));
    drawImages();
  };
  $('#pics').onchange = async e => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    if (images.length + files.length > MAX_IMAGES) return toast(`São no máximo ${MAX_IMAGES} imagens.`);
    await task(async (set, signal) => {
      const added = [];
      for (const f of files) added.push({ id: uid(), data: await resize(f), look: '' });
      const next = [...images, ...added];
      toast('Lendo as imagens…');
      const seen = await readImages(next, set, { signal, onQueue: (p, w) => p && toast(`Lendo as imagens… ${wait(p, w)}`) });
      images = next.map((im, i) => ({ ...im, look: seen.looks[i] }));
      form.elements.appearance.value = seen.appearance;
      drawImages(); toast('Aparência extraída. Confira o texto.');
    });
  };
  if ($('#research')) $('#research').onclick = async () => {
    const name = form.elements.name.value.trim(), universe = form.elements.universe?.value.trim() || '';
    if (!name || (kind === 'character' && !universe)) return toast(isUniverse ? 'Escreva o nome da obra.' : 'Escreva o nome e a obra.');
    const filled = ['personality', 'scenario', 'greeting'].some(k => form.elements[k].value.trim());
    if (filled && !await sure('Substituir os textos atuais pela pesquisa?')) return;
    task(async (set, signal) => {
      const r = await research({ kind, name, universe, set, signal, onStep: say });
      for (const [k, v] of Object.entries(r.fields)) {
        if (!v || (k === 'appearance' && images.length)) continue; // a imagem manda na aparência
        form.elements[k].value = v;
      }
      links = r.links; drawLinks();
      say(links.length ? 'Pronto. Confira os textos e salve.' : 'Não achei fontes: montei só com o que a IA sabe. Confira com cuidado.');
    });
  };
  if (isPlayer) {
    const draw = () => {
      const left = POINTS - ATTRS.reduce((n, a) => n + attrs[a], 0);
      $('#left').textContent = `Restam ${left}.`;
      app.querySelectorAll('.attr').forEach((el, i) => { el.querySelector('output').textContent = attrs[ATTRS[i]]; });
      return left;
    };
    $('#attrs').onclick = e => {
      const { a, d } = e.target.dataset;
      if (!a) return;
      const n = attrs[a] + Number(d);
      if (n >= 0 && n <= MAX_POINTS && (d < 0 || draw() > 0)) attrs[a] = n;
      draw();
    };
    draw();
  }
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return toast('Espere a IA terminar antes de salvar.');
    const data = new FormData(form), f = Object.fromEntries([...data].filter(([k, v]) => k !== 'cast' && typeof v === 'string'));
    f.name = f.name.trim();
    if (!isUniverse) f.age = Number(f.age);
    if (!f.name || (!isUniverse && !(f.age >= 18))) return toast('Preencha o nome e uma idade a partir de 18.');
    const out = { ...c, ...f, kind, images, links };
    delete out.avatar;
    if (isUniverse) out.cast = data.getAll('cast');
    if (isPlayer) out.attrs = attrs;
    await db.put('characters', out);
    tab = kind; go(isPlayer ? '#/' : `#/abrir/${c.id}`);
  };
  if (id) $('#del').onclick = async () => {
    if (!await sure(`Apagar ${c.name}${isPlayer ? '' : ' e todas as conversas'}?`)) return;
    if (!isPlayer) for (const chat of await chatsOf(id)) await db.del('chats', chat.id);
    await db.del('characters', id);
    go('#/');
  };
}

/* ---------- Conversa ---------- */
async function chatView(id) {
  const chat = await db.get('chats', id);
  const char = chat && await db.get('characters', chat.characterId);
  if (!char) return go('#/');
  chat.signals ||= [];
  const cast = (await Promise.all((char.cast || []).map(i => db.get('characters', i)))).filter(Boolean);
  const player = chat.playerId ? await db.get('characters', chat.playerId) : null;
  const w = { char, cast, player }, images = sceneImages(w);
  const save = () => { chat.updated = Date.now(); return db.put('chats', chat); };
  const signal = s => { chat.signals = [...chat.signals, s].slice(-20); };
  const snippet = m => `"${parseDirectives(text(m)).clean.slice(0, 140)}"`;
  const show = s => format(s.replaceAll('{{user}}', userName(w, db.settings())).replaceAll('{{char}}', char.name));
  app.innerHTML = `<header><a class="icon" href="#/" aria-label="Voltar">‹</a>${avatar(char)}<h1>${esc(char.name)}</h1><button class="icon" id="menu" aria-label="Opções da conversa">⋯</button></header>
  <section id="log"></section>
  <form id="composer"><label class="icon attach" aria-label="Mostrar uma imagem na cena">🖼<input type="file" id="pic" accept="image/*" hidden></label><textarea id="draft" rows="1" aria-label="Mensagem"></textarea><button class="send" aria-label="Enviar">➤</button></form>
  <dialog id="sheet"></dialog>`;
  const log = $('#log'), box = $('#composer textarea'), send = $('.send'), sheet = $('#sheet');
  const bottom = () => { log.scrollTop = log.scrollHeight; };
  let bg = null; // crítico em segundo plano

  const body = m => {
    const d = parseDirectives(text(m));
    const present = m.role === 'assistant' && char.kind === 'universe' ? cast.filter(c => face(c) && mentioned(c.name, d.clean)).slice(0, 5) : [];
    return `${present.length ? `<div class="present">${present.map(c => `<img src="${esc(face(c))}" alt="${esc(c.name)}" title="${esc(c.name)}">`).join('')}</div>` : ''}
      ${m.image ? `<img class="scene" src="${esc(m.image)}" alt="${esc(m.look)}">` : ''}
      ${m.role === 'assistant' ? d.images.map(n => images[n - 1]).filter(Boolean).slice(0, 1).map(i => `<img class="scene" src="${esc(i.data)}" alt="${esc(`${i.who}: ${i.look}`)}">`).join('') : ''}${show(d.clean)}`;
  };
  // Teste ou escolha pendente na última mensagem.
  const pending = () => { const m = chat.messages.at(-1); return !job && m?.role === 'assistant' ? parseDirectives(text(m)) : { choices: [], check: null }; };

  function draw() {
    const end = chat.messages.length - 1, p = pending();
    log.innerHTML = (face(char) ? `<img class="cover" src="${esc(face(char))}" alt="">` : '') + chat.messages.map((m, i) => `<article class="${m.role}" data-id="${m.id}"><div class="text">${body(m)}</div>
      ${job ? '' : `<nav>
        ${m.role === 'assistant' && i === end ? `${m.variants.length > 1 ? `<button data-do="prev" aria-label="Versão anterior">‹</button><span>${m.v + 1}/${m.variants.length}</span><button data-do="next" aria-label="Próxima versão">›</button>` : ''}
          ${i > 0 ? `<button data-do="good" aria-label="Gostei" aria-pressed="${m.vote === 1}">👍</button><button data-do="bad" aria-label="Não gostei" aria-pressed="${m.vote === -1}">👎</button><button data-do="again">Outra</button>` : ''}<button data-do="more">Continuar</button>` : ''}
        ${m.role === 'user' && i === end ? '<button data-do="reply">Responder</button>' : ''}
        <button data-do="edit">Editar</button><button data-do="del">Apagar</button></nav>`}</article>`).join('')
      + (p.check ? `<div class="moves"><button class="btn accent" id="roll">🎲 Rolar ${p.check.attr} · dificuldade ${p.check.dc}</button>${p.check.why ? `<p class="hint">${esc(p.check.why)}</p>` : ''}</div>` : '')
      + (p.choices.length ? `<div class="moves">${p.choices.map((o, i) => `<button class="btn" data-choice="${i}">${esc(o)}</button>`).join('')}</div>` : '');
    const locked = Boolean(p.check || p.choices.length);
    box.disabled = locked; send.disabled = locked;
    box.placeholder = p.check ? 'Role o dado para continuar' : locked ? 'Escolha um caminho acima' : 'Escreva sua parte…';
    send.textContent = job ? '■' : '➤';
    send.setAttribute('aria-label', job ? 'Parar' : 'Enviar');
  }
  const status = s => { const el = log.querySelector('.typing'); if (el) el.textContent = s; };
  const onQueue = (p, s) => { if (p) status(wait(p, s)); };

  async function compress(set, sig) {
    const msgs = toSummarize(chat, Number(set.budget));
    if (!msgs.length) return;
    status('guardando a história na memória…');
    const out = await api.ask({ set, messages: summaryMessages(w, chat, set, msgs), maxTokens: 1000, temperature: .3, signal: sig, onQueue });
    if (!out) return;
    chat.summary = out;
    msgs.forEach(m => m.summarized = true);
    await save();
  }
  // Poder da ficha vira +1 no atributo que faz sentido.
  async function ensureBonus(set, sig) {
    if (chat.bonus !== undefined || !player?.power?.trim()) return;
    let attr = guessBonus(player.power);
    if (!attr) attr = findAttr(await api.ask({ set, signal: sig, maxTokens: 30, temperature: .1, messages: [{ role: 'user', content: `Em um RPG, qual destes atributos mais combina com o poder "${player.power.slice(0, 500)}"? ${ATTRS.join(', ')}. Responda só com o atributo.` }] }));
    chat.bonus = attr ? { attr } : null;
  }
  // O crítico avalia a cena e corrige a direção das próximas respostas.
  async function learn(sig) {
    const set = db.settings();
    const s = parseSections(await api.ask({ set, signal: sig, maxTokens: 900, temperature: .3, messages: criticMessages(w, chat, set) }), CRITIC_KEYS);
    sig.throwIfAborted();
    if (s.ESTADO) chat.world = s.ESTADO;
    if (s.DIREÇÃO) chat.direction = s.DIREÇÃO;
    if (s.LEITOR) db.saveSettings({ ...db.settings(), taste: s.LEITOR });
    chat.signals = []; chat.turns = 0;
    await save();
  }

  // mode: 'reply' nova mensagem, 'again' nova versão da última, 'more' continua, 'nudge' retoma após a demora
  function generate(mode) {
    if (job) return;
    const set = db.settings();
    if (!api.ready(set)) { toast('Escolha a chave e o modelo em Ajustes.'); return; }
    bg?.abort();
    const ctrl = new AbortController(), current = job = { ctrl };
    const optional = p => p.catch(e => { if (e.name === 'AbortError') throw e; });
    current.done = (async () => {
      let msg = chat.messages.at(-1), base = '', started = false;
      const before = msg && text(msg);
      try {
        // Bastidores são um extra: se falharem, a conversa continua.
        await optional(ensureBonus(set, ctrl.signal));
        if (mode === 'reply') await optional(compress(set, ctrl.signal));
        if (mode === 'nudge') { status('repensando a cena…'); await optional(learn(ctrl.signal)); }
        const now = db.settings();
        status('escrevendo…');
        const ctx = mode === 'again' ? { ...chat, messages: chat.messages.slice(0, -1) } : chat;
        const messages = buildMessages(w, ctx, now, { more: CONTINUE, nudge: NUDGE }[mode] || (mode === 'again' && msg.nudge ? NUDGE : ''));
        const begin = () => {
          started = true;
          if (mode === 'reply' || mode === 'nudge') chat.messages.push(msg = { id: uid(), role: 'assistant', variants: [''], v: 0, ...(mode === 'nudge' && { nudge: true }) });
          else if (mode === 'again') { msg.variants.push(''); msg.v = msg.variants.length - 1; delete msg.vote; }
          else base = parseDirectives(text(msg)).clean + ' ';
          draw();
        };
        for await (const p of api.complete({ set: now, messages, maxTokens: LENGTHS[now.length].tokens, signal: ctrl.signal, onQueue })) {
          if (!started) begin();
          const near = log.scrollHeight - log.scrollTop - log.clientHeight < 160;
          msg.variants[msg.v] = (base || msg.variants[msg.v]) + p;
          base = '';
          const el = log.querySelector(`[data-id="${msg.id}"] .text`);
          if (el) el.innerHTML = body(msg);
          if (near) bottom();
        }
        if (!started) toast('O modelo devolveu uma resposta vazia. Tente de novo ou troque de modelo.');
      } catch (e) {
        if (e.name !== 'AbortError') toast(e.message);
        if (e.code === 'refused' && started) { // resposta retirada: volta ao que era
          if (mode === 'reply' || mode === 'nudge') chat.messages.pop();
          else if (mode === 'again') { msg.variants.pop(); msg.v = msg.variants.length - 1; }
          else msg.variants[msg.v] = before;
          started = false;
        }
      } finally {
        if (started) { msg.at = Date.now(); if (mode === 'reply') chat.turns = (chat.turns || 0) + 1; await save().catch(() => toast('Não consegui salvar. Verifique o espaço do aparelho.')); }
        job = null;
        if (log.isConnected) { draw(); if (started) bottom(); }
      }
      if (started && !ctrl.signal.aborted && chat.turns >= LEARN_EVERY && log.isConnected) {
        bg = new AbortController();
        learn(bg.signal).catch(() => {}); // tenta de novo na próxima resposta
      }
    })();
    awake(current.done);
    draw();
    log.insertAdjacentHTML('beforeend', '<p class="typing">escrevendo…</p>'); bottom();
  }
  async function say(value, extra) {
    const last = chat.messages.at(-1);
    const minutes = last?.at ? Math.round((Date.now() - last.at) / 60000) : 0;
    if (minutes >= 5) signal(`Demorou ${minutes} min para responder a ${snippet(last)}`);
    chat.messages.push({ id: uid(), role: 'user', variants: [value], v: 0, at: Date.now(), ...extra });
    await save(); draw(); bottom(); generate('reply');
  }

  // Depois de 10 minutos sem resposta, a IA muda o rumo uma única vez.
  const idle = setInterval(checkIdle, 15000);
  function checkIdle() {
    const last = chat.messages.at(-1);
    if (job || document.hidden || sheet.open || !db.settings().nudge || box.value.trim() || last?.role !== 'assistant' || last.nudge || !last.at) return;
    if (Date.now() - last.at < IDLE || !chat.messages.some(m => m.role === 'user')) return;
    signal(`Parou de responder por mais de 10 minutos depois de ${snippet(last)}`);
    generate('nudge');
  }
  document.addEventListener('visibilitychange', checkIdle);
  leave = () => { clearInterval(idle); document.removeEventListener('visibilitychange', checkIdle); bg?.abort(); };

  log.onclick = async e => {
    if (e.target.matches('img.scene, img.cover, .present img')) return openSheet(`<img class="full" src="${esc(e.target.src)}" alt="${esc(e.target.alt)}">`);
    const btn = e.target.closest('button');
    if (!btn || job) return;
    const p = pending();
    if (btn.id === 'roll') return say(resolve(p.check, player, chat.bonus).text, { dice: true });
    if (btn.dataset.choice) return say(`*Escolho:* ${p.choices[btn.dataset.choice]}`);
    const act = btn.dataset.do;
    if (!act) return;
    const i = chat.messages.findIndex(m => m.id === btn.closest('article').dataset.id), m = chat.messages[i];
    if (act === 'again') signal(`Pediu outra versão de ${snippet(m)}`);
    if (['again', 'more', 'reply'].includes(act)) return generate(act);
    if (act === 'good' || act === 'bad') {
      m.vote = act === 'good' ? 1 : -1;
      signal(`${act === 'good' ? 'Gostou' : 'Não gostou'} de ${snippet(m)}`);
      toast('Anotado. Isso ajusta as próximas respostas.');
    }
    if (act === 'prev' || act === 'next') { m.v = (m.v + (act === 'next' ? 1 : -1) + m.variants.length) % m.variants.length; delete m.vote; }
    if (act === 'del') { if (!await sure('Apagar esta mensagem?')) return; chat.messages.splice(i, 1); }
    if (act === 'edit') return editMessage(m);
    await save(); draw();
  };
  function openSheet(html) { sheet.innerHTML = `<form method="dialog">${html}<button class="btn" value="x" formnovalidate>Fechar</button></form>`; sheet.showModal(); }
  function editMessage(m) {
    openSheet(`<h2>Editar mensagem</h2><textarea id="t" rows="10" aria-label="Texto">${esc(text(m))}</textarea><button type="button" class="btn primary" id="ok">Salvar</button>`);
    $('#ok').onclick = async () => {
      if (m.role === 'assistant') signal(`Corrigiu à mão uma resposta para: "${$('#t').value.slice(0, 200)}"`);
      m.variants[m.v] = $('#t').value; await save(); sheet.close(); draw();
    };
  }
  $('#menu').onclick = async () => {
    if (job) return toast('Espere a resposta terminar ou toque em parar.');
    const others = await chatsOf(char.id);
    openSheet(`${player ? `<div class="card">${avatar(player)}<span><b>${esc(player.name)}</b><small class="wrap">${ATTRS.map(a => `${a} ${Number(player.attrs?.[a] || 0) + (chat.bonus?.attr === a ? 1 : 0)}${chat.bonus?.attr === a ? ' (+1 do poder)' : ''}`).join(' · ')}</small></span></div>` : ''}
      <h2>Memória</h2>
      <label>Fatos fixados<small>Sempre lembrados.</small><textarea id="pinned" rows="3">${esc(chat.pinned)}</textarea></label>
      <label>Estado e consequências<small>O mestre atualiza sozinho.</small><textarea id="world" rows="5">${esc(chat.world)}</textarea></label>
      <label>Direção da escrita<small>O que o crítico mandou melhorar.</small><textarea id="direction" rows="4">${esc(chat.direction)}</textarea></label>
      <label>Resumo da história<small>Criado quando a conversa cresce.</small><textarea id="summary" rows="5">${esc(chat.summary)}</textarea></label>
      <button type="button" class="btn primary" id="mem">Salvar memória</button>
      <h2>Conversas</h2>${others.map(o => `<a class="btn" href="#/chat/${o.id}">${o.id === chat.id ? '● ' : ''}${new Date(o.created).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · ${o.messages.length} mensagens</a>`).join('')}
      <a class="btn" href="#/comecar/${char.id}">Nova conversa</a>
      <a class="btn" href="#/editar/${char.id}">Editar ${KINDS[kindOf(char)].one}</a>
      <button type="button" class="btn danger" id="drop">Apagar esta conversa</button>`);
    $('#mem').onclick = async () => { for (const k of ['pinned', 'world', 'direction', 'summary']) chat[k] = $('#' + k).value; await save(); sheet.close(); toast('Memória salva.'); };
    $('#drop').onclick = async () => { if (await sure('Apagar esta conversa?')) { bg?.abort(); await db.del('chats', chat.id); go('#/'); } };
  };
  $('#pic').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file || job || box.disabled) return;
    const set = db.settings();
    if (!api.ready(set)) return toast('Escolha a chave e o modelo em Ajustes.');
    const ctrl = new AbortController(), current = job = { ctrl };
    draw(); log.insertAdjacentHTML('beforeend', '<p class="typing">olhando a imagem…</p>'); bottom();
    let shot = null;
    current.done = (async () => {
      try {
        const data = await resize(file);
        const seen = await readImages([{ data }], set, { signal: ctrl.signal, onQueue });
        shot = { image: data, look: `${seen.looks[0]} ${seen.appearance}`.trim() };
      } catch (err) { if (err.name !== 'AbortError') toast(err.message); }
      job = null;
      if (log.isConnected) draw();
    })();
    await current.done;
    if (shot && log.isConnected) { const value = box.value.trim() || '*Mostro uma imagem.*'; box.value = ''; say(value, shot); }
  };
  box.oninput = () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 160) + 'px'; };
  $('#composer').onsubmit = async e => {
    e.preventDefault();
    if (job) return job.ctrl.abort();
    const value = box.value.trim();
    if (!value) return;
    box.value = ''; box.oninput();
    say(value);
  };
  draw(); bottom(); checkIdle();
}

/* ---------- Ajustes ---------- */
async function settingsView() {
  const s = db.settings();
  app.innerHTML = `<header><a class="icon" href="#/" aria-label="Voltar">‹</a><h1>Ajustes</h1></header>
  <form class="page">
    <h2>Modelo</h2>
    ${inClaude ? `<p class="hint">Quem escreve é o Claude, usando o limite da sua conta. Suas histórias ficam salvas na conta. Cenas de sexo cortam antes do explícito nesta versão.</p>
    <label>Qualidade<select name="tier"><option value="default">Equilibrada</option><option value="complex" ${s.tier === 'complex' ? 'selected' : ''}>Máxima (mais lenta, gasta mais limite)</option></select></label>` : `    <label>Serviço<select name="provider">
      <option value="horde" ${s.provider === 'horde' ? 'selected' : ''}>AI Horde (grátis)</option>
      <option value="openrouter" ${s.provider === 'openrouter' ? 'selected' : ''}>OpenRouter (pago)</option></select></label>
    <div class="group" data-for="horde">
      <label>Modelo<small>No automático, responde o primeiro bom modelo livre.</small><select name="hordeModel"><option value="auto">Automático (recomendado)</option></select></label>
      <label>Chave do AI Horde (opcional)<small>Grátis em aihorde.net/register. Dá prioridade na fila.</small><input name="hordeKey" type="password" autocomplete="off" value="${esc(s.hordeKey)}"></label>
      <p class="hint">Os modelos rodam em computadores de voluntários, que tecnicamente podem ver textos e imagens. Não envie nome completo, endereço nem fotos íntimas ou de pessoas que não autorizaram.</p>
    </div>
    <div class="group" data-for="openrouter">
      <label>Chave do OpenRouter<small>Fica só neste aparelho. Crie em openrouter.ai/keys, com um limite de gasto.</small><input name="apiKey" type="password" autocomplete="off" value="${esc(s.apiKey)}"></label>
      <label>Modelo<small>Busque pelo nome ou cole o código. Para ler imagens, o modelo precisa aceitar imagem.</small><input name="model" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(s.model)}"></label>
      <div id="models" class="list"></div>
      <label class="check"><input type="checkbox" name="private" ${s.private ? 'checked' : ''}> Usar só provedores que não coletam meus dados</label>
    </div>`}
    <h2>Escrita</h2>
    ${field('taste', 'O que a IA aprendeu sobre você', s.taste, 'Atualizado enquanto você joga. Pode corrigir à vontade.', 5)}
    <label class="check"><input type="checkbox" name="nudge" ${s.nudge ? 'checked' : ''}> Mudar o rumo da cena se eu demorar mais de 10 minutos</label>
    ${inClaude ? '' : `<label>Criatividade <output>${s.temperature}</output><input name="temperature" type="range" min="0.3" max="1.5" step="0.05" value="${s.temperature}"></label>`}
    <label>Tamanho das respostas<select name="length">${Object.entries(LENGTHS).map(([k, v]) => `<option value="${k}" ${k === s.length ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <label>Memória recente<small>Mais memória deixa a resposta mais lenta ou mais cara.</small><select name="budget">${[[16000, 'Econômica'], [32000, 'Equilibrada'], [80000, 'Ampla']].map(([v, l]) => `<option value="${v}" ${v === Number(s.budget) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <h2>Quando jogar sem ficha</h2>
    <label>Seu nome<input name="userName" maxlength="60" value="${esc(s.userName)}"></label>
    ${field('persona', 'Sua persona', s.persona, 'Como os personagens veem você.')}
    <button class="btn primary">Salvar</button>
    <h2>Backup</h2>
    <p class="hint">${inClaude ? 'Use para levar suas histórias para o site ou guardar uma cópia.' : 'Tudo existe só neste navegador. Baixe uma cópia de vez em quando. As chaves não vão no arquivo.'}</p>
    <button type="button" class="btn" id="export">Baixar backup</button>
    <label class="btn">Restaurar backup<input type="file" id="import" accept="application/json,.json" hidden></label>
    <p class="hint">Versão ${VERSION}</p>
  </form>`;
  if (inClaude) {
    $('form').onsubmit = async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try {
        await db.saveSettings({ ...db.settings(), ...f, userName: f.userName.trim(), budget: Number(f.budget), nudge: e.target.elements.nudge.checked });
        toast('Ajustes salvos.'); go('#/');
      } catch { toast('Não consegui salvar agora. Tente de novo.'); }
    };
    return backup();
  }
  const form = $('form'), results = $('#models'), model = form.elements.model;
  let list = null;
  const provider = form.elements.provider, horde = form.elements.hordeModel;
  const toggle = () => form.querySelectorAll('.group').forEach(g => g.hidden = g.dataset.for !== provider.value);
  provider.onchange = toggle; toggle();
  if (s.hordeModel !== 'auto') horde.add(new Option(s.hordeModel.split('/').pop(), s.hordeModel, true, true));
  api.hordeModels().then(l => l.filter(m => m.context >= 16000 && m.id !== s.hordeModel).forEach(m => horde.add(new Option(m.name, m.id)))).catch(() => {});
  const price = n => Number.isFinite(n) && n >= 0 ? `US$ ${n.toFixed(2)}` : '?';
  model.oninput = async () => {
    try { list ??= await api.models(); } catch { results.innerHTML = '<p class="hint">Não consegui carregar a lista de modelos.</p>'; return; }
    const q = model.value.toLowerCase().trim();
    const hits = list.filter(m => !q || `${m.id} ${m.name}`.toLowerCase().includes(q)).slice(0, 12);
    results.innerHTML = hits.map(m => `<button type="button" class="card" data-id="${esc(m.id)}"><span><b>${m.suggested ? '★ ' : ''}${esc(m.name)}</b><small>${price(m.input)} entrada · ${price(m.output)} saída, por milhão de tokens</small></span></button>`).join('') || '<p class="hint">Nenhum modelo encontrado.</p>';
  };
  model.onfocus = model.oninput;
  results.onclick = e => { const b = e.target.closest('[data-id]'); if (b) { model.value = b.dataset.id; results.innerHTML = ''; } };
  form.elements.temperature.oninput = e => $('output').value = e.target.value;
  form.onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form)), chosen = f.model.trim();
    const isPrivate = form.elements.private.checked, nudge = form.elements.nudge.checked;
    if (chosen && f.provider === 'openrouter') list ??= await api.models().catch(() => null);
    const thinking = list ? list.find(m => m.id === chosen)?.thinking ?? '' : chosen === s.model ? s.thinking : '';
    db.saveSettings({ ...f, thinking, nudge, apiKey: f.apiKey.trim(), hordeKey: f.hordeKey.trim(), model: chosen, userName: f.userName.trim(), temperature: Number(f.temperature), budget: Number(f.budget), private: isPrivate });
    toast('Ajustes salvos.'); go('#/');
  };
  backup();
}
function backup() {
  $('#export').onclick = async () => {
    const data = { app: 'desired-reality', version: 2, taste: db.settings().taste, characters: await db.all('characters'), chats: await db.all('chats') };
    const name = `desired-reality-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (inClaude) return saveFile(name, JSON.stringify(data)).catch(e => toast(e.message || 'O arquivo não foi salvo.'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  $('#import').onchange = async e => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      const valid = data.app === 'desired-reality' && Array.isArray(data.characters) && Array.isArray(data.chats)
        && data.characters.every(c => c.id && c.name && (c.kind === 'universe' || c.age >= 18))
        && data.chats.every(c => c.id && c.characterId && Array.isArray(c.messages) && c.messages.every(m => typeof m.variants?.[m.v] === 'string'));
      if (!valid) throw 0;
      if (!await sure(`Restaurar ${data.characters.length} fichas e ${data.chats.length} conversas? Itens iguais serão substituídos.`)) return;
      await db.putMany(data);
      if (typeof data.taste === 'string') db.saveSettings({ ...db.settings(), taste: data.taste });
      toast('Backup restaurado.'); go('#/');
    } catch { toast('Esse arquivo não é um backup válido.'); }
  };
}

/* ---------- Rotas ---------- */
async function route() {
  leave(); leave = () => {};
  if (job) { job.ctrl.abort(); await job.done; }
  const [, view, id] = (inClaude ? path : location.hash).split('/');
  try {
    await ({ novo: () => editor(null, id), editar: () => editor(id), abrir: () => openEntity(id), comecar: () => startView(id), chat: () => chatView(id), ajustes: settingsView }[view] || home)();
  } catch (e) { console.error(e); toast('Algo deu errado ao abrir esta tela.'); }
}
async function boot(saved) {
  if (inClaude) app.innerHTML = '<p class="empty">Abrindo suas histórias…</p>';
  try {
    const slow = new Promise((_, no) => setTimeout(() => no(new Error('demorou')), 30000));
    if (!await Promise.race([db.start(), slow])) toast('Sem acesso aos dados da conta: nesta visita, tudo fica só neste navegador.');
  } catch (e) {
    console.error(e);
    app.innerHTML = '<section class="page"><p class="empty">Não consegui abrir suas histórias. Elas continuam guardadas.</p><button class="btn primary">Tentar de novo</button></section>';
    $('button').onclick = () => boot(saved);
    return;
  }
  if (saved?.path) path = saved.path;
  await route();
  for (const [k, v] of Object.entries(saved?.fields || {})) { const el = $(`[name="${k}"],#${k}`); if (el) el.value = v; }
}
if (inClaude) {
  // Uma versão nova recarrega a página: guarda a tela e o que estava sendo digitado.
  const hot = window.claude.hot;
  hot?.snapshot?.(() => ({ path, fields: Object.fromEntries([...app.querySelectorAll('textarea,input:not([type=file],[type=password],[type=checkbox],[type=radio])')].filter(e => (e.name || e.id) && e.value).map(e => [e.name || e.id, e.value])) }));
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);
} else {
  addEventListener('hashchange', route);
  boot();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
