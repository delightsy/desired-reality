# Desired Reality

App pessoal de ficção interativa para adultos (18+), feito para o celular. HTML, CSS e JavaScript puros, sem build e sem servidor.

- Personagens com foto, personalidade, cenário e primeira mensagem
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
node tests/e2e.cjs   # precisa do Playwright; a API é simulada
```
