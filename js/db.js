import { inClaude, openStore, store } from './claude.js';

const STORES = ['characters', 'chats'];
let opening;
const open = () => opening ??= new Promise((ok, fail) => {
  const r = indexedDB.open('desired-reality', 1);
  r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction(stores, mode);
    const req = fn(tx);
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
let cloud = false;
// No artefato, abre os dados da conta. Devolve false se só houver o navegador.
export async function start() {
  if (!inClaude) return true;
  cloud = await openStore();
  const saved = cloud && await store.get('settings', 'me');
  if (saved) memory = { ...DEFAULTS, ...saved };
  return cloud;
}
export const all = s => cloud ? store.all(s) : run([s], 'readonly', t => t.objectStore(s).getAll());
export const get = (s, id) => cloud ? store.get(s, id) : run([s], 'readonly', t => t.objectStore(s).get(id));
export const put = (s, v) => cloud ? store.put(s, v) : run([s], 'readwrite', t => t.objectStore(s).put(v));
export const del = (s, id) => cloud ? store.del(s, id) : run([s], 'readwrite', t => t.objectStore(s).delete(id));
export const putMany = async data => {
  if (!cloud) return putLocal(data);
  for (const s of STORES) for (const v of data[s]) await store.put(s, v);
};
const putLocal = data => run(STORES, 'readwrite', t => {
  for (const s of STORES) for (const v of data[s]) t.objectStore(s).put(v);
});

const KEY = 'desired-reality.settings';
const DEFAULTS = { provider: 'horde', tier: 'default', hordeKey: '', hordeModel: 'auto', apiKey: '', model: '', thinking: '', userName: '', persona: '', temperature: 0.9, length: 'media', budget: 32000, private: true, nudge: true,
  taste: 'Gosta de texto bem descritivo, com aparência e gestos presentes, tensão, escolhas com consequências reais e personagens fiéis à própria voz. Não gosta de cena parada, enrolação nem personagem genérico.' };
let memory = null;
export function settings() {
  if (memory) return { ...memory };
  if (inClaude) return { ...DEFAULTS, ...read(), provider: 'claude' };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    // Quem já tinha configurado o OpenRouter continua nele.
    return { ...DEFAULTS, ...(saved.apiKey && saved.model && { provider: 'openrouter' }), ...saved };
  } catch { return { ...DEFAULTS }; }
}
function read() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
export function saveSettings(s) {
  if (inClaude) memory = { ...s, provider: 'claude' };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sem armazenamento local */ }
  if (cloud) return store.put('settings', { ...memory, id: 'me' });
}
