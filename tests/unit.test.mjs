import test from 'node:test';
import assert from 'node:assert/strict';
import { readStream, autoModels } from '../js/api.js';
import { format } from '../js/format.js';
import { buildMessages, toSummarize, KEEP_RECENT, mentioned } from '../js/prompt.js';
import { parseDirectives, parseSections, resolve, guessBonus, d20 } from '../js/game.js';
import { digest, wikiSlugs } from '../js/research.js';

const stream = chunks => new ReadableStream({ start(c) { chunks.forEach(x => c.enqueue(x)); c.close(); } });
const collect = async s => { let out = ''; for await (const p of readStream(s)) out += p; return out; };
const msg = (role, t, extra) => ({ id: t, role, variants: [t], v: 0, ...extra });
const char = { name: 'Lia', age: 30, personality: 'Seca com {{user}}.' };
const set = { userName: 'Alex', length: 'media' };

test('stream cortado no meio de linhas e de acentos', async () => {
  const bytes = new TextEncoder().encode(': PROCESSING\n\ndata: {"choices":[{"delta":{"content":"Olá"}}]}\n\ndata: {"choices":[{"delta":{"content":", você"}}]}\n\ndata: [DONE]\n\n');
  assert.equal(await collect(stream([...bytes].map(b => Uint8Array.of(b)))), 'Olá, você');
});
test('erro no meio do stream é informado', async () => {
  await assert.rejects(collect(stream([new TextEncoder().encode('data: {"error":{"code":402,"message":"x"}}\n\n')])), /créditos/);
});
test('posição na fila é informada', async () => {
  const seen = [];
  for await (const _ of readStream(stream([new TextEncoder().encode(': horde queue_position=2 wait_time=154\n\ndata: [DONE]\n\n')]), (...a) => seen.push(a)));
  assert.deepEqual(seen, [[2, 154]]);
});
test('automático usa até 5 bons modelos e nunca os pequenos', () => {
  const m = (id, x) => ({ id, rank: 0, context: 65536, max: 2048, thinking: false, ...x });
  const small = m('mini', { rank: 4, context: 8192 });
  assert.deepEqual(autoModels([m('a'), m('curto', { context: 4096 }), m('pensa', { thinking: true }), small]), ['a']);
  assert.equal(autoModels([1, 2, 3, 4, 5, 6].map(i => m(String(i)))).length, 5);
  assert.deepEqual(autoModels([small]), ['mini']);
  assert.deepEqual(autoModels([m('testado', { rank: 2 }), m('reserva', { rank: 3 })]), ['testado']);
});
test('texto do modelo não vira HTML', () => {
  assert.equal(format('<img src=x> *ri* "oi"'), '&lt;img src=x&gt; <em>ri</em> <q>oi</q>');
});
test('contexto troca trechos resumidos pelo resumo', () => {
  const m = buildMessages({ char, cast: [], player: null }, { pinned: 'Tem medo do mar', summary: 'Fugiram.', messages: [msg('user', 'velha', { summarized: true }), msg('user', 'nova')] }, set);
  assert.deepEqual(m.slice(1), [{ role: 'user', content: 'nova' }]);
  for (const s of ['Seca com Alex.', 'medo do mar', 'Fugiram.', '18+']) assert.ok(m[0].content.includes(s));
});
test('resumo só ao passar do limite, mantendo as recentes', () => {
  const messages = Array.from({ length: 20 }, (_, i) => msg('user', String(i).padEnd(100)));
  assert.equal(toSummarize({ messages }, 5000).length, 0);
  assert.equal(toSummarize({ messages }, 1000).length, 20 - KEEP_RECENT);
});

test('marcações viram jogo e somem do texto', () => {
  const d = parseDirectives('Ela saca a faca. [imagem: 2]\n[Teste: Forca 16 | o que está em jogo: segurar o pulso dela]');
  assert.deepEqual(d, { images: [2], choices: [], check: { attr: 'Força', dc: 16, why: 'segurar o pulso dela' }, clean: 'Ela saca a faca.' });
  assert.deepEqual(parseDirectives('E agora? [escolha: Fugir | Lutar | Mentir]').choices, ['Fugir', 'Lutar', 'Mentir']);
  assert.equal(parseDirectives('Texto chegando [esco').clean, 'Texto chegando');
  assert.deepEqual(parseDirectives('[escolha: única]').choices, []);
});
test('dado soma atributo e bônus do poder', () => {
  const player = { attrs: { Força: 4 } }, check = { attr: 'Força', dc: 16, why: '' };
  assert.equal(resolve(check, player, { attr: 'Força' }, 11).result, 'Sucesso');
  assert.equal(resolve(check, player, null, 11).result, 'Falha por pouco');
  assert.equal(resolve(check, player, null, 1).result, 'Falha crítica');
  assert.equal(guessBonus('mutante com super força'), 'Força');
  for (let i = 0; i < 500; i++) { const r = d20(); assert.ok(r >= 1 && r <= 20); }
});
test('seções da IA são lidas com markdown', () => {
  assert.deepEqual(parseSections('**APARÊNCIA:** alto\nforte\n## IDADE: 30\nIMAGEM 1: sério', ['IDADE', 'APARÊNCIA', 'IMAGEM 1']), { APARÊNCIA: 'alto\nforte', IDADE: '30', 'IMAGEM 1': 'sério' });
});
test('wiki vira texto limpo com falas', () => {
  const t = digest('{{Character|name=X\n|hair = Black\n}}Um [[deus|deus do trovão]].<ref>x</ref>\n==Personality==\n{{Quote|I am worthy of this hammer.|X}}Orgulhoso.\n===Humor===\nSeco.\n==Trivia==\nLixo');
  assert.match(t, /hair: Black/); assert.match(t, /deus do trovão/); assert.match(t, /Orgulhoso[\s\S]*Humor: \nSeco|Orgulhoso[\s\S]*Seco/); assert.match(t, /worthy/);
  assert.doesNotMatch(t, /Lixo|\{\{|<ref/);
  assert.deepEqual(wikiSlugs('The Vampire Diaries')[0], 'vampirediaries');
  assert.ok(wikiSlugs('Bridgerton').includes('bridgerton'));
});
test('universo traz dossiê completo só de quem está na cena', () => {
  const cast = ['Thor', 'Loki'].map(name => ({ name, age: 35, appearance: 'a'.repeat(900), personality: 'p'.repeat(2000), images: [{ look: 'sério' }] }));
  const w = { char: { kind: 'universe', name: 'Marvel', personality: 'Heróis.' }, cast, player: { name: 'Nova', age: 25, attrs: { Força: 3 } } };
  const s = buildMessages(w, { messages: [msg('user', 'Olho para o Loki.')], bonus: { attr: 'Força' } }, set)[0].content;
  assert.ok(s.split('### Loki')[1].length > s.split('### Thor')[1].split('###')[0].length);
  assert.match(s, /Força 4/); assert.match(s, /2\. Loki: sério/); assert.match(s, /terceira pessoa/);
  assert.ok(mentioned('Loki Laufeyson', 'e loki riu') && !mentioned('Ana', 'banana'));
});
