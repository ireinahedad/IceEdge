# predictions-cron (Cloudflare Worker)

Lance à l'heure les workflows GitHub du contenu quotidien. GitHub Actions retarde ses crons
(~6 h début novembre 2026, 12 à 19 h du 7 au 14 décembre) ; ceux de Cloudflare partent à l'heure.

| UTC | Bali | Workflow | Effet |
|---|---|---|---|
| 06:03 | 14:03 | `content-parlays.yml` | Short du jour, programmé pour midi heure de l'Est |
| 11:03 | 19:03 | `seo-gameday.yml` | Résultats de la veille, pages des matchs du jour |
| 15:03 (16:03 en rattrapage) | 23:03 | `predictions-morning.yml` | Probabilités figées, puis `/nhl-predictions-today` |
| :40, de 14 h à 3 h | | `instagram-reel.yml` | Reel publié 2 h avant le 1er match |

- Un seul appel par passage : `POST /repos/ireinahedad/IceEdge/actions/workflows/<workflow>/dispatches`.
- Passages répétés sans risque : chaque workflow ne refait pas ce qui existe déjà.
- Les crons GitHub restent en place, en secours.
- Aucune URL publique (`workers_dev = false`).

## Mise en place (une fois)

1. **Jeton GitHub** : github.com → Settings → Developer settings → Fine-grained tokens → Generate.
   - Repository access : *Only select repositories* → `IceEdge` seulement.
   - Permissions → Repository → **Actions : Read and write** (rien d'autre).
   - Expiration : la plus longue proposée ; noter la date de renouvellement dans `STATUS.md`.
2. Dans ce dossier (PowerShell) :
   ```powershell
   cd C:\Users\irein\dev\ICEEDGE\workers\predictions-cron
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GITHUB_TOKEN    # coller le jeton
   ```
3. **Essai** sans attendre 15:03 :
   ```powershell
   npx wrangler dev --test-scheduled
   # dans un second terminal :
   curl.exe "http://localhost:8787/__scheduled?cron=3+6,11,15,16+*+*+*"
   ```
   `wrangler dev` lit le secret dans un fichier `.dev.vars` (`GITHUB_TOKEN=...`), à ne jamais commiter.
   Ensuite : GitHub → Actions → « Bilan — probabilités du matin » doit montrer un passage
   `workflow_dispatch`. S'il trouve le fichier du jour déjà là, il s'arrête sans rien faire : c'est normal.

## Suivi

Cloudflare → Workers → `arakice-predictions-cron` → Logs / Cron events. Un appel refusé par GitHub
(jeton expiré, mauvaise permission) apparaît en échec avec le code HTTP.

## Tests

`node --test` (Node 20+, sans dépendance).
