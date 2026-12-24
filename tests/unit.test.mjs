import test from 'node:test';
import assert from 'node:assert/strict';
import { readStream, autoModels } from '../js/api.js';
import { format } from '../js/format.js';
import { buildMessages, toSummarize, KEEP_RECENT } from '../js/prompt.js';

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
});
test('texto do modelo não vira HTML', () => {
  assert.equal(format('<img src=x> *ri* "oi"'), '&lt;img src=x&gt; <em>ri</em> <q>oi</q>');
});
test('contexto troca trechos resumidos pelo resumo', () => {
  const m = buildMessages(char, { pinned: 'Tem medo do mar', summary: 'Fugiram.', messages: [msg('user', 'velha', { summarized: true }), msg('user', 'nova')] }, set);
  assert.deepEqual(m.slice(1), [{ role: 'user', content: 'nova' }]);
  for (const s of ['Seca com Alex.', 'medo do mar', 'Fugiram.', '18+']) assert.ok(m[0].content.includes(s));
});
test('resumo só ao passar do limite, mantendo as recentes', () => {
  const messages = Array.from({ length: 20 }, (_, i) => msg('user', String(i).padEnd(100)));
  assert.equal(toSummarize({ messages }, 5000).length, 0);
  assert.equal(toSummarize({ messages }, 1000).length, 20 - KEEP_RECENT);
});
