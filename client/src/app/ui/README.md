# ui/ — système de design d'ArakIce

Tout ce qui fixe l'apparence et le comportement des éléments communs vit ici.
Une page **assemble** ces composants ; elle ne redessine pas un bouton.

| Fichier | Rôle |
|---|---|
| `tokens.css` | Couleurs (thème sombre + clair), échelle de texte, anneau de focus |
| `Button.tsx` | Tous les boutons avec du texte, et les liens qui ont l'air de boutons |
| `IconButton.tsx` | Boutons ronds qui ne portent qu'une icône |
| `Card.tsx` | Le bloc de contenu (verre givré), cliquable en entier avec `to` ; `CardAction` pour ses boutons |
| `PageHeader.tsx` | En-tête collant d'une page : `h1`, retour (écrans de détail), actions (avatar sur les écrans racines) |
| `SearchField.tsx` | LE champ de recherche |
| `SectionHeader.tsx` | En-tête de section (titre, icône, compteur, repli, actions) — titres en majuscules : courts |
| `SegmentedControl.tsx` | Choisir UNE vue parmi 2 à 4 (« Vainqueur \| Handicap ») |
| `LinkTabs.tsx` | Onglets qui changent d'URL (sous-sections d'une page : Aperçu \| Matchs \| Joueurs) |
| `ChipTabs.tsx` | Rangée défilante de pastilles, une choisie (bande de dates) |
| `EmptyState.tsx` | « Rien à afficher » (une erreur, c'est `components/ErrorState.tsx`) |
| `Dialog.tsx` | Fenêtre modale : rendue dans `body` (portail), `role="dialog"`, Échap, focus gardé — centrée ou feuille du bas (`placement="bottom"`) |
| `Notice.tsx` | Encadré dans la page : `info`, `warn` (à remarquer), `danger` (une action a échoué, `role="alert"`) |
| `Switch.tsx` | Interrupteur marche / arrêt d'un réglage qui prend effet au toucher (`role="switch"`, nommé par son libellé) |
| `Spinner.tsx` | Indicateur de chargement |
| `LEGACY.md` | Ce qui reste à supprimer, et l'état de la migration page par page |

## Boutons : lequel choisir

| Besoin | Composant |
|---|---|
| L'action principale de l'écran (une seule visible à la fois) | `<Button variant="primary">` |
| Une action utile, pas principale | `<Button variant="secondary">` |
| Annuler, fermer, action discrète | `<Button variant="tertiary">` |
| Supprimer, quitter, irréversible (toujours avec confirmation) | `<Button variant="destructive">` |
| « Voir tout », lien dans du texte | `<Button variant="link">` |
| Icône seule (flèche, +, ✕) | `<IconButton label="…">` |
| Ajouter / retirer (bascule) | `pressed={true/false}` sur Button ou IconButton |
| Activer / désactiver un réglage | `<Switch label="…" checked onChange>` — enregistré au toucher, avec un toast |

**Règles**
1. **Aller sur une page = un lien.** `<Button to="/schedule">`, jamais `onClick={() => navigate(...)}`.
   Le clic du milieu et « ouvrir dans un onglet » doivent marcher.
2. **Une action en cours se voit** : `loading` (indicateur + bouton inactif).
3. **Une action réussie se confirme** : un `toast.success(...)` ou un changement d'état visible (`pressed`).
4. **Un bouton inutilisable est `disabled`**, jamais un bouton qui ne fait rien.
5. **Icône seule = `label` obligatoire.**
6. **Pas de bouton dans une carte cliquable.** Une carte qui mène quelque part porte
   un lien étiré (`absolute inset-0`) et ses boutons passent au-dessus (`relative z-[2]`).

## Cartes et sélecteurs

| Besoin | Composant |
|---|---|
| Un bloc de contenu | `<Card>` (padding `sm` / `md`, `tone="tile"` pour un bloc plus clair, `tone="plain"` pour un bloc uni sans verre givré) |
| Une carte qui mène à une page | `<Card to="…" label="Ouvrir …">` — jamais `onClick={navigate}` sur un `div` ; `current` si elle mène à ce qui est déjà affiché à côté (`aria-current`) |
| Un bouton dans une carte cliquable | l'envelopper dans `<CardAction>` |
| Changer la vue affichée (2 à 4 choix) | `<SegmentedControl>` |
| Choisir un élément dans une longue liste horizontale (jours, équipes) | `<ChipTabs>` |
| Onglets de PAGE (changer d'URL) | `.puck-tabs` (la rondelle, identité de l'app) |
| Sous-sections d'une page de détail (changer d'URL) | `<LinkTabs>` |
| Titre de section | `<SectionHeader>` — jamais un `<h2>` stylé à la main |
| Rien à afficher / erreur | `<EmptyState>` / `components/ErrorState` |
| Une fenêtre modale, une feuille du bas | `<Dialog>` — jamais un `fixed` maison : rendu dans une `Card`, il s'y retrouve piégé (`backdrop-filter`) |
| Un avertissement ou un échec dans la page | `<Notice tone="warn" / "danger">` — un message éphémère, c'est `toast` |

## Couleurs : quel token

| Rôle | Classe | Exemple |
|---|---|---|
| Texte principal / secondaire / légende | `text-fg` / `text-fg-2` / `text-fg-3` | titre / description / « 19:00 ET » |
| Cliquable | `text-action`, `bg-action` | boutons, liens |
| Modèle ML — et le mode Prédiction | `text-ml` | % du modèle, pages Prédiction |
| Mode Statistiques | `text-stats` | pages Statistiques (2026-12-09) |
| Sélectionné, réussi, dans le coupon | `text-ok` | case choisie |
| Avertissement / erreur | `text-warn` / `text-danger` | |
| En direct | `text-live` | pastille LIVE |
| Offre Pro | `text-pro` | couronne, cadenas |
| Fond / bloc / bordure | `bg-page` / `bg-surface` / `border-line` | |

Jamais de couleur hexadécimale dans un composant : si un rôle manque, on l'ajoute à `tokens.css`.

## Pages jumelles : le mode de page

Un match, un club ou un joueur a deux pages : Prédiction et Statistiques. La racine de chacune pose
`data-mode="prediction"` (violet `ml`) ou `data-mode="stats"` (vert sarcelle `stats`), ce qui définit
`--ui-mode`. `PageHeader accent="var(--ui-mode)"` trace le liseré ; `SectionHeader` affiche alors une
barre de cette couleur devant chaque titre ; `components/TwinMode.tsx` fournit la pastille du
sous-titre ; le passage à la jumelle reste un bouton en haut à droite (`Button to … replace`).
Les accueils des onglets Prédiction et Stats portent aussi leur mode (icône colorée devant le titre : `TwinModeTitle`). Hors d'une page à mode, rien de tout ça n'apparaît.

## Texte : 6 tailles

`text-caption` 11 px · `text-label` 12 px · `text-body` 13 px · `text-title` 14 px ·
`text-emphasis` 17 px · `text-display` 30 px. Rien sous 11 px.
Poids : `font-semibold` pour les valeurs, `font-bold` pour les titres et les boutons.

## Thème clair

`tokens.css` contient un bloc `[data-theme="light"]` aux valeurs **provisoires**.
Il s'active par `applyTheme()` (`appearance.ts`), qui pose `data-theme` sur `<html>` ;
tant que `LIGHT_MODE_ENABLED` vaut `false`, c'est toujours `dark`.
Un composant qui n'utilise que les tokens bascule tout seul.

## Migration

`components/AppButton.tsx` est un adaptateur vers `Button` (même rendu qu'avant).
Les nouveaux écrans importent `Button` depuis `ui/` ; les anciens migrent page par page.
État page par page et code à supprimer : `ui/LEGACY.md`.
