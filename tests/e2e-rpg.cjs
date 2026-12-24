// node tests/e2e-rpg.cjs  (IA e wikis simuladas): pesquisa, imagens, universo, ficha, dado, escolha e demora.
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..'), shots = process.env.SHOTS;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, s) => {
  const f = path.join(root, q.url === '/' ? 'index.html' : path.normalize(q.url.split('?')[0]));
  fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); s.end(d); });
});
const DOSSIER = 'IDADE: 35\nFRASE: Deus do trovão.\nAPARÊNCIA: Loiro.\nPERSONALIDADE: Orgulhoso.\nCOMPORTAMENTO: Ri alto.\nHISTÓRIA: Asgard.\nRELAÇÕES: Loki.\nPODERES: Raios.';
const WORLD = 'FRASE: Heróis.\nMUNDO: Nova York.\nELENCO: Fury (60): tapa-olho.\nCONFLITOS: Invasão.\nABERTURA: Sirenes. Thor pousa diante de {{user}}.';
const VOICE = 'VOZ: Solene.\nCENÁRIO: Telhado.\nABERTURA: *Ergo o martelo.* "Quem és tu?"';
(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  const page = await ctx.newPage(), errors = [], sent = [];
  let minor = false, scene = ['Thor ri. [imagem: 1]\n[teste: Força 12 | erguer o portão]', 'O portão cede. [escolha: Entrar | Recuar]', 'Loki aparece.'], n = 0;
  await page.clock.install();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => /Content Security|TypeError/.test(m.text()) && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('https://*.wikipedia.org/**', r => r.fulfill({ headers: cors, json: {} }));
  await page.route('https://*.fandom.com/**', r => r.fulfill({ headers: cors, json: { parse: { title: 'Thor', wikitext: { '*': `Intro\n==Personality==\n${'Orgulhoso e leal. '.repeat(60)}` } } } }));
  await page.route('https://oai.aihorde.net/**', r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (r.request().url().endsWith('/models')) return r.fulfill({ headers: cors, json: { data: [{ id: 'x/RPBizkit-26B', context_length: 65536, architecture: { input_modalities: ['text', 'image'] }, top_provider: { max_completion_tokens: 4096 }, supported_parameters: ['reasoning_effort'] }] } });
    const b = r.request().postDataJSON(); sent.push(b);
    const all = JSON.stringify(b.messages), last = b.messages.at(-1).content;
    const out = Array.isArray(last) ? `MENOR: ${minor ? 'sim' : 'não'}\nAPARÊNCIA: Barba ruiva e cicatriz no olho.\nIMAGEM 1: sério, na chuva\nIMAGEM 2: rindo`
      : /dossiê de interpretação/.test(last) ? DOSSIER : /guia deste universo/.test(last) ? WORLD : /Com base no dossiê/.test(last) ? VOICE
      : /editor exigente/.test(all) ? 'ESTADO: ok\nLEITOR: Gosta de ação.\nDIREÇÃO: Acelere.' : scene[n++] ?? 'Fim.';
    r.fulfill({ headers: { ...cors, 'content-type': 'text/event-stream' }, body: `data: ${JSON.stringify({ choices: [{ delta: { content: out } }] })}\n\ndata: [DONE]\n\n` });
  });
  const shot = f => shots && page.screenshot({ path: path.join(shots, f + '.png') });
  const base = `http://localhost:${server.address().port}/`, icon = path.join(root, 'icons/512.png');
  const open = h => page.goto(base + h);

  // Personagem: só nome e obra; a imagem manda na aparência.
  await open('#/novo/character');
  await page.fill('[name=name]', 'Thor'); await page.fill('[name=universe]', 'Marvel');
  minor = true; await page.setInputFiles('#pics', icon);
  await page.waitForSelector('#toast.on:has-text("menor")');
  assert.equal(await page.locator('#shots figure').count(), 0, 'imagem de menor é recusada');
  minor = false; await page.setInputFiles('#pics', [icon, icon]);
  await page.waitForFunction(() => document.querySelectorAll('#shots figure').length === 2);
  await page.click('#research');
  await page.waitForSelector('#step:has-text("Pronto")');
  assert.match(await page.inputValue('[name=personality]'), /Orgulhoso[\s\S]*Asgard/);
  assert.equal(await page.inputValue('[name=appearance]'), 'Barba ruiva e cicatriz no olho.');
  assert.equal(await page.inputValue('[name=age]'), '35');
  assert.ok(sent.some(b => /Orgulhoso e leal/.test(JSON.stringify(b.messages))), 'a fonte da wiki chega à IA');
  await shot('rpg-editor');
  await page.click('form .primary'); await page.waitForURL(/comecar/);

  // Ficha: 10 pontos, no máximo 4 por atributo.
  await open('#/novo/player');
  await page.fill('[name=name]', 'Nova'); await page.fill('[name=age]', '25'); await page.fill('[name=power]', 'Mutante com super força');
  for (const a of ['Força', 'Vigor', 'Presença']) for (let i = 0; i < 6; i++) await page.click(`[data-a="${a}"][data-d="1"]`);
  assert.deepEqual(await page.locator('.attr output').allTextContents(), ['4', '0', '0', '2', '4']);
  await page.locator('#attrs').scrollIntoViewIfNeeded(); await shot('rpg-ficha');
  await page.click('form .primary'); await page.waitForSelector('.tile:has-text("Nova")');

  // Universo com o Thor no elenco.
  await open('#/novo/universe');
  await page.fill('[name=name]', 'Marvel'); await page.click('#research'); await page.waitForSelector('#step:has-text("Pronto")');
  await page.check('[name=cast]'); await page.click('form .primary');
  await page.click('text=Começar'); await page.waitForSelector('.present img');
  await page.fill('#composer textarea', 'Tento erguer o portão.'); await page.click('.send');
  await page.waitForSelector('#roll');
  assert.ok(await page.isDisabled('#composer textarea'), 'o teste trava a escrita');
  assert.equal(await page.locator('#log article img.scene').count(), 1);
  const sys = sent.at(-1).messages[0].content;
  for (const s of [/Barba ruiva e cicatriz/, /Força 5/, /Fury/, /1\. Thor: sério, na chuva/]) assert.match(sys, s);
  await shot('rpg-dado');
  await page.click('#roll'); await page.waitForSelector('[data-choice]');
  assert.match(await page.textContent('#log'), /Teste de Força \(erguer o portão\): \d+ \+ 5 = \d+/);
  await shot('rpg-escolha');
  await page.click('[data-choice="0"]'); await page.waitForSelector('text=Loki aparece');
  await page.waitForSelector('[data-do=again]');

  // Dez minutos sem resposta: uma única mensagem nova.
  const before = await page.locator('#log article').count();
  await page.clock.runFor('09:00'); assert.equal(await page.locator('#log article').count(), before);
  await page.clock.runFor('02:00'); await page.waitForSelector('text=Fim.');
  assert.match(sent.at(-1).messages.at(-1).content, /parou de responder/);
  assert.match(sent.at(-1).messages[0].content, /Acelere/, 'o crítico roda antes');
  await page.clock.runFor('30:00'); assert.equal(await page.locator('#log article').count(), before + 1);
  assert.deepEqual(errors, []);
  console.log('e2e-rpg ok');
  await browser.close(); server.close();
})().catch(e => { console.error(e.message.slice(0, 1500), e.stack.split('\n').filter(l => /tests/.test(l))[0]); process.exit(1); });
