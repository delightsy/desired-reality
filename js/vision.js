// Lê as imagens e transforma em características físicas que a história usa.
import { ask } from './api.js';
import { inClaude } from './claude.js';
import { parseSections } from './game.js';

// No artefato cada imagem ocupa um documento de até 256 KB.
export function resize(file, max = inClaude ? 768 : 896) {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onerror = () => fail(r.error);
    r.onload = () => {
      const img = new Image();
      img.onerror = () => fail(new Error('Não consegui abrir essa imagem.'));
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        let out, q = .82;
        do out = cv.toDataURL('image/jpeg', q); while (inClaude && out.length > 200000 && (q -= .12) > .2);
        ok(out);
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

const PROMPT = n => `Analise ${n > 1 ? `estas ${n} imagens, que são da mesma pessoa ou lugar` : 'esta imagem'} como um retratista forense. Descreva só o que se vê. Não diga nem sugira quem é a pessoa. Responda em português do Brasil, com estes títulos em maiúsculas seguidos de dois-pontos:
MENOR: "sim" se alguém parece ter menos de 18 anos, senão "não".
APARÊNCIA: idade aparente, tom de pele, formato do rosto, testa, sobrancelhas, olhos (cor, formato, olhar), nariz, boca, maxilar, barba, cabelo (cor, corte, textura), corpo e porte, mãos, pintas, cicatrizes, tatuagens, acessórios, estilo de roupa e a impressão que causa. Junte todas as imagens em um retrato único e preciso. Se for um lugar, descreva o ambiente.
${Array.from({ length: n }, (_, i) => `IMAGEM ${i + 1}: uma linha com expressão, roupa, lugar e clima desta imagem.`).join('\n')}`;

export async function readImages(images, set, { signal, onQueue } = {}) {
  const out = await ask({
    set, signal, onQueue, maxTokens: 1200, temperature: .2,
    messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT(images.length) }, ...images.map(i => ({ type: 'image_url', image_url: { url: i.data } }))] }],
  });
  const s = parseSections(out, ['MENOR', 'APARÊNCIA', ...images.map((_, i) => `IMAGEM ${i + 1}`)]);
  if (!s.APARÊNCIA || !s.MENOR) throw new Error('A IA não conseguiu ler a imagem. Tente de novo.');
  if (/^\W*sim/i.test(s.MENOR)) throw new Error('A pessoa da imagem parece menor de idade. Use outra imagem.');
  return { appearance: s.APARÊNCIA, looks: images.map((_, i) => s[`IMAGEM ${i + 1}`] || '') };
}
