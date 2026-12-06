# ui/LEGACY.md — migration vers ui/ et code à supprimer

Tenu à jour à CHAQUE page migrée (étape « Nettoyage » du skill de refonte).
Une ligne ne quitte cette liste que quand le code est réellement supprimé
ET que `grep` le confirme (commande donnée à chaque fois).

## 1. Supprimable dès maintenant (mort depuis l'accueil minimaliste, 2026-12-06)

Plus aucun import ni classe utilisée. Vérifié par `grep` le 2026-12-06.

| Quoi | Où | Vérifier avant de supprimer |
|---|---|---|
| Carrousel des 32 équipes | `pages/landing/TeamCarousel.tsx` (fichier entier) | `grep -rn "TeamCarousel" src --include=*.tsx` → aucun import |
| Classes du carrousel | `components/rink-theme.css` : `.jersey-carousel`, `.jersey-viewport`, `.jersey-track`, `.jersey-tile`, `.jersey-img`, `.jersey-img--logo`, `.jersey-abbr`, `.jersey-fallback`, `.jersey-overlay`, `.jersey-choice` et les variables `--jersey-*` | ⚠️ GARDER `.jersey-arrow*` (flèches de `LiveGamesRow` et `ParlayRow`) |
| Lignes et cercle de patinoire | `components/rink-theme.css` : `.rink-line`, `.rink-line--blue`, `.rink-line--red`, `.rink-faceoff`, `.rink-faceoff-dot` | ⚠️ GARDER `.rink-puck` (StatsPage), `.rink-boards*`, `.rink-ice`, `.rink-signboard` (StatsPage) |
| Panneau Prédictions sombre | `components/rink-theme.css` : `.rink-signboard--dark` | `.rink-signboard` reste |
| Traductions du carrousel | `i18n/index.tsx` : `home.allTeams`, `home.teamsPrev`, `home.teamsNext` | à retirer EN MÊME TEMPS que `TeamCarousel.tsx` |
| Fond « encre noire » jamais utilisé | `components/home-theme.css` : `.home-ink-black` | aucune page ne pose la classe |

## 2. À supprimer quand toutes les pages auront migré

| Quoi | Pourquoi | Condition |
|---|---|---|
| `components/AppButton.tsx` | adaptateur vers `ui/Button` | 0 résultat pour `grep -rn "<AppButton" src` (7 fichiers au 2026-12-06 : Login, Pro, AppleProSection, ErrorState, AuthGateContext, betParts, chat) |
| Thème clair par page : `.profile-light`, `.bet-light`, `.home-light`, `.league-light` et `readMode()` dans les pages | remplacé par `data-theme` + tokens (`ui/tokens.css`) | les pages n'utilisent plus que des tokens ; couleurs claires décidées |
| `useSport().theme.accent` et `style={{ color: accent }}` | le bleu d'action est le token `action` (`text-action`, `var(--ui-action)`) | 0 fichier avec `theme.accent` (17 au 2026-12-06) |
| Tokens shadcn de `styles/theme.css` (`--primary`, `--card`, `--sidebar*`, `--chart-*`…) | jamais utilisés par l'app (0 classe `bg-primary`, `text-muted-foreground`… au 2026-12-06) | re-vérifier, puis retirer `:root`, `.dark` et leur `@theme inline` (GARDER le bloc `.tap-44` et les règles 16 px hors couche) |
| `onClick={() => navigate(...)}` pour aller sur une page | remplacé par `<Button to>`, `<Card to>`, `<Link>` | ne garder `navigate()` que pour les redirections après une action (connexion, paiement…) |

## 3. Compteurs de migration (mesurés sur `client/src/app`, .tsx seulement)

| Indicateur | 2026-12-06 (après l'accueil) | Objectif |
|---|---|---|
| Couleurs hex en dur `#xxxxxx` | 1 260 | seulement les données (couleurs d'équipe, paliers de risque) |
| Tailles de texte arbitraires `text-[Npx]` | 641 | 0 |
| `<button` bruts | 305 | seulement dans `ui/` et les composants très spécifiques |
| `navigate(` | 123 | redirections seulement |

Commandes (depuis `client/src/app`) :
```
grep -rhoE '#[0-9a-fA-F]{6}\b' --include=*.tsx . | wc -l
grep -rhoE 'text-\[[0-9]+px\]' --include=*.tsx . | wc -l
grep -rho '<button' --include=*.tsx . | wc -l
grep -rho 'navigate(' --include=*.tsx . | wc -l
```

## 4. Pages : état de la migration

- [x] Accueil — `HockeyLanding.tsx`, `pages/landing/*` (2026-12-06)
- [ ] Stats (hub Prédiction / Statistiques) — `StatsPage.tsx`, `pages/prediction/*`, `ChartPage.tsx`, `pages/charts/*`
- [ ] Calendrier — `SchedulePage.tsx`
- [ ] Prédictions NHL (page SEO) — `NHLPredictionsPage.tsx`
- [ ] Paris joueur — `PlayerBetsPage.tsx`
- [ ] Coupon — `BetBuilderPage.tsx`, `pages/bet/*`
- [ ] Communauté — `pages/league/*`
- [ ] Profil et réglages — `pages/profile/*`
- [ ] Pro — `ProPage.tsx`, `ProSuccessPage.tsx`, `pages/pro/*`
- [ ] Connexion — `LoginPage.tsx`, `AuthCallback.tsx`
- [ ] Plus de combinés — `MoreParlaysPage.tsx` · Historique des meilleurs paris — `BestBetsProfitPage.tsx`
- [ ] Pages légales — `PrivacyPage.tsx`, `TermsPage.tsx`, `SupportPage.tsx`, `components/LegalPage.tsx`
- [ ] Intro et 404 — `IntroLanding.tsx`, `NotFoundPage.tsx`
- [ ] Feuilles et dialogues partagés — `components/*Sheet.tsx`, `ConfirmDialog.tsx`, `BottomNav.tsx`
- (hors périmètre : pages `/dev`, `DevMLDashboard`, `OcrLabPage`, `ModerationQueuePage`, `ManualEntryPage`)

## 5. Décisions à reporter sur les autres pages

- Trois entrées vers les prédictions (accueil → carte de match, onglet Stats → Prédiction, `/nhl-predictions`) : à clarifier en migrant la page Stats. `/nhl-predictions` doit rester (pages SEO).
- Toute nouvelle page reprend le gabarit `max-w-[430px] md:max-w-5xl mx-auto w-full` et la marge basse `pb-[calc(6rem+env(safe-area-inset-bottom,0px))]` (barre du bas).
