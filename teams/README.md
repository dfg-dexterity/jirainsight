# App do Microsoft Teams — Dexterity Hub

`dexterity-hub-teams.zip` é o pacote que se envia no Teams admin center. Não edite o zip à mão.

| Arquivo | O que é |
|---|---|
| `manifest.json` | Manifesto v1.24: três abas pessoais (Início, Hoje, Apontar) |
| `color.png` | Cópia de `public/icons/icon-192.png` |
| `outline.png` | Marca branca, 32×32, fundo transparente |

Mudou algo? Suba `version` no `manifest.json` e rode `node scripts/gera-teams.mjs` (`--icones` se a marca mudou).
`npm run check` confere se o zip bate com os arquivos. Passo a passo e limites: `docs/teams-app-2026-12-22.md`.
