import * as db from './db.js';
import * as api from './api.js';
import { esc, format } from './format.js';
import { LENGTHS, text, buildMessages, toSummarize, summaryMessages } from './prompt.js';

const app = document.getElementById('app');
const $ = (q, el = app) => el.querySelector(q);
const uid = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
let job = null; // geração em andamento: { ctrl, done }
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = '', 5000);
}
const go = h => { location.hash === h ? route() : location.hash = h; };
const avatar = c => c.avatar
  ? `<img class="avatar" src="${esc(c.avatar)}" alt="">`
  : `<span class="avatar" aria-hidden="true">${esc(c.name[0]?.toUpperCase())}</span>`;
const newChat = c => ({ id: uid(), characterId: c.id, created: Date.now(), updated: Date.now(), pinned: '', summary: '',
  messages: c.greeting ? [{ id: uid(), role: 'assistant', variants: [c.greeting], v: 0 }] : [] });
const chatsOf = async id => (await db.all('chats')).filter(c => c.characterId === id).sort((a, b) => b.updated - a.updated);

/* ---------- Início ---------- */
async function home() {
  const [chars, chats] = await Promise.all([db.all('characters'), db.all('chats')]);
  const last = id => chats.filter(c => c.characterId === id).sort((a, b) => b.updated - a.updated)[0];
  chars.sort((a, b) => (last(b.id)?.updated ?? b.created) - (last(a.id)?.updated ?? a.created));
  const set = db.settings();
  app.innerHTML = `<header><h1>Desired Reality</h1><a class="icon" href="#/ajustes" aria-label="Ajustes">⚙</a></header>
  <section class="page">
    ${api.ready(set) ? '' : '<a class="notice" href="#/ajustes">Falta conectar um modelo. Toque aqui para configurar.</a>'}
    ${chars.length ? '' : '<p class="empty">Ninguém por aqui ainda.<br>Crie seu primeiro personagem.</p>'}
    <div class="list">${chars.map(c => {
      const m = last(c.id)?.messages.at(-1);
      return `<a class="card" href="#/personagem/${c.id}">${avatar(c)}<span><b>${esc(c.name)}</b><small>${esc((m ? text(m) : c.tagline || '').slice(0, 110))}</small></span></a>`;
    }).join('')}</div>
    <a class="btn primary" href="#/novo">Criar personagem</a>
  </section>`;
}

async function openCharacter(id) {
  const c = await db.get('characters', id);
  if (!c) return go('#/');
  let chat = (await chatsOf(id))[0];
  if (!chat) await db.put('chats', chat = newChat(c));
  location.replace(`#/chat/${chat.id}`);
}

/* ---------- Personagem ---------- */
const field = (name, label, value, hint = '', rows = 4) => `<label>${label}${hint ? `<small>${hint}</small>` : ''}
  <textarea name="${name}" rows="${rows}">${esc(value)}</textarea></label>`;
function resize(file) {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onerror = () => fail(r.error);
    r.onload = () => {
      const img = new Image();
      img.onerror = () => fail(new Error('Imagem inválida'));
      img.onload = () => {
        const side = Math.min(img.width, img.height), cv = document.createElement('canvas');
        cv.width = cv.height = 384;
        cv.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 384, 384);
        ok(cv.toDataURL('image/jpeg', .85));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}
async function editor(id) {
  const old = id ? await db.get('characters', id) : null;
  if (id && !old) return go('#/');
  const c = old || { id: uid(), created: Date.now(), name: '', age: '' };
  let pic = c.avatar || '';
  app.innerHTML = `<header><a class="icon" href="${id ? `#/personagem/${id}` : '#/'}" aria-label="Voltar">‹</a><h1>${id ? 'Editar' : 'Novo personagem'}</h1></header>
  <form class="page">
    <label>Nome<input name="name" required maxlength="60" value="${esc(c.name)}"></label>
    <label>Idade<small>Só personagens adultos, a partir de 18 anos.</small><input name="age" type="number" inputmode="numeric" min="18" required value="${esc(c.age)}"></label>
    <label>Foto<input id="pic" type="file" accept="image/*"></label>
    <label>Frase curta<input name="tagline" maxlength="120" value="${esc(c.tagline)}"></label>
    ${field('personality', 'Personalidade e história', c.personality, 'Aparência, desejos, medos, defeitos, segredos. Quanto mais específico, melhor.', 8)}
    ${field('scenario', 'Cenário', c.scenario, 'Onde vocês estão e qual a relação entre vocês.')}
    ${field('greeting', 'Primeira mensagem', c.greeting, 'Define o tom e o tamanho das respostas. Use {{user}} para o seu nome.', 6)}
    ${field('examples', 'Exemplos de fala', c.examples)}
    <button class="btn primary">Salvar</button>
    ${id ? '<button type="button" class="btn danger" id="del">Apagar personagem</button>' : ''}
  </form>`;
  $('#pic').onchange = async e => {
    if (!e.target.files[0]) return;
    try { pic = await resize(e.target.files[0]); toast('Foto pronta. Salve para aplicar.'); }
    catch { toast('Não consegui abrir essa imagem.'); }
  };
  $('form').onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    f.name = f.name.trim(); f.age = Number(f.age);
    if (!f.name || !(f.age >= 18)) return toast('Preencha o nome e uma idade a partir de 18.');
    await db.put('characters', { ...c, ...f, avatar: pic });
    go(`#/personagem/${c.id}`);
  };
  if (id) $('#del').onclick = async () => {
    if (!confirm(`Apagar ${c.name} e todas as conversas?`)) return;
    for (const chat of await chatsOf(id)) await db.del('chats', chat.id);
    await db.del('characters', id);
    go('#/');
  };
}

/* ---------- Conversa ---------- */
async function chatView(id) {
  const chat = await db.get('chats', id);
  const char = chat && await db.get('characters', chat.characterId);
  if (!char) return go('#/');
  const save = () => { chat.updated = Date.now(); return db.put('chats', chat); };
  const show = s => format(s.replaceAll('{{user}}', db.settings().userName || 'Você').replaceAll('{{char}}', char.name));
  app.innerHTML = `<header><a class="icon" href="#/" aria-label="Voltar">‹</a>${avatar(char)}<h1>${esc(char.name)}</h1><button class="icon" id="menu" aria-label="Opções da conversa">⋯</button></header>
  <section id="log"></section>
  <form id="composer"><textarea rows="1" aria-label="Mensagem" placeholder="Escreva sua parte…"></textarea><button class="send" aria-label="Enviar">➤</button></form>
  <dialog id="sheet"></dialog>`;
  const log = $('#log'), input = $('#composer textarea'), send = $('.send'), sheet = $('#sheet');
  const bottom = () => { log.scrollTop = log.scrollHeight; };

  function draw() {
    const end = chat.messages.length - 1;
    log.innerHTML = chat.messages.map((m, i) => `<article class="${m.role}" data-id="${m.id}"><div class="text">${show(text(m))}</div>
      ${job ? '' : `<nav>
        ${m.role === 'assistant' && i === end ? `${m.variants.length > 1 ? `<button data-do="prev" aria-label="Versão anterior">‹</button><span>${m.v + 1}/${m.variants.length}</span><button data-do="next" aria-label="Próxima versão">›</button>` : ''}
          ${i > 0 ? '<button data-do="again">Outra</button>' : ''}<button data-do="more">Continuar</button>` : ''}
        ${m.role === 'user' && i === end ? '<button data-do="reply">Responder</button>' : ''}
        <button data-do="edit">Editar</button><button data-do="del">Apagar</button></nav>`}</article>`).join('');
    send.textContent = job ? '■' : '➤';
    send.setAttribute('aria-label', job ? 'Parar' : 'Enviar');
  }

  function onQueue(position, wait) {
    const el = log.querySelector('.typing');
    if (!el || !position) return;
    const time = wait < 60 ? `${wait} s` : `${Math.ceil(wait / 60)} min`;
    el.textContent = `na fila: ${position}º, cerca de ${time}`;
  }

  async function compress(set, signal) {
    const msgs = toSummarize(chat, Number(set.budget));
    if (!msgs.length) return;
    let out = '';
    for await (const p of api.complete({ set, messages: summaryMessages(char, chat, set, msgs), maxTokens: 1000, temperature: .3, signal, onQueue })) out += p;
    if (!out.trim()) return;
    chat.summary = out.trim();
    msgs.forEach(m => m.summarized = true);
    await save();
  }

  // mode: 'reply' nova mensagem, 'again' nova versão da última, 'more' continua a última
  function generate(mode) {
    if (job) return;
    const set = db.settings();
    if (!api.ready(set)) { toast('Escolha a chave e o modelo em Ajustes.'); return; }
    const ctrl = new AbortController();
    const current = job = { ctrl };
    current.done = (async () => {
      const last = chat.messages.at(-1);
      let msg = last, base = '', started = false;
      try {
        // A memória é um extra: se o resumo falhar, a conversa continua.
        if (mode === 'reply') await compress(set, ctrl.signal).catch(e => { if (e.name === 'AbortError') throw e; toast('Não consegui atualizar a memória agora.'); });
        const ctx = mode === 'again' ? { ...chat, messages: chat.messages.slice(0, -1) } : chat;
        const messages = buildMessages(char, ctx, set, mode === 'more' ? '[Continue a sua última mensagem exatamente de onde parou, sem repetir nada.]' : '');
        const begin = () => {
          started = true;
          if (mode === 'reply') chat.messages.push(msg = { id: uid(), role: 'assistant', variants: [''], v: 0 });
          else if (mode === 'again') { msg.variants.push(''); msg.v = msg.variants.length - 1; }
          else base = text(msg).trimEnd() + ' ';
          draw();
        };
        for await (const p of api.complete({ set, messages, maxTokens: LENGTHS[set.length].tokens, signal: ctrl.signal, onQueue })) {
          if (!started) begin();
          const near = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
          msg.variants[msg.v] = (base || msg.variants[msg.v]) + p;
          base = '';
          const el = log.querySelector(`[data-id="${msg.id}"] .text`);
          if (el) el.innerHTML = show(text(msg));
          if (near) bottom();
        }
        if (!started) toast('O modelo devolveu uma resposta vazia. Tente de novo ou troque de modelo.');
      } catch (e) {
        if (e.name !== 'AbortError') toast(e.message);
      } finally {
        if (started) await save().catch(() => toast('Não consegui salvar. Verifique o espaço do aparelho.'));
        job = null;
        if (log.isConnected) draw();
      }
    })();
    draw();
    log.insertAdjacentHTML('beforeend', '<p class="typing">escrevendo…</p>'); bottom();
  }

  log.onclick = async e => {
    const act = e.target.closest('button')?.dataset.do;
    if (!act || job) return;
    const i = chat.messages.findIndex(m => m.id === e.target.closest('article').dataset.id), m = chat.messages[i];
    if (['again', 'more', 'reply'].includes(act)) return generate(act);
    if (act === 'prev' || act === 'next') m.v = (m.v + (act === 'next' ? 1 : -1) + m.variants.length) % m.variants.length;
    if (act === 'del') { if (!confirm('Apagar esta mensagem?')) return; chat.messages.splice(i, 1); }
    if (act === 'edit') return editMessage(m);
    await save(); draw();
  };
  function openSheet(html) { sheet.innerHTML = `<form method="dialog">${html}<button class="btn" value="x" formnovalidate>Fechar</button></form>`; sheet.showModal(); }
  function editMessage(m) {
    openSheet(`<h2>Editar mensagem</h2><textarea id="t" rows="10" aria-label="Texto">${esc(text(m))}</textarea><button type="button" class="btn primary" id="ok">Salvar</button>`);
    $('#ok').onclick = async () => { m.variants[m.v] = $('#t').value; await save(); sheet.close(); draw(); };
  }
  $('#menu').onclick = async () => {
    if (job) return toast('Espere a resposta terminar ou toque em parar.');
    const others = await chatsOf(char.id);
    openSheet(`<h2>Memória</h2>
      <label>Fatos fixados<small>Sempre lembrados.</small><textarea id="pinned" rows="4">${esc(chat.pinned)}</textarea></label>
      <label>Resumo da história<small>Criado sozinho quando a conversa cresce. Pode corrigir.</small><textarea id="summary" rows="6">${esc(chat.summary)}</textarea></label>
      <button type="button" class="btn primary" id="mem">Salvar memória</button>
      <h2>Conversas</h2>${others.map(o => `<a class="btn" href="#/chat/${o.id}">${o.id === chat.id ? '● ' : ''}${new Date(o.created).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · ${o.messages.length} mensagens</a>`).join('')}
      <button type="button" class="btn" id="new">Nova conversa</button>
      <a class="btn" href="#/editar/${char.id}">Editar personagem</a>
      <button type="button" class="btn danger" id="drop">Apagar esta conversa</button>`);
    $('#mem').onclick = async () => { chat.pinned = $('#pinned').value; chat.summary = $('#summary').value; await save(); sheet.close(); toast('Memória salva.'); };
    $('#new').onclick = async () => { const n = newChat(char); await db.put('chats', n); go(`#/chat/${n.id}`); };
    $('#drop').onclick = async () => { if (confirm('Apagar esta conversa?')) { await db.del('chats', chat.id); go('#/'); } };
  };
  input.oninput = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; };
  $('#composer').onsubmit = async e => {
    e.preventDefault();
    if (job) return job.ctrl.abort();
    const value = input.value.trim();
    if (!value) return;
    chat.messages.push({ id: uid(), role: 'user', variants: [value], v: 0 });
    input.value = ''; input.oninput();
    await save(); draw(); bottom(); generate('reply');
  };
  draw(); bottom();
}

/* ---------- Ajustes ---------- */
async function settingsView() {
  const s = db.settings();
  app.innerHTML = `<header><a class="icon" href="#/" aria-label="Voltar">‹</a><h1>Ajustes</h1></header>
  <form class="page">
    <h2>Modelo</h2>
    <label>Serviço<select name="provider">
      <option value="horde" ${s.provider === 'horde' ? 'selected' : ''}>AI Horde (grátis)</option>
      <option value="openrouter" ${s.provider === 'openrouter' ? 'selected' : ''}>OpenRouter (pago)</option></select></label>
    <div class="group" data-for="horde">
      <label>Modelo<small>No automático, responde o primeiro bom modelo livre.</small><select name="hordeModel"><option value="auto">Automático (recomendado)</option></select></label>
      <label>Chave do AI Horde (opcional)<small>Grátis em aihorde.net/register. Dá prioridade na fila.</small><input name="hordeKey" type="password" autocomplete="off" value="${esc(s.hordeKey)}"></label>
      <p class="hint">Os modelos rodam em computadores de voluntários, que tecnicamente podem ver o texto. Não escreva nome completo, endereço nem outros dados reais.</p>
    </div>
    <div class="group" data-for="openrouter">
    <label>Chave do OpenRouter<small>Fica só neste aparelho. Crie em openrouter.ai/keys, com um limite de gasto.</small><input name="apiKey" type="password" autocomplete="off" value="${esc(s.apiKey)}"></label>
    <label>Modelo<small>Busque pelo nome ou cole o código.</small><input name="model" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(s.model)}"></label>
    <div id="models" class="list"></div>
    <label class="check"><input type="checkbox" name="private" ${s.private ? 'checked' : ''}> Usar só provedores que não coletam meus dados</label>
    </div>
    <label>Criatividade <output>${s.temperature}</output><input name="temperature" type="range" min="0.3" max="1.5" step="0.05" value="${s.temperature}"></label>
    <label>Tamanho das respostas<select name="length">${Object.entries(LENGTHS).map(([k, v]) => `<option value="${k}" ${k === s.length ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <label>Memória recente<small>Mais memória custa mais por mensagem.</small><select name="budget">${[[16000, 'Econômica'], [32000, 'Equilibrada'], [80000, 'Ampla']].map(([v, l]) => `<option value="${v}" ${v === Number(s.budget) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <h2>Você na história</h2>
    <label>Seu nome<input name="userName" maxlength="60" value="${esc(s.userName)}"></label>
    ${field('persona', 'Sua persona', s.persona, 'Como os personagens veem você.')}
    <button class="btn primary">Salvar</button>
    <h2>Backup</h2>
    <p class="hint">Suas conversas existem só neste navegador. Baixe uma cópia de vez em quando. A chave não vai no arquivo.</p>
    <button type="button" class="btn" id="export">Baixar backup</button>
    <label class="btn">Restaurar backup<input type="file" id="import" accept="application/json,.json" hidden></label>
  </form>`;
  const form = $('form'), box = $('#models'), model = form.elements.model;
  let list = null;
  const provider = form.elements.provider, horde = form.elements.hordeModel;
  const toggle = () => form.querySelectorAll('.group').forEach(g => g.hidden = g.dataset.for !== provider.value);
  provider.onchange = toggle; toggle();
  if (s.hordeModel !== 'auto') horde.add(new Option(s.hordeModel.split('/').pop(), s.hordeModel, true, true));
  api.hordeModels().then(l => l.filter(m => m.context >= 8000 && m.id !== s.hordeModel).forEach(m => horde.add(new Option(m.name, m.id)))).catch(() => {});
  const price = n => Number.isFinite(n) && n >= 0 ? `US$ ${n.toFixed(2)}` : '?';
  model.oninput = async () => {
    try { list ??= await api.models(); } catch { box.innerHTML = '<p class="hint">Não consegui carregar a lista de modelos.</p>'; return; }
    const q = model.value.toLowerCase().trim();
    const hits = list.filter(m => !q || `${m.id} ${m.name}`.toLowerCase().includes(q)).slice(0, 12);
    box.innerHTML = hits.map(m => `<button type="button" class="card" data-id="${esc(m.id)}"><span><b>${m.suggested ? '★ ' : ''}${esc(m.name)}</b><small>${price(m.input)} entrada · ${price(m.output)} saída, por milhão de tokens</small></span></button>`).join('') || '<p class="hint">Nenhum modelo encontrado.</p>';
  };
  model.onfocus = model.oninput;
  box.onclick = e => { const b = e.target.closest('[data-id]'); if (b) { model.value = b.dataset.id; box.innerHTML = ''; } };
  form.elements.temperature.oninput = e => $('output').value = e.target.value;
  form.onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form)), chosen = f.model.trim();
    const isPrivate = form.elements.private.checked;
    if (chosen && f.provider === 'openrouter') list ??= await api.models().catch(() => null);
    const thinking = list ? list.find(m => m.id === chosen)?.thinking ?? '' : chosen === s.model ? s.thinking : '';
    db.saveSettings({ ...f, thinking, apiKey: f.apiKey.trim(), hordeKey: f.hordeKey.trim(), model: chosen, userName: f.userName.trim(), temperature: Number(f.temperature), budget: Number(f.budget), private: isPrivate });
    toast('Ajustes salvos.'); go('#/');
  };
  $('#export').onclick = async () => {
    const data = { app: 'desired-reality', version: 1, characters: await db.all('characters'), chats: await db.all('chats') };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `desired-reality-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  $('#import').onchange = async e => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      const valid = data.app === 'desired-reality' && Array.isArray(data.characters) && Array.isArray(data.chats)
        && data.characters.every(c => c.id && c.name && c.age >= 18)
        && data.chats.every(c => c.id && c.characterId && Array.isArray(c.messages) && c.messages.every(m => typeof m.variants?.[m.v] === 'string'));
      if (!valid) throw 0;
      if (!confirm(`Restaurar ${data.characters.length} personagens e ${data.chats.length} conversas? Itens iguais serão substituídos.`)) return;
      await db.putMany(data); toast('Backup restaurado.'); go('#/');
    } catch { toast('Esse arquivo não é um backup válido.'); }
  };
}

/* ---------- Rotas ---------- */
async function route() {
  if (job) { job.ctrl.abort(); await job.done; }
  const [, view, id] = location.hash.split('/');
  try {
    await ({ novo: () => editor(), editar: () => editor(id), personagem: () => openCharacter(id), chat: () => chatView(id), ajustes: settingsView }[view] || home)();
  } catch (e) { console.error(e); toast('Algo deu errado ao abrir esta tela.'); }
}
addEventListener('hashchange', route);
route();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
