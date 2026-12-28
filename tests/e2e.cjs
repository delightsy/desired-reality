// node tests/e2e.cjs  (OpenRouter simulado; precisa do Playwright)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..'), shots = process.env.SHOTS;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, s) => {
  const f = path.join(root, q.url === '/' ? 'index.html' : path.normalize(q.url.split('?')[0]));
  fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); s.end(d); });
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = [], sent = [];
  let status = 200, hang = false;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => /Content Security|TypeError/.test(m.text()) && errors.push(m.text()));
  await page.route('https://openrouter.ai/**', async r => {
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    if (r.request().url().endsWith('/models')) return r.fulfill({ headers: h, json: { data: [{ id: 'aion-labs/aion-2.0', name: 'Pensa', reasoning: { mandatory: true } }, { id: 'teste/modelo', name: 'Modelo de Teste', pricing: { prompt: '0.000001', completion: '0.000002' } }] } });
    sent.push(r.request().postDataJSON());
    if (hang) return;
    if (status !== 200) return r.fulfill({ status, headers: h, json: { error: { message: 'x' } } });
    const sys = String(sent.at(-1).messages[0].content);
    const out = /memória de uma/.test(sys) ? 'RESUMO-NOVO' : /editor exigente/.test(sys) ? 'ESTADO: Porta quebrada.\nLEITOR: Gosta de ironia.\nDIREÇÃO: Menos clichê.' : `*Ela ergue os olhos do livro.* "Resposta ${sent.length}."`;
    r.fulfill({ headers: { ...h, 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\ndata: [DONE]\n\n` });
  });
  const shot = n => shots && page.screenshot({ path: path.join(shots, n + '.png') });
  const hordeSent = [];
  await page.route('https://oai.aihorde.net/**', r => {
    const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    if (r.request().url().endsWith('/models')) return r.fulfill({ headers: h, json: { data: [{ id: 'koboldcpp/RPBizkit-26B', context_length: 65536, top_provider: { max_completion_tokens: 4096 }, supported_parameters: ['reasoning_effort'] }] } });
    hordeSent.push(r.request().postDataJSON());
    r.fulfill({ headers: { ...h, 'content-type': 'text/event-stream' }, body: ': horde queue_position=1 wait_time=5\n\ndata: {"choices":[{"delta":{"content":"Resposta grátis"}}]}\n\ndata: [DONE]\n\n' });
  });
  const say = async t => {
    const n = sent.length;
    await page.fill('#composer textarea', t); await page.click('.send');
    for (let i = 0; sent.length === n; i++) { assert.ok(i < 200, 'pedido não saiu'); await page.waitForTimeout(25); }
  };
  const nav = n => page.locator(`#log article:last-child [data-do=${n}]`);

  await page.goto(`http://localhost:${server.address().port}/`);
  assert.equal(await page.locator('.notice').count(), 0, 'funciona sem configurar');
  await page.click('a[href="#/ajustes"]');
  await shot('horde');
  await page.selectOption('[name=provider]', 'openrouter');
  await page.fill('[name=apiKey]', 'chave-falsa');
  await page.fill('[name=model]', 'teste');
  await page.click('#models .card');
  await page.fill('[name=userName]', 'Alex');
  await shot('ajustes');
  await page.click('form .primary');
  await page.click('a:has-text("Criar personagem")');
  await page.fill('[name=name]', 'Helena');
  await page.fill('[name=age]', '17');
  await page.click('form .primary');
  assert.match(page.url(), /novo/, 'menor de 18 não pode ser salvo');
  await page.fill('[name=age]', '34');
  await page.fill('[name=personality]', 'Bibliotecária cética e irônica.');
  await page.fill('[name=greeting]', '*A chuva bate nos vitrais.* "Estamos fechados, {{user}}."');
  await page.click('form .primary');
  await page.click('text=Começar');
  await page.waitForSelector('#log article');
  assert.match(await page.textContent('#log'), /fechados, Alex/);

  await say('*Entro mesmo assim.* "Preciso de um livro."');
  await nav('again').waitFor();
  assert.equal(sent[0].provider.data_collection, 'deny');
  await nav('again').click();
  await page.waitForSelector('text=2/2');
  assert.equal(sent[1].messages.at(-1).role, 'user', 'nova versão não reenvia a antiga');
  await nav('more').click();
  await page.waitForSelector('text=Resposta 3');
  assert.match(await page.textContent('#log article:last-child'), /Resposta 2[\s\S]*Resposta 3/);
  await shot('conversa');
  await nav('edit').click();
  await page.fill('#t', 'Texto editado'); await page.click('#ok');
  await page.waitForSelector('#log article:last-child .text:has-text("Texto editado")');

  status = 402; await say('oi');
  await page.waitForSelector('#toast.on:has-text("créditos")');
  status = 200; await nav('reply').click(); await nav('again').waitFor();

  hang = true; await say('parar'); await page.waitForSelector('.typing');
  await page.click('.send'); await nav('reply').waitFor(); hang = false;
  await nav('reply').click(); await nav('again').waitFor();

  // Conversa longa: gera o resumo e usa ele no pedido seguinte.
  for (let i = 0; i < 5; i++) { await say('x'.repeat(9000)); await nav('again').waitFor(); }
  const scenes = () => sent.filter(b => /ficção interativa para adultos, e/.test(b.messages[0].content));
  assert.match(scenes().at(-1).messages[0].content, /RESUMO-NOVO/);
  assert.match(scenes().at(-1).messages[0].content, /Porta quebrada[\s\S]*Gosta de ironia[\s\S]*Menos clichê/, 'o crítico muda a direção');

  await page.reload(); await page.waitForSelector('#log article');
  await page.click('#menu');
  assert.equal(await page.inputValue('#summary'), 'RESUMO-NOVO');
  await page.goto(page.url().split('#')[0] + '#/ajustes');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const file = await dl.path(), raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes('chave-falsa'), 'backup sem a chave');
  await page.goto(page.url().split('#')[0] + '#/'); await page.waitForSelector('.grid .tile');
  await shot('inicio');
  await page.click('.grid .tile'); await page.click('#menu'); await page.click('text=Editar personagem'); await page.click('#del'); await page.click('dialog.sure [value=yes]');
  await page.waitForSelector('.empty');
  await page.goto(page.url().split('#')[0] + '#/ajustes');
  await page.setInputFiles('#import', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
  await page.click('dialog.sure [value=yes]');
  await page.waitForSelector('.tile:has-text("Helena")');
  // Modelo que pensa recebe folga de tokens.
  await page.goto(page.url().split('#')[0] + '#/ajustes');
  await page.fill('[name=model]', '');
  await page.waitForSelector('#models .card:first-child:has-text("★ Pensa")');
  await page.click('#models .card:first-child'); await page.click('form .primary');
  await page.click('.tile:has-text("Helena")');
  await say('oi'); await nav('again').waitFor();
  assert.equal(sent.at(-1).max_tokens, 5000);
  assert.equal(sent.at(-1).reasoning.exclude, true);
  assert.equal(sent[0].reasoning, undefined);
  // Serviço gratuito, sem chave.
  await page.goto(page.url().split('#')[0] + '#/ajustes');
  await page.selectOption('[name=provider]', 'horde'); await page.click('form .primary');
  await page.click('.tile:has-text("Helena")');
  await page.fill('#composer textarea', 'oi'); await page.click('.send');
  await page.waitForSelector('text=Resposta grátis');
  assert.deepEqual(hordeSent[0].models, ['koboldcpp/RPBizkit-26B']);
  assert.equal(hordeSent[0].model, undefined);
  assert.equal(hordeSent[0].provider, undefined);
  assert.deepEqual(errors, []);
  console.log('e2e ok');
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
