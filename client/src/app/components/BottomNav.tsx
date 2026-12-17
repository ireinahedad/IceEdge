import { useNavigate, useLocation } from "react-router";
import { Home, BarChart2, Target, Ticket, Users } from "lucide-react";
import { useBet } from "../context/BetContext";
import { useAuth } from "../context/AuthContext";
import { useAuthGate } from "../context/AuthGateContext";
import { useI18n } from "../i18n";

/**
 * Les 5 onglets (2026-12-06, décision du user) : Prédiction et Stats ont
 * chacun leur onglet (ils partageaient « Stats » derrière un commutateur), et
 * le Profil quitte la barre — il s'ouvre par l'avatar en haut à droite des
 * écrans racines (`AccountButton`).
 *
 * `match` : les chemins qui allument l'onglet. Les URL n'ont pas changé (pages
 * SEO, liens partagés) ; seul l'onglet allumé suit maintenant la section :
 *   Prédiction  /stats (exact), /stats/top, /stats/prediction/*, /nhl-predictions,
 *               /schedule (le Calendrier ouvre des prédictions ; décision du user, 2026-12-07)
 *   Stats       /stats/chart/*
 *   Communauté  /league, /player/* (profils d'autres parieurs), /profile
 */
const navItems: { Icon: typeof Home; key: string; path: string; match: (p: string) => boolean }[] = [
  { Icon: Home,      key: "nav.home",       path: "/",            match: (p) => p === "/" },
  { Icon: Target,    key: "nav.prediction", path: "/stats",       match: (p) => p === "/stats" || p === "/stats/top" || p === "/schedule" || p.startsWith("/stats/prediction") || p.startsWith("/nhl-predictions") },
  { Icon: BarChart2, key: "nav.stats",      path: "/stats/chart", match: (p) => p.startsWith("/stats/chart") },
  { Icon: Ticket,    key: "nav.slip",       path: "/bet",         match: (p) => p.startsWith("/bet") },
  { Icon: Users,     key: "nav.league",     path: "/league",      match: (p) => p.startsWith("/league") || p.startsWith("/player/") || p.startsWith("/profile") },
];

/**
 * Onglets réservés aux comptes (2026-11-25, demande du user). Pour un visiteur,
 * le toucher ouvre la fenêtre AuthGate (« Vous devez être connecté pour… »)
 * au lieu de l'envoyer sans explication sur /login ; « Annuler » le laisse sur
 * sa page. Après connexion, il arrive sur l'onglet voulu. (Le Profil, entrée
 * naturelle de la connexion pour un visiteur, est passé dans l'avatar du haut
 * le 2026-12-06 : `AccountButton` mène le visiteur droit à /login.)
 */
const GATED_TABS: Record<string, string> = {
  "/bet":    "gate.openSlip",
  "/league": "gate.openCommunity",
};

const ACCENT = "#86d1ea"; // ice blue — design system accent

/**
 * Couleur des onglets INACTIFS.
 *
 * Avant le 2026-09-11 : `#92A08A` porté par un conteneur en `opacity: 0.45`.
 * Sur le fond translucide de la barre (≈ `#343C3D` une fois le dégradé
 * composé sur le fond sombre de l'app), les 45 % ramenaient la couleur réelle
 * à ≈ `#5F6960` — soit **1,97:1**, quand WCAG AA demande 4,5:1 pour du texte
 * de 11 px. Quatre libellés de navigation sur cinq étaient donc illisibles,
 * et c'est le genre de chose qu'une revue d'accessibilité voit tout de suite.
 *
 * Deux changements, pas un : l'opacité disparaît (elle éteignait aussi
 * l'icône) et la couleur monte à `#A8B5A0`, ≈ **5,2:1** sur ce même fond. La
 * teinte sauge est conservée — c'est la valeur qui était fausse, pas le ton.
 *
 * ⚠️ Le contraste est calculé sur un fond ESTIMÉ : la barre est translucide,
 * donc son fond réel dépend de la page derrière. À vérifier à l'œil sur les
 * écrans les plus clairs.
 */
const INACTIVE = "#A8B5A0";

export function BottomNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const { legs } = useBet();
  const { user } = useAuth();
  const { requireAuth } = useAuthGate();
  const { t } = useI18n();

  const go = (path: string) => {
    // Déjà sur /login : pas de fenêtre par-dessus le formulaire, la garde de
    // la route renvoie ici avec le bon `returnTo`.
    if (!user && location.pathname !== "/login") {
      const gateKey = GATED_TABS[path];
      if (gateKey) { requireAuth(gateKey, path); return; }
    }
    navigate(path);
  };


  // La barre est `fixed` : sans `env(safe-area-inset-bottom)` elle se pose à
  // 12 px du bas et chevauche l'indicateur d'accueil de l'iPhone (34 pt) —
  // les onglets deviennent durs à toucher et le geste d'accueil part à leur
  // place. L'inset s'AJOUTE à l'écart de 12 px, il ne le remplace pas.
  return (
    <nav
      className="fixed left-1/2 -translate-x-1/2 w-[94%] max-w-[420px] flex items-center justify-around px-2 py-2 z-50 rounded-[22px]"
      style={{
        bottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))",
        background:
          "linear-gradient(160deg, rgba(220,245,255,0.22), rgba(150,205,240,0.12) 45%, rgba(235,250,255,0.20))",
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)",
        border: "1px solid rgba(255,255,255,0.45)",
        boxShadow:
          "inset 0 0 16px rgba(255,255,255,0.18), inset 0 -6px 14px rgba(140,200,235,0.14), 0 6px 20px rgba(0,0,0,0.18)",
      }}
    >
      {navItems.map(({ Icon, key, path, match }) => {
        const active    = match(location.pathname);
        const showBadge = path === "/bet" && legs.length > 0;
        const label     = t(key);

        return (
          <button
            key={key}
            type="button"
            onClick={() => go(path)}
            // `aria-current="page"` : sans lui, un lecteur d'écran annonce cinq
            // onglets identiques et ne dit jamais où l'on se trouve. La couleur
            // et l'épaisseur du trait le disent à l'œil, à personne d'autre.
            aria-current={active ? "page" : undefined}
            // `flex-auto` : la place se partage selon la longueur du libellé —
            // à parts égales, « Communauté » (70 px) était coupé à 360 px alors
            // que les cinq libellés ne demandent que ~270 px sur 338 (mesuré,
            // 2026-12-06). `truncate` reste en filet pour une police plus large.
            className="flex-auto min-w-0 flex flex-col items-center gap-0.5 px-1 py-1.5 rounded-xl transition-all relative"
          >
            <div className="relative">
              <Icon
                size={19}
                strokeWidth={active ? 2.5 : 1.8}
                color={active ? ACCENT : INACTIVE}
                aria-hidden
              />

              {showBadge && (
                <span
                  className="absolute -top-1.5 -right-1.5 text-[11px] rounded-full w-3.5 h-3.5 flex items-center justify-center font-bold"
                  style={{ background: ACCENT, color: "#0A0E0C" }}
                >
                  {legs.length}
                </span>
              )}

            </div>

            <span className="text-caption max-w-full truncate" style={{ color: active ? ACCENT : INACTIVE }}>
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
