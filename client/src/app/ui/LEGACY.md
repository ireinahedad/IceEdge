# ui/LEGACY.md — migration vers ui/ et code à supprimer

Tenu à jour à CHAQUE page migrée (étape « Nettoyage » du skill de refonte).
Une ligne ne quitte cette liste que quand le code est réellement supprimé
ET que `grep` le confirme (commande donnée à chaque fois).

## 1. Supprimable dès maintenant

Vide depuis le nettoyage du 2026-12-16 : tout ce qui était listé ici (carrousel
des équipes, `bet-theme.css`, `profile-settings.css`, `home-theme.css`, mobilier
d'aréna du chat, rondelles et panneaux de `rink-theme.css`, composants et clés
i18n sans lecteur) a été supprimé, après `grep` et comparaison du CSS bâti.

Pièges à garder en tête pour la prochaine passe :
- `.jersey-arrow*` (`rink-theme.css`) RESTE : flèches de `LiveGamesRow` et de
  `BestParlaySection`.
- Clés i18n lues par gabarit, invisibles à un `grep` du nom complet :
  `chat.tag.*`, `report.reason.*`, `profile.oddsFormat.*`, `ml.factor.*`,
  `ml.caveat.*`, `pred.an.tag.*`, `pred.an.sol.*`, `scan.state.*`, `conf.*`,
  `div.*`, `proMoment.*`, `parlays.kind.*`, `market.*`, `intro.f*`.
- La clé `localStorage` `pred.news` (remplacée par `pred.news2`) reste orpheline
  chez les utilisateurs : rien à supprimer dans le code.

## 2. À supprimer quand toutes les pages auront migré

| Quoi | Pourquoi | Condition |
|---|---|---|
| `components/AppButton.tsx` | adaptateur vers `ui/Button` | 0 résultat pour `grep -rn "<AppButton" src` (5 fichiers au 2026-12-08 : LoginPage, ProPage, AppleProSection, ErrorState, AuthGateContext — le chat n'en a plus) |
| `useSport().theme.accent` et `style={{ color: accent }}` | le bleu d'action est le token `action` (`text-action`, `var(--ui-action)`) | 0 fichier avec `theme.accent` (17 → 15 au 2026-12-06) |
| Palette propre aux graphiques `pages/charts/chartsTheme.ts` (`BG_CARD`, `BG_CELL`, `selectCls`) | depuis le 2026-12-06 ce ne sont plus que des ALIAS des tokens (fond commun, décision du user) ; `BG_HEADER` est supprimé | remplacer les ~110 `style={{ background: BG_… }}` par des classes (`bg-page`, et un token opaque pour les colonnes collantes), puis supprimer (`grep -rn "BG_CARD\|BG_CELL" src`) |
| `SearchInput` (`pages/charts/ChartControls.tsx`) | enveloppe de `ui/SearchField`, gardée pour ses appelants | remplacer chaque `<SearchInput` par `<SearchField` puis supprimer |
| `onClick={() => navigate(...)}` pour aller sur une page | remplacé par `<Button to>`, `<Card to>`, `<Link>` | ne garder `navigate()` que pour les redirections après une action (connexion, paiement…) |
| Prop `accent` des tuiles de prédiction (`BetOption`, `MarketGroup`, `PlayerPropGrid`, `TopBetsSection`, `PredictionSheet`) | encore passée partout dans `pages/prediction/*`, presque plus lue | quand l'intérieur de la fiche (`PredictionSheet`, cartes ML / Règles / LLM : ~30 hex restants) aura migré |

## 3. Compteurs de migration (mesurés sur `client/src/app`, .tsx seulement)

| Indicateur | Après l'accueil | Après Prédiction + Stats (2026-12-06) | Après détail prédiction (2026-12-06) | Après détail stats (2026-12-06) | Après Calendrier (2026-12-07) | Après Coupon (2026-12-07) | Après page joueur (2026-12-07) | Après Plus de combinés (2026-12-08) | Après Communauté lot A (2026-12-08) | Après Communauté lot B (2026-12-08) | Après Profil (2026-12-09) | Objectif |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Couleurs hex en dur `#xxxxxx` | 1 260 | 1 209 | 1 084 | 938 (hub Stats 2026-12-07 : 938) | 921 | 826 | 809 | 794 | 772 | 718 (les 8 restants du chat = couleurs de salon proposées, des DONNÉES) | 659 (Profil : 0) | seulement les données (couleurs d'équipe, paliers de risque) |
| Tailles de texte arbitraires `text-[Npx]` | 641 | 621 | 566 | 530 (hub : 530) | 518 | 469 | 450 | 445 | 420 | 349 (chat : 0) | 276 (Profil : 0) | 0 |
| `<button` bruts | 305 | 294 | 275 | 263 (hub : 256) | 251 | 237 | 234 | 231 | 224 | 197 | 177 | seulement dans `ui/` et les composants très spécifiques |
| `navigate(` | 123 | 115 | 112 | 93 (hub : 93) | 93 (les 2 de la page = retour avec repli) | 91 (Coupon : connexion requise, bouton d'un toast) | 93 (+2 : retour avec repli de la page joueur) | 95 (+2 : retour avec repli ; 2 autres sont des commentaires) | 93 (−2 : fenêtre de profil et recherche → liens) | 97 (+4 : ouvrir le salon créé / rejoint, revenir à la liste après « quitter », retour avec repli) | 91 (−6 : liens vers /pro, /support, /dev/*, le Coupon ; restent le retour avec repli, la connexion requise et les redirections après déconnexion / suppression) | redirections seulement |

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
- [x] Hub Stats `/stats/chart` — listes Équipes · Matchs · Joueurs (`ChartsHome`, `AllTeamsCharts`, `AllGamesCharts`, `AllPlayersCharts`) : tri par l'en-tête, un seul « Comparer », « Filtres », Réessayer, 2 colonnes (2026-12-07)
- [x] Pages de graphiques (match, espace d'un club, joueur, comparaisons, listes) — `ChartPage.tsx`, `pages/charts/*` (2026-12-06) · restent : les 18 couleurs de DONNÉES (séries, camemberts, côté B des comparaisons) et les `style={{ background: BG_… }}` (alias de tokens, section 2)
- [x] Calendrier — `SchedulePage.tsx` (2026-12-07) : `PageHeader` + retour avec repli sur Prédiction (onglet allumé), semaines en `ChipTabs` (« 7–13 déc. »), « Aujourd'hui », carte de l'accueil `UpcomingGameRow` (une seule carte de match), 2 colonnes ≥ 1024 px, `EmptyState` juste (« cette semaine »)
- [x] Top prédictions `/stats/top` — `TopPredictionsPage.tsx`, `pages/prediction/topPicks.ts` (nouvelle page, 2026-12-17) : construite avec `ui/` dès le départ, bouton dans la vue Matchs des onglets Prédiction et Stats
- [ ] Prédictions NHL (page SEO) — `NHLPredictionsPage.tsx`
- [x] Page d'un parieur `/player/:userId` — `PlayerBetsPage.tsx` (2026-12-07) : `PageHeader` sur la racine (titre = nom, « @pseudo · niveau »), retour avec repli sur `/league`, « Bloquer / Débloquer » dans l'en-tête, avatar + forme dans une `Card` (nom plus répété), coupon le plus récent déplié, `LegResultMark` partagé avec le Coupon, sélections en liens, % violets arrondis, `ErrorState` + Réessayer, `EmptyState` + lien Communauté, 2 colonnes · reste `ProLock` (partagé)
- [x] Coupon — `BetBuilderPage.tsx`, `pages/bet/*` (2026-12-07) : `PageHeader` « Coupon », rondelle en liens, 2 colonnes ≥ 768 px (bloc Verrouiller `sticky` dans la colonne), % du modèle violet, un seul arrondi (`formatChance`), `ui/Dialog` (succès, salle), `ui/Notice`, icônes nommées, sélections en liens, dates traduites, toasts · restent les 2 boutons de DONNÉES (couleurs du livre, salons) et les feuilles partagées qu'elle ouvre (`MarketSelectorSheet`, `ConfirmDialog`, lanceurs IA / scan)
- [x] Communauté — `pages/league/*` · lot A (2026-12-08) : `LeagueHeader` en `PageHeader`, onglets en liens (`?tab=chat`), pastille contre « Chat », classement sans fenêtre de profil (liens), podium puis liste dès le 4e, 2 colonnes · lot B (2026-12-08) : le chat — page à la hauteur de l'écran sur l'onglet Chat (`h-dvh`) : la liste des messages défile en elle-même, s'ouvre en bas, saisie au-dessus de la barre du bas ; salon dans l'URL (`?tab=chat&room=ID`, retour du téléphone = liste) ; menu « ⋯ » d'un message, options du salon, création, membres, signalement sur `ui/Dialog` ; une recherche par onglet (joueur sur Classement, salon / code sur Chat) ; un seul « Nouveau salon » ; salons = `Card tone="plain"` (plus de casiers / panneaux) ; une seule liste de salons (LeaguePage) → la pastille baisse à la lecture ; chat monté seulement sur son onglet ; `ErrorState` si les salons échouent ; tout traduit, tout nommé, rien sous 11 px ; coupon partagé violet ; pick'em en liens + `SegmentedControl` ; ≥ 1024 px liste à gauche, salon à droite · restent `UserSheet` et `ConfirmDialog` (feuilles partagées, page 11)
- [x] Profil et réglages — `pages/profile/*` (2026-12-09) : `PageHeader` (retour + titre seulement), onglets en liens (`?tab=settings`, `aria-current`), carte d'identité sur l'Aperçu seulement, `ErrorState` + Réessayer ; Paramètres en sections `SectionHeader` + `Card tone="plain"` (Compte, Préférences, Notifications, IA, Abonnement, Utilisateurs bloqués, Session) ; interrupteurs `ui/Switch` enregistrés au toucher (toast, retour en arrière si échec) ; « Enregistrer » seulement pour le formulaire Infos et la clé IA ; Support et Déconnexion dans Session ; langue en `SegmentedControl` ; livre et format des cotes en pastilles `pressed` ; avatar = bouton nommé, appareil photo toujours visible ; drapeaux nommés (`Intl.DisplayNames`) ; suppression du compte sur `ui/Dialog` ; liens `Button to` / `Card to` ; ≥ 1024 px : 2 colonnes
- [ ] Pro — `ProPage.tsx`, `ProSuccessPage.tsx`, `pages/pro/*`
- [ ] Connexion — `LoginPage.tsx`, `AuthCallback.tsx`
- [x] Plus de combinés — `MoreParlaysPage.tsx` (2026-12-08) : `PageHeader` (retour avec repli sur l'accueil), Type en `ChipTabs` visible, Taille derrière « Filtres » (en-tête collant 156 → 113 px), explication en 1 ligne + « En savoir plus », `SectionHeader`, `EmptyState` + « Retirer les filtres », lien Pro ; `ParlayCard` (partagée avec l'accueil) : % violet arrondi, « MTL @ TOR », plus de prop `accent`
- (hors périmètre, décision du user du 2026-12-08) Historique des meilleurs paris `/dev/profit` — `BestBetsProfitPage.tsx`, outil admin comme les autres pages `/dev`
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
- Ordinateur (md+) : une page de détail met le contexte à gauche et l'action à droite (`PredictionLayout`, 2 : 3), décision du user du 2026-12-06. Pages de STATISTIQUES : diagrammes à gauche, tableaux à droite (`StatsColumns`, `pages/charts/ChartControls.tsx`), même jour.
- Sous-sections d'une page qui ont chacune leur URL : `ui/LinkTabs` (vrais liens, `aria-current`), pas des boutons `navigate()`. Couleur d'un club sur fond sombre : `readableTeamColor` (`data/teamContrast.ts`) — `teamAccent` peut être illisible (bleu marine de Toronto).
- Un tableau ne rend jamais sa LIGNE cliquable (`<tr onClick>`) : la cellule du nom porte le lien (`<Link className="block min-w-full w-max …">` dans une `<td className="p-0">`). Sans `w-max`, la table comprime la colonne et le texte passe sous la voisine.
- Pages « jumelles » d'un même sujet (Prédiction ↔ Statistiques) : le bouton qui passe de l'une à l'autre est un `Button to … replace`, dans l'en-tête (`PageHeader actions`) — les allers-retours ne s'empilent pas dans l'historique (décision du user, 2026-12-07).
- Un tableau triable se trie par ses EN-TÊTES (`SortHead`, `aria-pressed`) avec la phrase `chart.sortHint` sous le titre ; pas de rangée de puces de tri en double (décision du user, 2026-12-07).
- Des critères de filtre nombreux se replient derrière un bouton « Filtres » (`aria-expanded`, compteur des filtres actifs) ; la période reste visible.
- Image avec repli (`onError` → autre `src`) : ne remplacer qu'UNE fois (`img.dataset.fallback`), sinon un repli qui échoue lui aussi boucle sans fin (vu sur les photos de joueurs, corrigé le 2026-12-06).
- Une page secondaire ouverte depuis un onglet allume CET onglet dans `BottomNav` (`/schedule` → Prédiction, décision du user du 2026-12-07) et son retour revient à l'historique, sinon à cet onglet.
- Un match s'affiche TOUJOURS avec `UpcomingGameRow` (`pages/landing/LandingCards.tsx`), données par `toDisplayGameBase` (+ `applyOdds` pour les prix du livre). Elle gère depuis le 2026-12-07 l'état en cours (`DisplayGame.live` : EN DIRECT, période, score, pas de « + ») — l'accueil et Prédiction en profitent aussi.
- ⚠️ `components/MarketSelectorSheet.tsx` (ouverte par le « + » de chaque carte de match) : pas de `role="dialog"` / `aria-modal`, pas de fermeture par Échap, ~hex en dur. À traiter avec les feuilles partagées (page 11).
- Le badge « Séries » des matchs éliminatoires a disparu avec la carte du Calendrier ; `DisplayGame` ne porte pas `gameType`. À réintroduire dans `UpcomingGameRow` avant avril 2027 si voulu.
- Une fenêtre modale ou une feuille passe par `ui/Dialog` (portail, `role="dialog"`, Échap, focus). Toute feuille `fixed` rendue dans une `Card` est piégée : vu le 2026-12-07 sur « Envoyer en salle » (356 × 258 px dans la carte). `components/ConfirmDialog.tsx` n'a NI `role="dialog"` NI Échap : à reposer sur `ui/Dialog` avec les feuilles partagées (page 11).
- Le % du modèle est VIOLET (`text-ml`) partout, Coupon compris (décision du user du 2026-12-07, remplace le bleu du 2026-09-30) ; la cote du livre est VERTE (`text-ok`) ; le bleu (`action`) = ce qui se touche.
- Onglets de page avec la rondelle (`.puck-tabs`) : des `<Link>` (`replace`, `aria-current`, `flex items-center justify-center min-h-9`), pas des boutons — fait sur le Coupon, à reprendre sur la Communauté.
- Deux `IconButton` côte à côte : `gap-3` au moins (leur `tap-44` déborde de 6 px de chaque côté).
- La page défile dans un conteneur INTERNE (`AppShell`), pas dans la fenêtre : un test qui fait `window.scrollTo` ne bouge rien — défiler à la molette (`page.mouse.wheel`).
- Les entrées vers `/player/:id` sont encore des `navigate()` : `components/UserSheet.tsx`, `pages/league/FullLeaderBoard.tsx`, `pages/league/PlayerSearchBar.tsx` → des liens, avec la Communauté.
- Une action rare et sensible sur un SUJET (bloquer un joueur) va dans l'en-tête de sa page, en `Button destructive size="sm"`, pas en bouton pleine largeur (décision du user, 2026-12-07).
- Moins de verre givré quand une page empile beaucoup de cartes : `Card tone="plain"` (fond `surface` + bordure fine, sans dégradé, lueur ni flou). Fait sur la page d'un parieur à la demande du user (2026-12-07) — candidat pour la Communauté et le Profil, à lui proposer.
- Onglet Stats : Matchs · Équipes · Joueurs, ouvert sur Matchs — le même ordre que l'onglet Prédiction (demande du user, 2026-12-07).
- `formatChance` (un seul arrondi des %) vit dans `data/pctScale.ts` — l'importer de là, pas de `pages/bet/betParts` (qui le réexporte), pour ne pas tirer le code du Coupon dans une autre page.
- Le contexte d'un pari du serveur arrive en « MTL@TOR » (`ApiBestBet.context`, recopié dans `BetLeg.gameInfo`) : l'afficher en « MTL @ TOR » (fait dans `ParlayCard`). Encore collé ailleurs : `LegCard` du Coupon, `BestBetsSection` de l'accueil — idéalement corrigé côté serveur.
- ✅ Communauté lot B fait le 2026-12-08 (voir section 4).
- Une page qui contient une zone de messages (ou tout ce qui défile en lui-même au-dessus d'une saisie) prend `h-dvh` et `min-h-0` sur toute la chaîne flex : avec `min-h-screen`, la zone s'allonge au lieu de défiler (vu sur le chat : saisie à ~3 700 px).
- Un sous-écran d'une page (salon ouvert) vit dans l'URL de la page (`?tab=chat&room=ID`) : l'ouvrir est un lien (push), son retour suit l'historique, sinon `replace` vers la liste.
- `Card` accepte `current` (2026-12-08) : la carte-lien mène à ce qui est déjà affiché à côté → `aria-current="page"`. Pour la marquer visuellement, un `ring-*` (une classe `border-*` perd contre celle du ton).
- `components/ConfirmDialog.tsx` et `components/UserSheet.tsx` sont rendus dans `<body>` (`createPortal`) depuis le 2026-12-08 : ouverts depuis le chat, ils étaient piégés dans le panneau `relative z-10` de la page (barre du bas PAR-DESSUS la confirmation de blocage). Il leur manque encore `role="dialog"`, Échap et le focus gardé : les reposer sur `ui/Dialog` avec les feuilles partagées (page 11), SANS ajouter d'appel réseau à `UserSheet` (R4). Tant que `UserSheet` est en `z-[70]` comme `ui/Dialog`, la dernière rendue gagne : `MembersModal` se referme le temps de la fiche.
- `ui/Switch` (2026-12-09) : un réglage marche / arrêt est un `Switch` NOMMÉ (`role="switch"`), enregistré AU TOUCHER avec un toast, et remis dans son état d'avant si l'enregistrement échoue. « Enregistrer » ne reste que pour un formulaire où l'on tape (décision du user, Profil). À appliquer aux autres réglages (Coupon, pages Pro…).
- Les actions de SESSION (Support, Déconnexion, déconnexion partout, suppression du compte) vivent dans une section « Session » en bas des Paramètres, pas dans l'en-tête (décision du user, 2026-12-09).
- Une page de réglages qui doit passer en deux colonnes sans changer l'ordre de lecture du téléphone : `lg:columns-2` + `break-inside-avoid` sur chaque section (fait sur les Paramètres du Profil).
- Pages jumelles Prédiction ↔ Statistiques (demande du user, 2026-12-09) : Prédiction = violet (`ml`), Statistiques = vert sarcelle (`--ui-stats: #6ecf9c`, choisi par le user ; proche du vert `ok` de « dans le coupon » — ne pas utiliser `text-stats` pour un état sélectionné). La racine de la page pose `data-mode`, l'en-tête a un liseré (`PageHeader accent`), le sous-titre une pastille, le bouton « Statistiques » / « Prédiction » RESTE un bouton en haut à droite (le user a refusé un sélecteur à 2 segments, 2026-12-09), et chaque `SectionHeader` reçoit une barre de la couleur du mode. Les onglets Aperçu | Matchs | Joueurs d'un club prennent la couleur du mode (étaient à la couleur du club, 2026-12-06). Les ACCUEILS des onglets Prédiction (`StatsPage`) et Stats (`ChartPage` sans `type`) portent aussi leur mode (demande du user, 2026-12-09) : liseré, icône colorée devant le titre (`TwinModeTitle`), barres des titres de section — sans pastille (le titre dit déjà le mode) ni bouton (pas de jumelle). `/nhl-predictions` (page SEO, page 9) n'a pas encore de mode.
- Toute nouvelle page reprend le gabarit `max-w-[430px] md:max-w-5xl mx-auto w-full` et la marge basse `pb-[calc(6rem+env(safe-area-inset-bottom,0px))]` (barre du bas).
