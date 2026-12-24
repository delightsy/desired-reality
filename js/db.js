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
export const all = s => run([s], 'readonly', t => t.objectStore(s).getAll());
export const get = (s, id) => run([s], 'readonly', t => t.objectStore(s).get(id));
export const put = (s, v) => run([s], 'readwrite', t => t.objectStore(s).put(v));
export const del = (s, id) => run([s], 'readwrite', t => t.objectStore(s).delete(id));
export const putMany = data => run(STORES, 'readwrite', t => {
  for (const s of STORES) for (const v of data[s]) t.objectStore(s).put(v);
});

const KEY = 'desired-reality.settings';
const DEFAULTS = { provider: 'horde', hordeKey: '', hordeModel: 'auto', apiKey: '', model: '', thinking: '', userName: '', persona: '', temperature: 0.9, length: 'media', budget: 32000, private: true, nudge: true,
  taste: 'Gosta de texto bem descritivo, com aparência e gestos presentes, tensão, escolhas com consequências reais e personagens fiéis à própria voz. Não gosta de cena parada, enrolação nem personagem genérico.' };
export function settings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    // Quem já tinha configurado o OpenRouter continua nele.
    return { ...DEFAULTS, ...(saved.apiKey && saved.model && { provider: 'openrouter' }), ...saved };
  } catch { return { ...DEFAULTS }; }
}
export const saveSettings = s => localStorage.setItem(KEY, JSON.stringify(s));
