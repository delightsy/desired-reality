# Desired Reality

App pessoal de ficção interativa para adultos (18+), feito para o celular. HTML, CSS e JavaScript puros, sem build e sem servidor.

- Personagens com foto, personalidade, cenário e primeira mensagem
- Resposta em tempo real, outras versões, continuar, editar e apagar
- Memória com fatos fixados e resumo automático
- Qualquer modelo de texto do OpenRouter
- Backup em arquivo

## Privacidade

Personagens, conversas e a chave da API ficam só no navegador do aparelho, nunca neste repositório. O texto da conversa é enviado ao OpenRouter e ao provedor do modelo para gerar as respostas. **Nunca coloque a chave nem um backup neste repositório.**

## Usar no celular

1. No GitHub: **Settings → Pages → Deploy from a branch → main → / (root) → Save**.
2. Abra o endereço que o GitHub mostrar e use **Adicionar à tela inicial**.
3. Em **Ajustes**, cole a chave do OpenRouter e escolha um modelo.

## Desenvolvimento

```bash
python3 -m http.server 8000
node --test tests/unit.test.mjs
node tests/e2e.cjs   # precisa do Playwright; a API é simulada
```
