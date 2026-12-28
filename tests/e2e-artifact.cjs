// node tests/e2e-artifact.cjs: versão artefato com window.claude simulado.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..'), shots = process.env.SHOTS;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((q, s) => {
  const f = path.join(root, q.url === '/' ? 'artifact/index.html' : path.normalize(q.url.split('?')[0]));
  fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); s.end(d); });
});
function fakeClaude() {
  const load = () => JSON.parse(localStorage.getItem('fake-db') || '{}');
  const save = d => localStorage.setItem('fake-db', JSON.stringify(d));
  const check = (p, even) => { if (/[^\w\-.~:@+/]/.test(p) || (p.split('/').length % 2 === 0) !== even) throw new TypeError('caminho ' + p); };
  const doc = p => { check(p, true); return {
    get: async () => { const v = load()[p]; return { id: p.split('/').pop(), exists: v !== undefined, data: () => v }; },
    set: async v => { if (new Blob([JSON.stringify(v)]).size > 262144) throw { code: 'invalid_argument' }; const d = load(); d[p] = v; save(d); },
    delete: async () => { const d = load(); delete d[p]; save(d); } }; };
  const collection = p => { check(p, false); const q = { doc: id => doc(`${p}/${id}`), limit: () => q,
    get: async () => ({ docs: Object.entries(load()).filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), exists: true, data: () => v })) }) }; return q; };
  window.calls = []; window.mode = '';
  const sample = async (input, o = {}) => {
    if (!Array.isArray(input) || input[0].role !== 'user' || input.at(-1).role !== 'user' || input.some(m => typeof m.content !== 'string' || !m.content)) throw { code: 'invalid_request' };
    window.calls.push({ input, images: o.images?.length || 0, web: !!o.webSearch, tier: o.modelTier });
    await new Promise(r => setTimeout(r, 20));
    const last = input.at(-1).content, all = JSON.stringify(input);
    const out = o.images ? 'MENOR: não\nAPARÊNCIA: Barba ruiva.\nIMAGEM 1: sério\nIMAGEM 2: rindo'
      : /dossiê de interpretação/.test(last) ? 'IDADE: 35\nFRASE: Deus.\nAPARÊNCIA: Loiro.\nPERSONALIDADE: Orgulhoso.'
      : /Com base no dossiê/.test(last) ? 'VOZ: Solene.\nCENÁRIO: Telhado.\nABERTURA: *Ergo o martelo.*'
      : /editor exigente/.test(all) ? 'ESTADO: ok\nLEITOR: Ação.\nDIREÇÃO: Acelere.' : 'Resposta do Claude. [teste: Velocidade 12 | desviar]';
    o.onText?.({ text: out.slice(0, 9), delta: out.slice(0, 9) });
    if (window.mode === 'refused') throw { code: 'refused' };
    o.onText?.({ text: out, delta: out.slice(9) });
    return { text: out, truncated: false, sources: o.webSearch ? [{ url: 'https://exemplo.org/thor', title: 'Thor' }] : undefined };
  };
  sample.limits = async () => ({ images: { maxCount: 10 }, webSearch: { maxSearches: 5 } });
  const caps = { sample, db: { doc, collection }, user: { id: async () => 'u_1' }, downloads: { save: async f => { window.saved = f; } } };
  window.claude = { use: async n => caps[n] || null };
}
(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage(), errors = [], outside = [];
  await page.addInitScript(fakeClaude);
  page.on('pageerror', e => errors.push(e.message));
  const base = `http://localhost:${server.address().port}/`;
  page.on('request', r => { if (!r.url().startsWith(base) && /^http/.test(r.url())) outside.push(r.url()); });
  const shot = f => shots && page.screenshot({ path: path.join(shots, f + '.png') });
  await page.goto(base);

  // História pronta: um toque e já joga.
  await page.waitForSelector('[data-starter]'); await shot('art-inicio');
  await page.click('[data-starter=pronto-damon]'); await page.click('text=Começar');
  await page.waitForSelector('#log article');
  await page.evaluate(() => { window.mode = 'refused'; });
  await page.fill('#draft', 'Recusa.'); await page.click('.send');
  await page.waitForSelector('#toast.on:has-text("recusou")');
  assert.equal(await page.locator('#log article').count(), 2, 'resposta recusada some');
  await page.evaluate(() => { window.mode = ''; });
  await page.click('[data-do=reply]'); await page.waitForSelector('#roll'); await shot('art-cena');
  const call = await page.evaluate(() => window.calls.at(-1));
  assert.match(call.input[0].content, /Damon Salvatore[\s\S]*corte antes do explícito/);
  assert.equal(new URL(page.url()).hash, '');

  // Continua lá depois de recarregar.
  await page.reload(); await page.waitForSelector('.tile:has-text("Damon")');
  await page.click('.tile'); await page.waitForSelector('#roll');

  // Pesquisa na web e imagens.
  await page.click('header .icon'); await page.click('a:has-text("Criar personagem")');
  await page.fill('[name=name]', 'Thor'); await page.fill('[name=universe]', 'Marvel');
  const icon = path.join(root, 'icons/512.png');
  await page.setInputFiles('#pics', [icon, icon]); await page.waitForFunction(() => document.querySelectorAll('#shots figure').length === 2);
  await page.click('#research'); await page.waitForSelector('#step:has-text("Pronto")');
  assert.match(await page.textContent('#links'), /Thor/);
  await page.evaluate(() => { document.querySelector('[name=scenario]').value = 'ç"é palavra '.repeat(25000) + 'fim'; }); // força documento em partes
  await page.click('form .primary'); await page.waitForSelector('text=Quem você vai ser?');
  await page.reload(); await page.click('.tile:has-text("Thor")'); await page.waitForSelector('img.cover');
  await page.click('text=Editar personagem');
  assert.equal(await page.inputValue('[name=scenario]'), 'ç"é palavra '.repeat(25000) + 'fim');
  await page.click('#del'); await page.click('dialog.sure [value=yes]'); await page.waitForSelector('.tile:has-text("Damon")');
  const left = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('fake-db'))));
  assert.ok(!left.some(k => /img|\.\d+$/.test(k)), 'imagens e partes apagadas junto: ' + left);

  // Ajustes e backup.
  await page.click('a[aria-label=Ajustes]'); await page.selectOption('[name=tier]', 'complex'); await page.click('form .primary');
  await page.waitForSelector('.tabs'); await page.reload(); await page.click('a[aria-label=Ajustes]');
  assert.equal(await page.inputValue('[name=tier]'), 'complex');
  await page.click('#export'); await page.waitForFunction(() => window.saved);
  assert.match(await page.evaluate(() => window.saved.data), /Damon/);
  assert.deepEqual(errors, []); assert.deepEqual(outside, [], 'nada sai para outros sites');
  console.log('e2e-artifact ok');
  await browser.close(); server.close();
})().catch(e => { console.error(e.message.slice(0, 1500), e.stack.split('\n').filter(l => /tests/.test(l))[0]); process.exit(1); });
