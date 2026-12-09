/**
 * SettingsTab.tsx — l'onglet Paramètres du Profil.
 *
 * Extrait de ProfilePage.tsx le 2026-08-10.
 *
 * 2026-12-09 (refonte du Profil, décisions du user) :
 *   • Les INTERRUPTEURS s'enregistrent au toucher (+ toast), comme les
 *     notifications le faisaient déjà. Avant, « Profil public » et « Masquer
 *     mes paris » ne partaient qu'avec « Enregistrer » — placé AU-DESSUS de la
 *     carte Confidentialité : une bascule y était perdue sans un mot.
 *   • « Enregistrer » ne reste que là où l'on TAPE : la carte Infos (pseudo,
 *     nom, équipe, bio) et la carte de la clé IA (son propre bouton).
 *   • Sections nommées (`SectionHeader`) : Compte, Préférences, Notifications,
 *     IA, Abonnement, Comptes bloqués, Session. Support et Déconnexion y
 *     descendent depuis l'en-tête de la page.
 *   • `Card tone="plain"` (moins de verre givré quand une page empile des
 *     cartes) ; interrupteurs `ui/Switch` nommés (4 étaient sans nom) ; langue
 *     en SegmentedControl ; livre et format des cotes en pastilles `pressed` ;
 *     champs en 13 px ; liens `Button to` ; tout traduit (« Saved! »,
 *     « Failed to save ») ; tokens seulement.
 *   • ≥ 1024 px : deux colonnes.
 */

import { useEffect, useId, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "../../toast";
import { LIGHT_MODE_ENABLED, readMode, writeMode, type AppearanceMode } from "../../appearance";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useAuth } from "../../context/AuthContext";
import { useSubscription } from "../../context/SubscriptionContext";
import { apiCancelSubscription } from "../../services/subscriptionService";
import { profileApiService } from "./../../services/userService";
import { enableValueBetPush, disableValueBetPush } from "./../../services/pushService";
import { getLLMUsage, type LLMUsage } from "./../../services/llmService";
import { DEFAULT_MIN_EDGE_PCT, type UserProfile } from "./../../types/user";
import { useI18n } from "../../i18n";
import { useBookmaker } from "../../context/BookmakerContext";
import { useOddsFormat } from "../../context/OddsFormatContext";
import { ODDS_FORMAT_SAMPLE } from "../../services/oddsFormat";
import { useBlocks } from "../../context/BlockContext";
import { UserRow } from "../../components/UserIdentity";
import { features, isIOS } from "../../platform";
import { useBookmakerLinks } from "../../services/sportsbookGate";
import { SportsbookDisclosure } from "../../components/ResponsibleGamblingNote";
import { Button, Card, SectionHeader, SegmentedControl, Spinner, Switch } from "../../ui";
import { UserAvatar } from "./ProfileParts";
import { DeleteAccountSheet } from "./DeleteAccountSheet";

import { Lock, FileText, ScanText, ChevronDown, LifeBuoy, LogOut } from "lucide-react";
import { userErrorMessage } from "../../services/errors";

/** Un champ de saisie du Profil : étiquette reliée, 13 px, tokens. */
const FIELD = "w-full rounded-xl bg-surface border border-line-strong px-3 py-2.5 text-body text-fg outline-none placeholder:text-fg-3 focus:border-action/60 transition-colors";
const LABEL = "block text-caption font-semibold uppercase tracking-wider text-fg-2 mb-1.5";

function Field({ label, hint, children, id }: { label: string; hint?: ReactNode; children: ReactNode; id: string }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      {children}
      {hint && <p className="text-caption text-fg-3 mt-1">{hint}</p>}
    </div>
  );
}

/** Une section des Paramètres : titre + carte unie. */
function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-40 break-inside-avoid">
      <SectionHeader title={title} />
      <Card tone="plain" className="flex flex-col gap-4">{children}</Card>
    </section>
  );
}

// Drapeaux qu'un joueur peut afficher à la place d'une photo (podium, chat).
// De vraies images (Windows n'affiche pas les émojis de drapeaux), enregistrées
// comme `avatarUrl`.
const FLAG_CODES = [
  "ca", "us", "se", "fi", "ru", "cz",
  "sk", "ch", "de", "fr", "gb", "es",
  "it", "no", "dk", "at", "lv", "rs",
  "pl", "au", "jp", "nl", "be", "kz",
];
const flagUrl = (code: string) => `https://flagcdn.com/w80/${code}.png`;

// ── Settings Tab ──────────────────────────────────────────────────────────────

export function SettingsTab({
  profile,
  onSaved,
  onAvatarClick,
  avatarUploading,
}: {
  profile: UserProfile;
  onSaved: (updated: UserProfile) => void;
  onAvatarClick: () => void;
  avatarUploading: boolean;
}) {
  const ids = useId();
  const bookmakerLinks = useBookmakerLinks();
  const { t, lang, setLang } = useI18n();
  const { isPro, status: subStatus, refresh: refreshSub } = useSubscription();
  const { bookmakerId, setBookmakerId, bookmakers } = useBookmaker();
  const { format: oddsFormat, setFormat: setOddsFormat, formats: oddsFormats } = useOddsFormat();
  const { logout, logoutAll, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // /pro ne peut pas revenir par l'historique (Stripe Checkout y est empilé) :
  // les liens vers /pro lui passent la route d'où l'on vient.
  const proState = { from: location.pathname + location.search };
  const dateLocale = lang === "fr" ? "fr-CA" : "en-US";
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(dateLocale, { day: "numeric", month: "long", year: "numeric" });

  const [signingOutAll, setSigningOutAll] = useState(false);
  const [cancelingSub, setCancelingSub] = useState(false);
  const [confirmCancelSub, setConfirmCancelSub] = useState(false);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Apparence sombre / claire — l'écran n'existe que si LIGHT_MODE_ENABLED
  // (retiré le 2026-09-18 : le thème clair n'habillait que deux pages). Il
  // passe maintenant par `data-theme` (appearance.ts), plus par une classe
  // propre à la page.
  const [mode, setModeState] = useState<AppearanceMode>(readMode);
  const setMode = (m: AppearanceMode) => { setModeState(m); writeMode(m); };

  // ── Utilisateurs bloqués (R4.3e) ────────────────────────────────────────
  // L'état vit dans BlockContext, partagé avec le chat : débloquer ici fait
  // réapparaître les messages là-bas sans rechargement.
  const { blocked, ensureLoaded, unblock, loading: blocksLoading, error: blocksError } = useBlocks();
  const [unblocking, setUnblocking] = useState<string | null>(null);
  useEffect(() => { ensureLoaded(); }, [ensureLoaded]);

  // ── Compteur d'analyses IA ──────────────────────────────────────────────
  // Chargé une fois à l'ouverture des Réglages. `null` = pas encore là,
  // `llmUsageFailed` = on a essayé et échoué : deux états distincts, parce
  // qu'afficher « 0 sur 500 » pendant le chargement ferait croire à un compteur
  // remis à zéro.
  const [llmUsage, setLlmUsage] = useState<LLMUsage | null>(null);
  const [llmUsageFailed, setLlmUsageFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    getLLMUsage()
      .then((u) => { if (alive) setLlmUsage(u); })
      .catch(() => { if (alive) setLlmUsageFailed(true); });
    return () => { alive = false; };
  }, []);

  async function handleUnblock(userId: string, name: string) {
    setUnblocking(userId);
    try {
      await unblock(userId);
      toast.success(t("block.unblockDone", { name }));
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("block.unblockFailed")));
    } finally {
      setUnblocking(null);
    }
  }

  async function handleCancelSub() {
    setConfirmCancelSub(false);
    setCancelingSub(true);
    try {
      await apiCancelSubscription();
      await refreshSub();
      toast.success(t("pro.settingsCancel"));
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("login.error")));
    } finally {
      setCancelingSub(false);
    }
  }

  async function handleLogoutAll() {
    setConfirmLogoutAll(false);
    setSigningOutAll(true);
    try {
      await logoutAll();
      navigate("/login", { replace: true });
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("login.error")));
    } finally {
      setSigningOutAll(false);
    }
  }

  // ── Infos du profil (enregistrées par leur bouton) ─────────────────────
  const [username, setUsername] = useState(profile.username);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio ?? "");
  const [favoriteTeam, setFavoriteTeam] = useState(profile.favoriteTeam ?? "");
  const [savingInfo, setSavingInfo] = useState(false);
  const infoDirty =
    username.trim().toLowerCase() !== profile.username ||
    displayName.trim() !== (profile.displayName ?? "") ||
    bio.trim() !== (profile.bio ?? "") ||
    favoriteTeam.trim() !== (profile.favoriteTeam ?? "");

  // ── Réglages enregistrés AU TOUCHER ────────────────────────────────────
  const [isPublic, setIsPublic] = useState(profile.isPublic);
  const [showSlips, setShowSlips] = useState(profile.showSlips ?? false);
  const [notifyValueBets, setNotifyValueBets] = useState(profile.notifyValueBets ?? false);
  const [busyField, setBusyField] = useState<string | null>(null);
  // Défaut à 2 % et non 0 : le scan serveur ignore déjà tout edge sous son
  // plancher MIN_EDGE (0,02), issu du backtest walk-forward. Un 0 affiché ici
  // promettait « alerte-moi sur n'importe quel edge positif », ce que le
  // serveur ne fait pas. Voir migration 035 et `DEFAULT_MIN_EDGE_PCT`.
  const [minEvPct, setMinEvPct] = useState(profile.valueBetMinEvPct ?? DEFAULT_MIN_EDGE_PCT);

  // La clé OpenAI est en écriture seule : le serveur ne renvoie que
  // `hasOpenaiKey`, jamais la clé (voir `profile.service.getProfileById`). Le
  // champ part donc toujours vide, et trois états décrivent l'intention de
  // l'utilisateur — sinon « champ vide » voudrait dire à la fois « je n'ai pas
  // de clé », « je n'y touche pas » et « efface-la ».
  const [keyStored,  setKeyStored]  = useState(profile.hasOpenaiKey ?? false);
  const [openaiKey,  setOpenaiKey]  = useState("");
  const [editingKey, setEditingKey] = useState(!(profile.hasOpenaiKey ?? false));
  const [removeKey,  setRemoveKey]  = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [showFlags, setShowFlags] = useState(false);
  const [pickingFlag, setPickingFlag] = useState(false);

  /**
   * Enregistre UN réglage tout de suite. L'écran bascule d'abord (optimiste) ;
   * un échec le remet dans son état d'avant et le dit — sinon l'interrupteur
   * mentirait.
   */
  async function saveNow<K extends "isPublic" | "showSlips" | "notifyValueBets" | "valueBetMinEvPct">(
    field: K, value: UserProfile[K], revert: () => void,
  ) {
    setBusyField(field);
    try {
      const updated = await profileApiService.updateProfile({ [field]: value } as Partial<UserProfile>);
      onSaved(updated);
      toast.success(t("profile.savedToast"));
    } catch (err: any) {
      revert();
      toast.error(userErrorMessage(err, t("profile.saveFailed")));
    } finally {
      setBusyField(null);
    }
  }

  function togglePublic(next: boolean) {
    setIsPublic(next);
    void saveNow("isPublic", next, () => setIsPublic(!next));
  }
  // L'interrupteur dit « Masquer mes paris » : il est ALLUMÉ quand showSlips est faux.
  function toggleHideSlips(hide: boolean) {
    setShowSlips(!hide);
    void saveNow("showSlips", !hide, () => setShowSlips(hide));
  }
  function commitMinEv() {
    if (minEvPct === (profile.valueBetMinEvPct ?? DEFAULT_MIN_EDGE_PCT)) return;
    const before = profile.valueBetMinEvPct ?? DEFAULT_MIN_EDGE_PCT;
    void saveNow("valueBetMinEvPct", minEvPct, () => setMinEvPct(before));
  }

  // APPLE_PLAN 4.1 — iOS: « Résultats de mes paris » = this iPhone is registered
  // for APNs. Read once on mount (permission can change in iOS Settings).
  const [nativeOn, setNativeOn] = useState(false);
  useEffect(() => {
    let alive = true;
    // Inline literal so Rollup drops the branch — and the native chunk — from the web build.
    if (import.meta.env.VITE_TARGET === "ios") {
      void import("../../services/nativePush").then((m) => m.isNativePushOn()).then((on) => { if (alive) setNativeOn(on); });
    }
    return () => { alive = false; };
  }, []);

  const deniedKey = features.nativePush ? "profile.notifyDeniedIOS" : "profile.notifyDenied";
  function showDenied() { toast.error(t(deniedKey)); }

  async function handleToggleNative() {
    if (import.meta.env.VITE_TARGET === "ios") {
      const m = await import("../../services/nativePush");
      if (nativeOn) {
        await m.disableNativePush();
        setNativeOn(false);
      } else {
        const ok = await m.enableNativePush();
        if (!ok) { showDenied(); return; }
        setNativeOn(true);
      }
    }
  }

  // Enabling requests notification permission + a push subscription; on success
  // the preference is persisted immediately.
  async function handleToggleNotify() {
    const next = !notifyValueBets;
    setBusyField("notifyValueBets");
    try {
      if (next) {
        const ok = await enableValueBetPush();
        if (!ok) { showDenied(); return; }
        if (features.nativePush) setNativeOn(true);
      } else {
        await disableValueBetPush();
      }
      setNotifyValueBets(next);
      try {
        const updated = await profileApiService.updateProfile({ notifyValueBets: next });
        onSaved(updated);
        toast.success(t("profile.savedToast"));
      } catch { /* l'abonnement push est déjà posé : on garde l'état affiché */ }
    } finally {
      setBusyField(null);
    }
  }

  async function handleSaveInfo() {
    setSavingInfo(true);
    try {
      const newUsername = username.trim().toLowerCase();
      const updated = await profileApiService.updateProfile({
        ...(newUsername !== profile.username ? { username: newUsername } : {}),
        displayName: displayName.trim() || undefined,
        bio: bio.trim() || undefined,
        favoriteTeam: favoriteTeam.trim() || undefined,
      });
      onSaved(updated);
      toast.success(t("profile.savedToast"));
    } catch (err: any) {
      toast.error(userErrorMessage(err, t("profile.saveFailed")));
    } finally {
      setSavingInfo(false);
    }
  }

  async function handleSaveKey() {
    // ⚠️ La clé n'est envoyée QUE si l'utilisateur en a saisi une nouvelle ou
    // demandé son retrait. `''` et non `null` pour l'effacement : côté
    // serveur, `null` ne touche pas à la colonne, précisément pour qu'un ancien
    // bundle en cache — qui envoyait `openaiApiKey: null` à chaque
    // enregistrement — ne puisse pas effacer la clé par accident.
    const keyPatch =
      removeKey        ? { openaiApiKey: "" } :
      openaiKey.trim() ? { openaiApiKey: openaiKey.trim() } :
                         null;
    if (!keyPatch) return;
    setSavingKey(true);
    try {
      const updated = await profileApiService.updateProfile(keyPatch);
      onSaved(updated);
      // Les `useState` ne se réinitialisent pas sur un changement de prop :
      // c'est ici qu'on reflète ce qui vient d'être écrit.
      if (removeKey) { setKeyStored(false); setEditingKey(true); }
      else { setKeyStored(true); setEditingKey(false); }
      setOpenaiKey("");
      setRemoveKey(false);
      toast.success(t("profile.savedToast"));
    } catch (err: any) {
      toast.error(userErrorMessage(err, t("profile.saveFailed")));
    } finally {
      setSavingKey(false);
    }
  }

  async function handlePickFlag(code: string) {
    setPickingFlag(true);
    try {
      const updated = await profileApiService.updateProfile({ avatarUrl: flagUrl(code) });
      onSaved(updated);
      toast.success(t("profile.photoSaved"));
    } catch (err: any) {
      toast.error(userErrorMessage(err, t("profile.saveFailed")));
    } finally {
      setPickingFlag(false);
    }
  }

  let regionName: (code: string) => string = (c) => c.toUpperCase();
  try {
    const dn = new Intl.DisplayNames([dateLocale], { type: "region" });
    regionName = (c) => dn.of(c.toUpperCase()) ?? c.toUpperCase();
  } catch { /* Intl.DisplayNames absent : code du pays */ }

  // ── Colonnes ────────────────────────────────────────────────────────────

  const compte = (
    <Section title={t("profile.sectionAccount")}>
      {/* Photo */}
      <div className="flex items-center gap-4">
        <UserAvatar
          avatarUrl={profile.avatarUrl}
          avatar={profile.avatar}
          size="lg"
          onClick={onAvatarClick}
          uploading={avatarUploading}
          label={t("profile.changePhoto")}
        />
        <div className="flex-1 min-w-0">
          <Button variant="secondary" size="sm" onClick={onAvatarClick} loading={avatarUploading}>
            {avatarUploading ? t("profile.uploading") : t("profile.changePhoto")}
          </Button>
          <p className="text-caption text-fg-3 mt-1.5">{t("profile.photoHint")}</p>
        </div>
      </div>

      {/* Drapeaux (repliables) */}
      <div className="border-t border-line pt-3">
        <button
          type="button"
          onClick={() => setShowFlags((v) => !v)}
          aria-expanded={showFlags}
          className="w-full min-h-9 flex items-center justify-between text-left text-body font-semibold text-fg"
        >
          {t("profile.chooseFlag")}
          <ChevronDown size={16} aria-hidden className={`text-fg-3 transition-transform ${showFlags ? "rotate-180" : ""}`} />
        </button>
        {showFlags && (
          <>
            <div className="grid grid-cols-6 sm:grid-cols-8 gap-2 mt-3">
              {FLAG_CODES.map((code) => {
                const active = profile.avatarUrl === flagUrl(code);
                return (
                  <button
                    type="button"
                    key={code}
                    onClick={() => handlePickFlag(code)}
                    disabled={pickingFlag}
                    aria-pressed={active}
                    aria-label={regionName(code)}
                    title={regionName(code)}
                    className={`aspect-[4/3] rounded-lg overflow-hidden flex items-center justify-center border transition-transform active:scale-95 disabled:opacity-50 ${
                      active ? "border-action ring-2 ring-action/40" : "border-line-strong bg-surface"
                    }`}
                  >
                    <img src={flagUrl(code)} alt="" loading="lazy" className="w-full h-full object-contain" />
                  </button>
                );
              })}
            </div>
            <p className="text-caption text-fg-3 mt-2">{t("profile.flagHint")}</p>
          </>
        )}
      </div>

      {/* Infos — le seul formulaire de la page : il garde son bouton. */}
      <form
        className="border-t border-line pt-3 flex flex-col gap-3"
        onSubmit={(e) => { e.preventDefault(); void handleSaveInfo(); }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field id={`${ids}-u`} label={t("profile.username")} hint={t("profile.usernameHint")}>
            <input
              id={`${ids}-u`}
              className={FIELD}
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
              maxLength={20}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </Field>
          <Field id={`${ids}-n`} label={t("profile.displayName")}>
            <input id={`${ids}-n`} className={FIELD} value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} />
          </Field>
          <Field id={`${ids}-t`} label={t("profile.favTeam")}>
            <input id={`${ids}-t`} className={FIELD} value={favoriteTeam} onChange={(e) => setFavoriteTeam(e.target.value)} maxLength={20} />
          </Field>
        </div>
        <Field id={`${ids}-b`} label={t("profile.bio")} hint={<span className="block text-right tabular-nums">{bio.length}/200</span>}>
          <textarea id={`${ids}-b`} className={`${FIELD} resize-none h-20`} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={200} />
        </Field>
        <Button type="submit" variant="primary" loading={savingInfo} disabled={!infoDirty} className="self-start">
          {t("common.save")}
        </Button>
      </form>

      {/* Confidentialité — deux réglages SÉPARÉS, enregistrés au toucher.
          « Masquer mes paris » est formulé à la NÉGATIVE et laissé éteint par
          défaut : la visibilité est l'état normal, se retirer est le geste
          délibéré. Il est volontairement distinct de « Profil public », qui
          commande la présence dans la recherche et au classement — les lier
          reviendrait à faire payer la discrétion d'un rang. */}
      <div className="border-t border-line pt-3 flex flex-col gap-4">
        <Switch label={t("profile.public")} description={t("profile.publicHint")} checked={isPublic} onChange={togglePublic} busy={busyField === "isPublic"} />
        <Switch label={t("profile.hideSlips")} description={t("profile.hideSlipsHint")} checked={!showSlips} onChange={toggleHideSlips} busy={busyField === "showSlips"} />
      </div>
    </Section>
  );

  const preferences = (
    <Section title={t("profile.sectionPrefs")}>
      <div className="flex flex-col gap-2">
        <p className={LABEL}>{t("profile.language")}</p>
        <SegmentedControl
          label={t("profile.language")}
          value={lang}
          onChange={(l) => setLang(l)}
          options={[{ value: "fr", label: "Français" }, { value: "en", label: "English" }]}
          fullWidth
        />
      </div>

      {LIGHT_MODE_ENABLED && (
        <div className="flex flex-col gap-2">
          <p className={LABEL}>{t("profile.appearance")}</p>
          <SegmentedControl
            label={t("profile.appearance")}
            value={mode}
            onChange={setMode}
            options={[{ value: "dark", label: t("profile.dark") }, { value: "light", label: t("profile.light") }]}
            fullWidth
          />
        </div>
      )}

      {/* Format d'écriture des cotes de bookmaker.
          ⚠️ Ne concerne QUE les prix venant d'un livre. Les probabilités du
          modèle restent en % partout — voir `services/oddsFormat.ts`. L'aide le
          dit, sinon « j'ai choisi américain et je vois encore des % » se lit
          comme un bug. Volontairement HORS du garde `bookmakerLinks` : sur iOS
          (Guideline 5.3) c'est le lien sortant qui saute, pas le prix.
          L'exemple sous chaque nom fait le travail que l'étiquette ne fait pas. */}
      <div className="flex flex-col gap-2">
        <p className={LABEL}>{t("profile.oddsFormat")}</p>
        <div className="flex flex-wrap gap-2">
          {oddsFormats.map((f) => (
            <Button key={f} variant="tertiary" size="sm" pressed={oddsFormat === f} onClick={() => setOddsFormat(f)}>
              {t(`profile.oddsFormat.${f}`)}
              <span className="font-mono opacity-70">{ODDS_FORMAT_SAMPLE[f]}</span>
            </Button>
          ))}
        </div>
        <p className="text-caption text-fg-3">{t("profile.oddsFormatHint")}</p>
      </div>

      {/* Livre ouvert par « Parier » — APPLE_PLAN §4, Guideline 5.3 : aucun
          lien sortant vers un livre sur iOS, donc rien à choisir. */}
      {bookmakerLinks && (
        <div className="flex flex-col gap-2">
          <p className={LABEL}>{t("profile.bookmaker")}</p>
          <div className="flex flex-wrap gap-2">
            {bookmakers.map((b) => (
              <Button key={b.id} variant="tertiary" size="sm" pressed={bookmakerId === b.id} onClick={() => setBookmakerId(b.id)}>
                {b.label}
              </Button>
            ))}
          </div>
          <p className="text-caption text-fg-3">{t("profile.bookmakerHint")}</p>
          {/* Décision du user (2026-09-27) : la source des prix est dite ICI,
              une fois, plutôt que sur chaque pastille. Dans ce bloc parce qu'il
              nomme un livre : il disparaît sur iOS (Guideline 5.3). */}
          <p className="text-caption text-fg-2">{t("profile.oddsSource")}</p>
          <SportsbookDisclosure />
        </div>
      )}
    </Section>
  );

  // Notifications — web : paris à valeur (Pro) par Web Push. iOS (APPLE_PLAN
  // 4.1) : résultats de paris pour tous + paris à valeur pour Pro, par APNs.
  // `id="notifications"` = la cible de `focus=notifications` (accueil).
  const notifications = (features.webPush || features.nativePush) ? (
    <Section title={t("profile.notifications")} id="notifications">
      {features.nativePush && (
        <Switch label={t("profile.notifyBets")} description={t("profile.notifyBetsHint")} checked={nativeOn} onChange={() => void handleToggleNative()} />
      )}

      {/* 3.1.1 — sur iOS, un compte non-Pro ne doit voir aucun chemin d'achat :
          la ligne des paris à valeur n'y existe que pour un compte déjà Pro. */}
      {isPro ? (
        <Switch
          label={t("profile.notifyValueBets")}
          description={t("profile.notifyValueBetsHint")}
          checked={notifyValueBets}
          onChange={() => void handleToggleNotify()}
          busy={busyField === "notifyValueBets"}
        />
      ) : features.proUpgrade ? (
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-body font-semibold text-fg-3">{t("profile.notifyValueBets")}</p>
            <p className="text-caption text-fg-3 mt-0.5">{t("profile.notifyValueBetsHint")}</p>
          </div>
          <Button variant="primary" size="sm" to="/pro" state={proState}>{t("pro.unlock")}</Button>
        </div>
      ) : null}

      {isPro && notifyValueBets && (
        <div className="flex items-center gap-3 border-t border-line pt-3">
          <div className="flex-1 min-w-0">
            <label htmlFor={`${ids}-ev`} className="text-body font-semibold text-fg">{t("profile.minEv")}</label>
            <p className="text-caption text-fg-3 mt-0.5">{t("profile.minEvHint")}</p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <input
              id={`${ids}-ev`}
              type="number"
              inputMode="numeric"
              min={0}
              max={50}
              step={1}
              value={minEvPct}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                setMinEvPct(Number.isFinite(n) ? Math.min(50, Math.max(0, n)) : 0);
              }}
              // Enregistré en quittant le champ (Entrée ou toucher ailleurs) :
              // un nombre se tape en plusieurs frappes.
              onBlur={commitMinEv}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              className={`${FIELD} w-16 text-right tabular-nums`}
            />
            <span className="text-body text-fg-2">%</span>
          </div>
        </div>
      )}
    </Section>
  ) : null;

  // Analyse LLM et Bet builder IA — compteur du mois (Pro), essais du jour
  // (gratuit). Un plafond dont on ne découvre l'existence qu'en le heurtant
  // est vécu comme une panne : la carte existe pour que le chiffre soit connu
  // AVANT. Le total vient du serveur (`limit`), jamais d'une constante d'ici.
  const usage = (
    <div className="flex flex-col gap-2">
      <p className="text-body font-semibold text-fg">{t(features.aiBetBuilder ? "profile.aiUsage" : "profile.aiUsageLlm")}</p>
      {llmUsageFailed ? (
        <p className="text-caption text-fg-3">{t("profile.aiUsageFailed")}</p>
      ) : llmUsage === null ? (
        <Spinner />
      ) : llmUsage.pro && llmUsage.limit ? (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-emphasis font-bold text-fg tabular-nums">
              {llmUsage.used ?? 0}
              <span className="text-label font-medium text-fg-3"> / {llmUsage.limit}</span>
            </span>
            {llmUsage.resetsAt && (
              <span className="text-caption text-fg-3">{t("profile.aiUsageReset", { date: fmtDate(llmUsage.resetsAt) })}</span>
            )}
          </div>
          {/* La barre passe à l'avertissement au-delà de 80 % : le seul moment
              où ce compteur a quelque chose à dire est celui où il approche du bout. */}
          {(() => {
            const ratio = Math.min((llmUsage.used ?? 0) / (llmUsage.limit ?? 1), 1);
            const tone = ratio >= 1 ? "bg-danger" : ratio >= 0.8 ? "bg-warn" : "bg-action";
            return (
              <div
                role="meter"
                aria-valuemin={0}
                aria-valuemax={llmUsage.limit ?? 0}
                aria-valuenow={llmUsage.used ?? 0}
                aria-label={t(features.aiBetBuilder ? "profile.aiUsage" : "profile.aiUsageLlm")}
                className="bg-surface-2 rounded-full h-1.5 overflow-hidden"
              >
                <div className={`h-full rounded-full transition-all duration-500 ${tone}`} style={{ width: `${ratio * 100}%` }} />
              </div>
            );
          })()}
          {features.aiBetBuilder && <p className="text-caption text-fg-3">{t("profile.aiUsageShared")}</p>}
          <p className="text-caption text-fg-3">{t("profile.aiUsageOver")}</p>
        </>
      ) : (
        <>
          <p className="text-caption text-fg-3">{t("profile.aiUsageFree", { n: llmUsage.dailyLimit ?? 0 })}</p>
          {/* Bet builder IA : sur la clé perso si elle existe, sinon les essais
              offerts du jour (compteur serveur, `freeParse`). */}
          {!features.aiBetBuilder ? null : llmUsage.ownKey ? (
            <p className="text-caption text-fg-3">{t("cmd.aiOwnKey")}</p>
          ) : llmUsage.freeParse ? (
            <p className="text-caption text-fg-3">{t("cmd.aiFreeLeft", { n: llmUsage.freeParse.remaining, limit: llmUsage.freeParse.limit })}</p>
          ) : null}
        </>
      )}
    </div>
  );

  // Clé OpenAI — APPLE_PLAN R8 : zone grise 3.1.1, cachée sur iOS.
  // Trois affichages, un par intention : une clé est en place et on n'y touche
  // pas · on va la retirer · on en saisit une. Le champ n'existe que dans le
  // dernier cas, ce qui rend impossible l'envoi accidentel d'un champ vide.
  const keyBlock = features.byokOpenAI ? (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <p className="text-body font-semibold text-fg">{t("profile.aiSettings")}</p>
      <p className="text-caption text-fg-3">
        {t("profile.aiSettingsDesc")}{" "}
        <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className="text-action underline">
          {t("profile.getKey")}
        </a>
      </p>

      {keyStored && !editingKey && !removeKey ? (
        <>
          <p className="text-label font-semibold text-action flex items-center gap-1">
            <Lock size={12} aria-hidden />{t("profile.keyStored")}
          </p>
          <p className="text-caption text-fg-3">{t("profile.keyNotShown")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => { setEditingKey(true); setShowKey(false); }}>
              {t("profile.replaceKey")}
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setRemoveKey(true)}>
              {t("profile.removeKey")}
            </Button>
          </div>
        </>
      ) : removeKey ? (
        <>
          <p className="text-label text-danger">{t("profile.keyPendingRemoval")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" size="sm" loading={savingKey} onClick={() => void handleSaveKey()}>
              {t("profile.confirmRemoveKey")}
            </Button>
            <Button variant="tertiary" size="sm" onClick={() => setRemoveKey(false)}>{t("common.cancel")}</Button>
          </div>
        </>
      ) : (
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void handleSaveKey(); }}>
          <label htmlFor={`${ids}-k`} className={LABEL}>{t("profile.openaiKey")}</label>
          <div className="relative">
            <input
              id={`${ids}-k`}
              type={showKey ? "text" : "password"}
              value={openaiKey}
              onChange={(e) => setOpenaiKey(e.target.value)}
              placeholder="sk-proj-..."
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={`${FIELD} pr-20 font-mono`}
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              aria-pressed={showKey}
              className="absolute right-1 top-1/2 -translate-y-1/2 px-2 min-h-9 text-label font-semibold text-action"
            >
              {showKey ? t("profile.hide") : t("profile.show")}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="sm" loading={savingKey} disabled={!openaiKey.trim()}>
              {t("profile.saveKey")}
            </Button>
            {keyStored && (
              <Button variant="tertiary" size="sm" onClick={() => { setEditingKey(false); setOpenaiKey(""); }}>
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  ) : null;

  const ia = (
    <Section title={t("profile.sectionAi")}>
      {usage}
      {keyBlock}
    </Section>
  );

  // Abonnement — visible sur un build sans chemin vers Pro UNIQUEMENT pour un
  // abonné (souscrit sur le web, même compte) : il doit pouvoir lire son
  // échéance et résilier. Résilier n'est pas un achat.
  const subscription = (isPro || features.proUpgrade) ? (
    <Section title={t("pro.subscription")}>
      {isPro ? (
        <div className="flex flex-col gap-2 items-start">
          <p className="text-body text-fg-2">
            {subStatus?.cancelAtPeriodEnd
              ? `${t("pro.cancelScheduled")} ${subStatus.currentPeriodEnd ? fmtDate(subStatus.currentPeriodEnd) : ""}`
              : subStatus?.currentPeriodEnd
                ? `${t("pro.renews")} ${fmtDate(subStatus.currentPeriodEnd)}`
                : t("pro.isProBody")}
          </p>
          {!subStatus?.cancelAtPeriodEnd && subStatus?.source === "apple" ? (
            // APPLE_PLAN Phase 5 — acheté sur iPhone : seul Apple l'annule.
            isIOS ? (
              <Button
                variant="tertiary"
                size="sm"
                onClick={() => { void import("../../services/appleIap").then((m) => m.manageAppleSubscription()).catch(() => {}).finally(() => { void refreshSub(); }); }}
              >
                {t("pro.apple.manage")}
              </Button>
            ) : (
              <p className="text-caption text-fg-3">{t("pro.apple.managedOnIphone")}</p>
            )
          ) : !subStatus?.cancelAtPeriodEnd && (
            <Button variant="destructive" size="sm" loading={cancelingSub} onClick={() => setConfirmCancelSub(true)}>
              {t("pro.settingsCancel")}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2 items-start">
          <p className="text-body text-fg-2">{t("pro.subtitle")}</p>
          <Button variant="primary" size="sm" to="/pro" state={proState}>{t("pro.getPro")}</Button>
        </div>
      )}
    </Section>
  ) : null;

  // Utilisateurs bloqués — R4.3e. Apple vérifie qu'un blocage est RÉVERSIBLE :
  // il faut un endroit où l'on voit qui l'on a bloqué et où on le défait. La
  // section reste affichée même vide — une section qui disparaît ressemble à
  // une fonction cassée.
  const blocks = (
    <Section title={t("blocked.title")}>
      <p className="text-caption text-fg-3">{t("blocked.hint")}</p>
      {blocksError ? (
        <p role="alert" className="text-label text-danger">{t("blocked.loadFailed")}</p>
      ) : blocksLoading ? (
        <Spinner />
      ) : blocked.length === 0 ? (
        <p className="text-body text-fg-3">{t("blocked.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {blocked.map((b) => (
            <li key={b.id}>
              <UserRow
                user={{ userId: b.id, username: b.username, displayName: b.displayName, avatar: b.avatar, avatarUrl: b.avatarUrl }}
                size="sm"
                actions={
                  <Button variant="secondary" size="sm" loading={unblocking === b.id} onClick={() => handleUnblock(b.id, b.displayName || b.username)}>
                    {t("blocked.unblock")}
                  </Button>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );

  // Session — Support et Déconnexion descendus de l'en-tête (décision du user,
  // 2026-12-09) ; la déconnexion partout et la suppression du compte
  // (Guideline 5.1.1(v) : possible DANS l'app) restent avec confirmation.
  const session = (
    <Section title={t("profile.sectionSession")}>
      <div className="flex flex-wrap gap-2">
        <Button variant="tertiary" size="sm" icon={<LifeBuoy size={14} />} to="/support">{t("legal.support")}</Button>
        <Button variant="tertiary" size="sm" icon={<LogOut size={14} />} onClick={() => void logout()}>{t("profile.signout")}</Button>
      </div>
      <div className="border-t border-line pt-3 flex flex-col gap-2 items-start">
        <p className="text-caption text-fg-3">{t("profile.signoutAllDesc")}</p>
        <Button variant="destructive" size="sm" loading={signingOutAll} onClick={() => setConfirmLogoutAll(true)}>
          {t("profile.signoutAll")}
        </Button>
      </div>
      <div className="border-t border-line pt-3 flex flex-col gap-2 items-start">
        <p className="text-caption text-fg-3">{t("account.deleteDesc")}</p>
        <Button variant="destructive" size="sm" onClick={() => setDeletingAccount(true)}>
          {t("account.delete")}
        </Button>
      </div>
    </Section>
  );

  // Raccourcis admin : la saisie d'avant-match (/dev/saisie, 2026-09-27) et le
  // labo OCR (SCAN_TICKET_PLAN S1, seul chemin vers /dev/ocr sur iOS). Admin
  // seulement, et là où les routes existent.
  const showSaisie = features.devRoutes && user?.role === "admin";
  const showOcr = features.ocrLab && user?.role === "admin";
  const admin = (showSaisie || showOcr) ? (
    <section>
      <SectionHeader title="Admin" />
      <div className="flex flex-col gap-2">
        {showSaisie && (
          <Card tone="plain" padding="sm" to="/dev/saisie" label={lang === "fr" ? "Saisie d'avant-match" : "Pre-game entry"}>
            <div className="flex items-center gap-3">
              <FileText size={18} className="text-fg-2" aria-hidden />
              <span className="flex-1 text-body font-semibold text-fg">{lang === "fr" ? "Saisie d'avant-match" : "Pre-game entry"}</span>
              <span className="text-fg-3" aria-hidden>→</span>
            </div>
          </Card>
        )}
        {showOcr && (
          <Card tone="plain" padding="sm" to="/dev/ocr" label={lang === "fr" ? "Labo OCR" : "OCR lab"}>
            <div className="flex items-center gap-3">
              <ScanText size={18} className="text-fg-2" aria-hidden />
              <span className="flex-1 text-body font-semibold text-fg">{lang === "fr" ? "Labo OCR" : "OCR lab"}</span>
              <span className="text-fg-3" aria-hidden>→</span>
            </div>
          </Card>
        )}
      </div>
    </section>
  ) : null;

  return (
    // Une seule liste, dans l'ordre de lecture d'un téléphone ; ≥ 1024 px elle
    // se répartit en deux colonnes (`columns-2`) sans changer cet ordre — la
    // Session (déconnexion, suppression) reste en dernier partout.
    <div className="lg:columns-2 lg:gap-6 [&>*]:mb-6 [&>*]:break-inside-avoid">
      {compte}
      {preferences}
      {notifications}
      {ia}
      {subscription}
      {blocks}
      {admin}
      {session}

      {/* La description n'est pas décorative : sans elle, « Annuler
          l'abonnement » se lit comme « je perds Pro tout de suite ». Le serveur
          pose `cancel_at_period_end`, donc l'accès court jusqu'à la date déjà
          affichée au-dessus du bouton. */}
      <ConfirmDialog
        open={confirmCancelSub}
        title={`${t("pro.settingsCancel")} ?`}
        description={
          subStatus?.currentPeriodEnd
            ? t("pro.cancelConfirmBody", { date: fmtDate(subStatus.currentPeriodEnd) })
            : t("pro.cancelConfirmBodyNoDate")
        }
        onConfirm={handleCancelSub}
        onCancel={() => setConfirmCancelSub(false)}
      />
      <ConfirmDialog
        open={confirmLogoutAll}
        title={t("profile.signoutAllConfirm")}
        description={t("profile.signoutAllDesc")}
        onConfirm={handleLogoutAll}
        onCancel={() => setConfirmLogoutAll(false)}
      />
      <DeleteAccountSheet open={deletingAccount} onClose={() => setDeletingAccount(false)} />
    </div>
  );
}
