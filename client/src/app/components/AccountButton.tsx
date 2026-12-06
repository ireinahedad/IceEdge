import { Link, useLocation } from "react-router";
import { User } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../i18n";

/**
 * AccountButton — l'avatar du compte, en haut à droite des 5 écrans racines
 * (2026-12-06, décision du user : le Profil quitte la barre du bas).
 *
 *   connecté   → son avatar (ou une silhouette), ouvre /profile ;
 *   visiteur   → une silhouette avec un point bleu, ouvre la connexion et
 *                revient ensuite sur la page où il était (`returnTo`).
 *
 * `.tap-44` sur le lien, `overflow-hidden` sur le rond intérieur : le
 * pseudo-élément de la zone tactile ne doit pas être rogné.
 */
export function AccountButton() {
  const { user } = useAuth();
  const { t } = useI18n();
  const location = useLocation();
  const label = user ? t("nav.profile") : t("nav.signIn");
  const to = user ? "/profile" : `/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`;
  return (
    <Link to={to} aria-label={label} title={label} className="tap-44 relative shrink-0 rounded-full">
      <span className="w-9 h-9 rounded-full overflow-hidden border border-line-strong bg-surface-2 flex items-center justify-center">
        {user?.avatar_url
          ? <img src={user.avatar_url} alt="" className="w-full h-full object-cover" />
          : <User size={18} className="text-fg-2" aria-hidden />}
      </span>
      {!user && <span className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-action border-2 border-page" aria-hidden />}
    </Link>
  );
}
