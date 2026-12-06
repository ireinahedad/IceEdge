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

Ajouts du 2026-12-06 (onglets Prédiction et Stats) :

| Quoi | Où | Vérifier avant de supprimer |
|---|---|---|
| Rondelles « Par match / équipe / joueur » | `components/rink-theme.css` : `.rink-puck`, `.rink-puck-label`, `.rink-puck.is-active` | `grep -rn "rink-puck" src --include=*.tsx` → rien |
| Panneaux de bande (Calendrier, Prédictions) | `components/rink-theme.css` : tout le bloc `.rink-signboard*` (dont `-icon`, `-text`, `-kicker`, `-label`, `-cta`, `--dark`) | `grep -rn "rink-signboard" src --include=*.tsx` → rien. ⚠️ `league-theme.css` cite la classe dans un COMMENTAIRE seulement |
| Libellé du jour de l'ancienne page Stats | `hooks/useNHLData.ts` : `gamesLabelText` et le champ `gamesLabel` ; `i18n` : `stats.day.today`, `stats.day.tomorrow`, `stats.day.todayTomorrow`, `stats.day.none` | `grep -rn "gamesLabel" src --include=*.tsx` → rien (seul `useNHLData.ts` le produit) |
| Couleurs de club du carrousel | `TeamCarousel.tsx` est le dernier lecteur de `teamColors` HORS `data/` et des pages qui l'utilisent encore (PlayersTab ne l'utilise plus) | re-vérifier `grep -rn "teamColors(" src` après la suppression de `TeamCarousel.tsx` : `StatsPage` ne l'utilise plus, `slipShareCanvas.ts` et `teamContrast.ts` OUI → GARDER la fonction |

Ajouts du 2026-12-06 (pages de détail de prédiction) :

| Quoi | Où | Vérifier avant de supprimer |
|---|---|---|
| O/U factice de l'accueil | `pages/landing/landingTypes.ts` : champ `overUnder` et sa valeur `overUnder: 5.5` | `grep -rn "\.overUnder" src/app/pages` → aucun lecteur. ⚠️ GARDER `overUnder` de `hooks/useNHLData.ts` (vient de l'API) |
| Paramètre `accent` de `MatchNews` et `MatchPickem` | `pages/prediction/MatchNews.tsx`, `MatchPickem.tsx` (props optionnelles, plus lues) | retirer la prop ET l'argument aux appelants (`grep -rn "<MatchNews\|<MatchPickem" src`) |
| Ancienne préférence de repli des nouvelles | clé `localStorage` `pred.news` (remplacée par `pred.news2`, nouveau défaut « déplié ») | rien à supprimer dans le code ; la clé reste orpheline chez les utilisateurs |

## 2. À supprimer quand toutes les pages auront migré

| Quoi | Pourquoi | Condition |
|---|---|---|
| `components/AppButton.tsx` | adaptateur vers `ui/Button` | 0 résultat pour `grep -rn "<AppButton" src` (7 fichiers au 2026-12-06 : Login, Pro, AppleProSection, ErrorState, AuthGateContext, betParts, chat) |
| Thème clair par page : `.profile-light`, `.bet-light`, `.home-light`, `.league-light` et `readMode()` dans les pages | remplacé par `data-theme` + tokens (`ui/tokens.css`) | les pages n'utilisent plus que des tokens ; couleurs claires décidées |
| `useSport().theme.accent` et `style={{ color: accent }}` | le bleu d'action est le token `action` (`text-action`, `var(--ui-action)`) | 0 fichier avec `theme.accent` (17 → 15 au 2026-12-06) |
| Palette propre aux graphiques `pages/charts/chartsTheme.ts` (`BG_PAGE`, `BG_HEADER`, `BG_CARD`, `BG_CELL`, `selectCls`) | doublon des tokens `page` / `surface` / `line` | toutes les pages de graphiques migrées (`grep -rn "BG_CARD\|BG_CELL" src`) |
| `SearchInput` (`pages/charts/ChartControls.tsx`) | enveloppe de `ui/SearchField`, gardée pour ses appelants | remplacer chaque `<SearchInput` par `<SearchField` puis supprimer |
| Tokens shadcn de `styles/theme.css` (`--primary`, `--card`, `--sidebar*`, `--chart-*`…) | jamais utilisés par l'app (0 classe `bg-primary`, `text-muted-foreground`… au 2026-12-06) | re-vérifier, puis retirer `:root`, `.dark` et leur `@theme inline` (GARDER le bloc `.tap-44` et les règles 16 px hors couche) |
| `onClick={() => navigate(...)}` pour aller sur une page | remplacé par `<Button to>`, `<Card to>`, `<Link>` | ne garder `navigate()` que pour les redirections après une action (connexion, paiement…) |
| Prop `accent` des tuiles de prédiction (`BetOption`, `MarketGroup`, `PlayerPropGrid`, `TopBetsSection`, `PredictionSheet`) | encore passée partout dans `pages/prediction/*`, presque plus lue | quand l'intérieur de la fiche (`PredictionSheet`, cartes ML / Règles / LLM : ~30 hex restants) aura migré |

## 3. Compteurs de migration (mesurés sur `client/src/app`, .tsx seulement)

| Indicateur | Après l'accueil | Après Prédiction + Stats (2026-12-06) | Après détail prédiction (2026-12-06) | Objectif |
|---|---|---|---|---|
| Couleurs hex en dur `#xxxxxx` | 1 260 | 1 209 | 1 084 | seulement les données (couleurs d'équipe, paliers de risque) |
| Tailles de texte arbitraires `text-[Npx]` | 641 | 621 | 566 | 0 |
| `<button` bruts | 305 | 294 | 275 | seulement dans `ui/` et les composants très spécifiques |
| `navigate(` | 123 | 115 | 112 | redirections seulement |

Commandes (depuis `client/src/app`) :
```
grep -rhoE '#[0-9a-fA-F]{6}\b' --include=*.tsx . | wc -l
grep -rhoE 'text-\[[0-9]+px\]' --include=*.tsx . | wc -l
grep -rho '<button' --include=*.tsx . | wc -l
grep -rho 'navigate(' --include=*.tsx . | wc -l
```

## 4. Pages : état de la migration

- [x] Accueil — `HockeyLanding.tsx`, `pages/landing/*` (2026-12-06)
- [x] Onglet Prédiction (accueil de l'onglet) — `StatsPage.tsx`, `components/PlayersTab.tsx` (2026-12-06)
- [x] Onglet Stats (accueil de l'onglet) — `ChartPage.tsx` (en-tête du hub), `pages/charts/ChartsHome.tsx` (2026-12-06)
- [x] Barre du bas — `components/BottomNav.tsx` (5 onglets, 2026-12-06) · avatar `components/AccountButton.tsx` sur les 5 écrans racines
- [x] Pages de prédiction (match, équipe, joueur) — `PredictionPage.tsx`, `pages/prediction/*` (2026-12-06) · reste l'INTÉRIEUR de la fiche d'un pari (cartes ML / Règles / LLM de `PredictionSheet.tsx`, ~30 hex) et `components/MLPredictionCard.tsx`
- [ ] Pages de graphiques (détail, espace d'équipe, comparaisons) — en-tête de détail de `ChartPage.tsx`, `pages/charts/*` (~3 000 lignes) ; les listes `AllTeamsCharts` / `AllGamesCharts` / `AllPlayersCharts` ont encore leur carte-titre (« Toutes les équipes »), redondante avec le sélecteur du hub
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

- ✅ Entrées vers les prédictions clarifiées (2026-12-06) : Prédiction a son onglet ; `/nhl-predictions` reste pour les pages SEO et allume l'onglet Prédiction.
- Barre du bas : Accueil · Prédiction · Stats · Coupon · Communauté. Le Profil s'ouvre par l'avatar (`AccountButton`) sur les 5 écrans racines ; les écrans de DÉTAIL gardent un bouton retour (`PageHeader back`), pas d'avatar. Toute nouvelle page racine pose `<AccountButton />` dans ses actions d'en-tête.
- Les en-têtes de page passent par `ui/PageHeader` (titre Oswald `font-title`, retour, actions). En-têtes encore à migrer : Coupon, Communauté, Profil, et toutes les pages de détail.
- Une page de DÉTAIL pose son sujet en titre (`PageHeader title="MTL @ TOR"`, le genre de page en sous-titre) et son retour mène à la page d'avant, ou à l'onglet si la page a été ouverte directement (`window.history.state.idx === 0`, voir `PredictionPage.tsx`).
- ⚠️ `Card` (verre givré) porte un `backdrop-filter`, qui devient le bloc conteneur des éléments `position: fixed` : une feuille, un dialogue ou une infobulle `fixed` rendu DANS une carte s'affiche dans la carte. Le rendre par `createPortal(…, document.body)` (fait pour la fiche d'un pari, 2026-12-06). À vérifier à chaque migration de page.
- `SectionHeader` repliable : corrigé le 2026-12-06 (`max-w-full` sur le bouton) — un titre long passait sous les `actions`. Les titres de section sont en MAJUSCULES : viser ≤ 15 caractères avec des `actions`, sinon raccourcir le libellé.
- Ordinateur (md+) : une page de détail met le contexte à gauche et l'action à droite (`PredictionLayout`, 2 : 3), décision du user du 2026-12-06.
- Toute nouvelle page reprend le gabarit `max-w-[430px] md:max-w-5xl mx-auto w-full` et la marge basse `pb-[calc(6rem+env(safe-area-inset-bottom,0px))]` (barre du bas).
