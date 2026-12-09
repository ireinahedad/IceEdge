/**
 * ProfilePage.tsx — coquille de la page Profil.
 *
 * Ce fichier faisait 866 lignes ; il a été découpé le 2026-08-10 sans toucher
 * une ligne de code — seuls les imports et les `export` ont été ajoutés.
 *
 *   ProfileParts.tsx   UserAvatar, Skeleton, ProfileHeader, OverviewTab
 *   SettingsTab.tsx    l'onglet Paramètres en entier
 *
 * `ProfilePage` reste le seul export public : `routes.tsx` est inchangé.
 *
 * 2026-12-09 (refonte du Profil, décisions du user) :
 *   • En-tête `ui/PageHeader` : retour + titre seulement. Support et
 *     Déconnexion sont descendus dans la section Compte des Paramètres.
 *   • Onglets en LIENS (`?tab=settings`, replace, aria-current) : l'onglet
 *     était un état React, l'URL ne suivait pas.
 *   • La carte d'identité ne s'affiche plus que sur l'Aperçu.
 *   • Échec du chargement → ErrorState + Réessayer (était « Could not load
 *     profile », en anglais, sans issue).
 *   • Plus de thème clair par page (`profile-light`, fond `#0A0E0C` en dur) :
 *     le thème passe par `data-theme` et les tokens (ui/tokens.css).
 *   • ≥ 1024 px : deux colonnes (carte d'identité | statistiques).
 */

import { useState, useEffect, useRef, type CSSProperties } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { PageHeader } from "../../ui";
import { BottomNav } from "../../components/BottomNav";
import { ErrorState } from "../../components/ErrorState";
import { useAuth } from "../../context/AuthContext";
import { profileApiService } from "./../../services/userService";
import { applyServerFamilyWeights } from "./../../services/ruleWeightsService";
import type { UserProfile, UserBettingStats } from "./../../types/user";
import { useI18n } from "../../i18n";
import { toast } from "../../toast";
import { OverviewTab, ProfileHeader, Skeleton, type Tab } from "./ProfileParts";
import { SettingsTab } from "./SettingsTab";
import "../../components/rink-theme.css";
import { userErrorMessage } from "../../services/errors";

// ── ProfilePage ───────────────────────────────────────────────────────────────

export function ProfilePage() {
  const navigate = useNavigate();
  const location = useLocation();
  // Le Profil n'est plus un onglet : on y arrive par l'avatar du haut
  // (2026-12-06). Retour = la page d'avant ; ouvert par un lien direct (pas
  // d'historique dans l'app), retour vers Communauté, son onglet.
  const goBack = () => (location.key === "default" ? navigate("/league") : navigate(-1));
  const [searchParams] = useSearchParams();
  const { user, updateUser } = useAuth();
  const { t } = useI18n();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [stats, setStats] = useState<UserBettingStats | null>(null);
  // L'onglet vit dans l'URL. `focus=notifications` (raccourci « Réglages des
  // alertes » de l'accueil) ouvre aussi les Paramètres.
  const tab: Tab = searchParams.get("tab") === "settings" || searchParams.get("focus") === "notifications" ? "settings" : "overview";
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Défilement vers la section Notifications quand on arrive depuis
  // « Réglages des alertes » (`focus=notifications`). 2026-12-09 : la cible
  // `focus=weights` est retirée — la section `rules-weights` n'existe plus
  // et aucun lien ne la demandait.
  useEffect(() => {
    if (searchParams.get("focus") !== "notifications" || loading) return;
    const timer = setTimeout(() => {
      document.getElementById("notifications")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchParams, loading]);

  useEffect(() => {
    if (!user) { navigate("/login?returnTo=/profile", { replace: true }); return; }
    setLoading(true);
    setError(null);
    Promise.all([
      profileApiService.getProfile(),
      profileApiService.getBettingStats(),
    ]).then(([p, s]) => {
      setProfile(p);
      setStats(s);
      // Le profil porte la pondération des règles du compte : l'appliquer ici
      // évite que la première carte de règles redemande la même information
      // (cf. `ensureFamilyWeightsHydrated`).
      applyServerFamilyWeights(p.ruleWeights);
    }).catch((e) => {
      setError(e ?? new Error("profile load failed"));
    }).finally(() => setLoading(false));
    // `user?.id` et non `user` : AuthContext remplace l'objet quand il enrichit
    // le profil, ce qui rejouait `getProfile` + `getBettingStats` (audit du
    // 2026-09-16). Un changement de compte, lui, recharge bien.
  }, [user?.id, reloadKey]);

  // La barre de navigation (et tout ce qui lit `useAuth().user`) garde sa
  // propre copie de la photo et du pseudo : sans ce relais, une nouvelle photo
  // ou un drapeau n'apparaissait nulle part ailleurs avant un rechargement.
  useEffect(() => {
    if (!profile) return;
    updateUser({ avatar_url: profile.avatarUrl ?? null, ...(profile.username ? { username: profile.username } : {}) });
  }, [profile?.avatarUrl, profile?.username, updateUser]);

  function handleAvatarClick() {
    fileInputRef.current?.click();
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarUploading(true);
    try {
      const url = await profileApiService.uploadAvatar(file);
      setProfile((p) => p ? { ...p, avatarUrl: url } : p);
      toast.success(t("profile.photoSaved"));
    } catch (err: any) {
      // `alert()` était le SEUL de l'app : dialogue système non traduit, qui
      // affiche le nom de domaine en titre en WKWebView et gèle le fil. Le
      // reste de l'app signale déjà ses échecs par `sonner`.
      toast.error(userErrorMessage(err, t("profile.avatarUploadFailed")));
    } finally {
      setAvatarUploading(false);
      e.target.value = "";
    }
  }

  if (!user) return null;

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: t("profile.overview") },
    { key: "settings", label: t("profile.settings") },
  ];

  return (
    <div className="flex flex-col min-h-screen text-fg pb-[calc(6rem+env(safe-area-inset-bottom,0px))] max-w-[430px] md:max-w-5xl mx-auto w-full">
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} aria-hidden tabIndex={-1} />

      <PageHeader title={t("profile.title")} back={{ label: t("common.back"), onClick: goBack }}>
        {/* Onglets de page : la rondelle (identité), en liens qui gardent l'URL. */}
        <nav
          aria-label={t("profile.tabsLabel")}
          className="puck-tabs"
          style={{ "--puck-count": 2, "--puck-index": tab === "overview" ? 0 : 1 } as CSSProperties}
        >
          <span className="puck-tabs-thumb" aria-hidden />
          {tabs.map((tb) => (
            <Link
              key={tb.key}
              to={{ search: tb.key === "settings" ? "?tab=settings" : "" }}
              replace
              aria-current={tab === tb.key ? "page" : undefined}
              className={`puck-tab${tab === tb.key ? " is-active" : ""} flex items-center justify-center min-h-9`}
            >
              {tb.label}
            </Link>
          ))}
        </nav>
      </PageHeader>

      <div className="flex-1 px-4 py-4">
        {loading ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}
          </div>
        ) : error ? (
          <ErrorState error={error} title={t("profile.loadFailed")} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : profile && stats ? (
          tab === "overview" ? (
            <div className="grid gap-4 lg:grid-cols-[2fr_3fr] lg:items-start">
              <ProfileHeader profile={profile} stats={stats} onAvatarClick={handleAvatarClick} avatarUploading={avatarUploading} />
              <OverviewTab profile={profile} stats={stats} />
            </div>
          ) : (
            <SettingsTab profile={profile} onSaved={setProfile} onAvatarClick={handleAvatarClick} avatarUploading={avatarUploading} />
          )
        ) : null}
      </div>

      <BottomNav />
    </div>
  );
}
