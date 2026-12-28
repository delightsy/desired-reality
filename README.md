# Desired Reality

App pessoal de ficção interativa para adultos (18+), feito para o celular. HTML, CSS e JavaScript puros, sem build e sem servidor.

- Personagens de obras existentes: a IA lê as wikis (Fandom e Wikipédia) e monta personalidade, voz e abertura
- Imagens lidas pela IA: a aparência extraída entra em toda resposta e as fotos aparecem durante a cena
- Universos com elenco, em que a IA é o mestre e interpreta vários personagens
- Ficha com atributos, testes de d20 rolados pelo app e cenas de múltipla escolha
- Um crítico que revisa a cena, guarda consequências e aprende o gosto de quem lê
- Depois de 10 minutos sem resposta, a história muda de rumo uma vez (com o app aberto, ou ao voltar)
- Resposta em tempo real, outras versões, continuar, editar e apagar
- Memória com fatos fixados e resumo automático
- Gratuito com o [AI Horde](https://aihorde.net), sem conta; OpenRouter (pago) opcional
- Backup em arquivo

## Privacidade

Personagens, conversas e a chave da API ficam só no navegador do aparelho, nunca neste repositório. O texto da conversa é enviado ao serviço escolhido para gerar as respostas. No AI Horde, ele é processado em computadores de voluntários, que tecnicamente podem vê-lo: não escreva dados pessoais reais. **Nunca coloque a chave nem um backup neste repositório.**

## Usar no celular

1. No GitHub: **Settings → Pages → Deploy from a branch → main → / (root) → Save**.
2. Abra o endereço que o GitHub mostrar e use **Adicionar à tela inicial**.
3. Crie um personagem e converse. Não precisa de chave; em **Ajustes** dá para trocar o serviço e o modelo.

## Desenvolvimento

```bash
python3 -m http.server 8000
node --test tests/unit.test.mjs
node tests/e2e.cjs & node tests/e2e-rpg.cjs & node tests/e2e-artifact.cjs   # precisa do Playwright; a API é simulada
```

## Versão artefato

O mesmo código roda como artefato no Claude: `artifact/index.html` entra no lugar de `index.html`, com `css/` e `js/`. Lá quem responde é o Claude (`js/claude.js`), a pesquisa usa a web e os dados ficam na conta. Capacidades: `sample` (images, webSearch), `db`, `user`, `downloads`, `ui`.
