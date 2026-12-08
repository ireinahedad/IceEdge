/**
 * Page joueur — les derniers coupons d'un autre membre, jambe par jambe.
 *
 * Réservée aux abonnés Pro (le serveur renvoie 402 sinon ; on ne se contente
 * jamais de masquer côté client). Trois refus distincts arrivent ici et
 * n'appellent pas la même réaction :
 *   402 → il faut être Pro          → mur Pro + lien vers /pro
 *   403 → ce joueur masque ses coupons → message neutre, l'abonnement n'est pas en cause
 *   404 → ce joueur n'existe pas
 *
 * Refonte UX du 2026-12-07 (décisions du user) :
 *   - `PageHeader` sur la racine (le gabarit était sur le contenu : à 1280 px
 *     l'en-tête s'étirait sur toute la fenêtre) ; le titre est le nom du joueur,
 *     le sous-titre « @pseudo · niveau » ; le nom n'est plus répété à côté de
 *     l'avatar ;
 *   - « Bloquer » / « Débloquer » passe dans l'en-tête (c'était un gros bouton
 *     rouge pleine largeur) ;
 *   - le coupon le plus récent (non verrouillé) s'ouvre déplié ;
 *   - le ✓ / ✗ d'une sélection est celui du Coupon (`LegResultMark`), et chaque
 *     sélection mène à son match ; % arrondis comme sur le Coupon, en violet ;
 *   - erreur → `ErrorState` + Réessayer ; introuvable / masqué → `EmptyState`
 *     avec un lien vers la Communauté ;
 *   - ≥ 768 px : profil et forme à gauche, coupons à droite.
 *   - moins d'effet de glace (demande du user, 2026-12-07) : cartes unies
 *     (`Card tone="plain"`) au lieu du verre givré.
 */
import { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router";
import { toast } from "../toast";
import { BottomNav } from "../components/BottomNav";
import { ProLock } from "../components/ProLock";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ErrorState } from "../components/ErrorState";
import { profileApiService, ApiError } from "../services/userService";
import { useAuth } from "../context/AuthContext";
import { useBlocks } from "../context/BlockContext";
import { useI18n } from "../i18n";
import type { PlayerSummary, PublicSlip } from "../types/user";
import { outcomeKey } from "../services/slipOutcome";
import { Ban, ChevronDown, ChevronRight, EyeOff, Lock, UserX } from "lucide-react";
import { userErrorMessage } from "../services/errors";
import { Button, Card, EmptyState, PageHeader, SectionHeader } from "../ui";
import { formatChance } from "./bet/betParts";
import { LegResultMark } from "./bet/MySlipsTab";

type LoadState =
  | { kind: "loading" }
  | { kind: "ok"; summary: PlayerSummary; slips: PublicSlip[] }
  | { kind: "pro" }
  | { kind: "hidden" }
  | { kind: "missing" }
  | { kind: "error"; error: unknown };

function initials(name: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Issue d'un coupon : `void` reste neutre avec `pending` — un coupon annulé n'est pas rouge. */
const OUTCOME_TEXT = { win: "text-ok", loss: "text-danger", pending: "text-fg-2", void: "text-fg-2" } as const;
const OUTCOME_DOT  = { win: "bg-ok", loss: "bg-danger", pending: "bg-fg-3", void: "bg-fg-3" } as const;

/** L'avatar, avec repli sur les initiales si l'image ne charge pas (une seule fois : l'état ne revient pas). */
function Avatar({ url, name }: { url: string | null; name: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="w-14 h-14 rounded-2xl bg-surface-2 border border-line flex items-center justify-center text-emphasis font-bold text-fg-2 overflow-hidden shrink-0" aria-hidden>
      {url && !broken
        ? <img src={url} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} />
        : initials(name)}
    </span>
  );
}

// ─── Carte d'un coupon ────────────────────────────────────────────────────────

function SlipCard({ slip, defaultOpen = false }: { slip: PublicSlip; defaultOpen?: boolean }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(defaultOpen);

  const locale  = lang === "fr" ? "fr-CA" : "en-US";
  const pending = slip.outcome === "pending";
  const label   = t(outcomeKey(slip.outcome));
  const date = new Date(slip.placedAt).toLocaleDateString(locale, { month: "short", day: "numeric" });
  const kind = slip.isParlay ? t("player.parlayLegs", { n: String(slip.legCount) }) : t("player.single");

  // Coupon verrouillé : le serveur n'a pas envoyé les jambes. Rien à déplier —
  // on annonce l'heure de dévoilement plutôt qu'un état mort.
  if (slip.locked) {
    const unlock = slip.locksAt
      ? new Date(slip.locksAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
      : null;
    return (
      <Card tone="plain" padding="sm" className="flex items-center gap-2.5">
        <Lock size={14} className="text-fg-3 shrink-0" aria-hidden />
        <div className="flex-1 min-w-0">
          <p className="text-label font-medium text-fg">{date} · {kind}</p>
          <p className="text-caption text-fg-3">
            {unlock ? t("player.unlocksAt", { time: unlock }) : t("player.unlocksAtStart")}
          </p>
        </div>
      </Card>
    );
  }

  const legs = slip.legs ?? [];
  const panelId = `slip-${slip.id}`;

  return (
    <Card tone="plain" padding="none" className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full min-h-12 flex items-center gap-2.5 px-3.5 py-3 text-left hover:bg-surface transition-colors"
      >
        <span className={`w-2 h-2 rounded-full shrink-0 ${OUTCOME_DOT[slip.outcome]}`} aria-hidden />
        <span className="flex-1 min-w-0">
          <span className="block text-label font-medium text-fg truncate">{date} · {kind}</span>
          {slip.combinedProbability != null && (
            <span className="block text-caption text-ml tabular-nums">
              {formatChance(slip.combinedProbability)}% {t("slip.chance")}
            </span>
          )}
        </span>
        <span className={`text-caption font-bold shrink-0 ${OUTCOME_TEXT[slip.outcome]}`}>{label}</span>
        <ChevronDown size={16} aria-hidden className={`text-fg-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <ul id={panelId} className="px-3.5 pb-3 flex flex-col gap-1.5">
          {legs.length === 0 && (
            <li className="text-caption text-fg-3">{t("player.noLegDetail")}</li>
          )}
          {legs.map((leg, i) => {
            // La jambe qui a fait tomber le combiné : c'est l'information qu'on
            // cherche en ouvrant un coupon perdu, elle mérite d'être trouvée
            // sans lire toute la liste.
            const isCulprit = slip.outcome === "loss" && leg.result === "loss";
            const bet = `${leg.selection ?? leg.subjectName}${leg.line != null ? ` ${leg.line}` : ""}`;
            const row = `flex items-center gap-2 rounded-xl px-2.5 py-2 border ${
              isCulprit ? "bg-danger/10 border-danger/35" : "bg-surface-2 border-transparent"
            }`;
            const inner = (
              <>
                {/* Le même ✓ / ✗ que ses propres coupons (2026-12-07) : une
                    sélection non évaluée n'est jamais dessinée perdue. */}
                <LegResultMark result={leg.result} slipPending={pending} />
                <span className="flex-1 min-w-0">
                  <span className="block text-caption text-fg truncate">{bet}</span>
                  <span className="block text-caption text-fg-3 truncate">{leg.subjectName}</span>
                </span>
                <span className="text-caption font-bold text-ml shrink-0 tabular-nums">{formatChance(leg.probability)}%</span>
                {leg.gameId && <ChevronRight size={14} className="text-fg-3 shrink-0" aria-hidden />}
              </>
            );
            return (
              <li key={`${slip.id}-${i}`}>
                {leg.gameId ? (
                  <Link
                    to={`/stats/prediction/game/${leg.gameId}`}
                    aria-label={t("slip.openGame", { bet })}
                    className={`${row} hover:bg-line transition-colors`}
                  >
                    {inner}
                  </Link>
                ) : (
                  <div className={row}>{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ─── Forme récente, avec l'avatar ─────────────────────────────────────────────

function FormCard({ summary }: { summary: PlayerSummary }) {
  const { t, lang } = useI18n();
  const { form, overall } = summary;

  // hitRate à null = sous le plancher d'échantillon. Le serveur refuse de
  // calculer le pourcentage ; le client ne doit surtout pas le reconstituer.
  const enoughSample = form.hitRate != null;

  const sinceLabel = overall.since
    ? new Date(overall.since).toLocaleDateString(lang === "fr" ? "fr-CA" : "en-US", { month: "long", day: "numeric", year: "numeric" })
    : null;

  return (
    <Card tone="plain" className="flex items-center gap-3">
      <Avatar url={summary.avatarUrl} name={summary.displayName} />
      <div className="min-w-0">
        {enoughSample ? (
          <p className="text-body font-semibold text-fg leading-snug">
            <span className="text-emphasis font-bold tabular-nums">{form.hitRate}%</span>{" "}
            {t("player.formLine", { settled: String(form.settled) })}
          </p>
        ) : (
          <p className="text-body font-semibold text-fg leading-snug">
            {t("player.formTooFew", { settled: String(form.settled) })}
          </p>
        )}
        {overall.settled > 0 && (
          <p className="text-caption text-fg-3 mt-1">
            {overall.hitRate != null ? `${overall.hitRate}% · ` : ""}
            {t("player.overallLine", { settled: String(overall.settled) })}
            {sinceLabel ? ` ${t("player.since", { date: sinceLabel })}` : ""}
          </p>
        )}
      </div>
    </Card>
  );
}

/** Squelette inerte affiché sous le mur Pro — jamais de vraies données floutées. */
function LockedPreview() {
  return (
    <div className="flex flex-col gap-2">
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-2.5 rounded-2xl px-3.5 py-3 bg-surface">
          <span className="w-2 h-2 rounded-full bg-fg-3" />
          <div className="flex-1">
            <div className="h-2.5 w-28 bg-surface-2 rounded mb-1.5" />
            <div className="h-2 w-16 bg-surface-2 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function PlayerBetsPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const { t } = useI18n();
  const { user } = useAuth();
  const { isBlocked, block, unblock, ensureLoaded } = useBlocks();
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  // « Réessayer » rejoue le chargement sans changer de joueur.
  const [reloadKey, setReloadKey] = useState(0);

  // La liste de blocage doit être chargée pour savoir quel bouton afficher.
  useEffect(() => { ensureLoaded(); }, [ensureLoaded]);

  useEffect(() => {
    if (!userId) { setState({ kind: "missing" }); return; }

    let cancelled = false;
    setState({ kind: "loading" });

    Promise.all([
      profileApiService.getPlayerSummary(userId),
      profileApiService.getPlayerSlips(userId),
    ])
      .then(([summary, slips]) => {
        if (!cancelled) setState({ kind: "ok", summary, slips });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError) {
          if (err.status === 402) return setState({ kind: "pro" });
          if (err.status === 403) return setState({ kind: "hidden" });
          if (err.status === 404) return setState({ kind: "missing" });
        }
        setState({ kind: "error", error: err ?? new Error(t("player.errorTitle")) });
      });

    return () => { cancelled = true; };
  }, [userId, reloadKey]);

  const title =
    state.kind === "ok" ? state.summary.displayName : t("player.title");

  // Retour : la page d'avant, ou la Communauté si la page a été ouverte
  // directement (lien partagé) — `navigate(-1)` faisait sortir de l'app.
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate("/league");
  };

  // ── Bloquer depuis la page joueur ────────────────────────────────────────
  // Deuxième porte après la fiche de compte : on arrive souvent ici par un lien
  // ou un partage, sans passer par le chat, et il faut pouvoir agir sur place.
  //
  // Réservé à l'état `ok` : le blocage optimiste a besoin du pseudo et de
  // l'avatar pour dessiner la ligne dans les Réglages, et un profil masqué ou
  // verrouillé par le mur Pro ne les fournit pas.
  const isSelf = !!user && !!userId && user.id.toLowerCase() === userId.toLowerCase();
  const blocked = isBlocked(userId);

  async function handleBlock() {
    if (state.kind !== "ok") return;
    setConfirmBlock(false);
    setBlocking(true);
    try {
      await block({
        id: state.summary.userId,
        username: state.summary.username,
        displayName: state.summary.displayName,
        avatar: state.summary.avatar,
        avatarUrl: state.summary.avatarUrl,
      });
      toast.success(t("block.done", { name: state.summary.displayName }));
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("block.failed")));
    } finally { setBlocking(false); }
  }

  async function handleUnblock() {
    if (!userId) return;
    setBlocking(true);
    try {
      await unblock(userId);
      toast.success(t("block.unblockDone", { name: title }));
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("block.unblockFailed")));
    } finally { setBlocking(false); }
  }

  const backToLeague = <Button variant="secondary" size="sm" to="/league">{t("nav.league")}</Button>;
  // Le coupon ouvert d'emblée : le plus récent qui n'est pas verrouillé.
  const firstOpen = state.kind === "ok" ? state.slips.findIndex((s) => !s.locked) : -1;

  return (
    <div className="flex flex-col min-h-screen bg-page pb-[calc(6rem+env(safe-area-inset-bottom,0px))] max-w-[430px] md:max-w-5xl mx-auto w-full">
      <PageHeader
        title={title}
        subtitle={state.kind === "ok"
          ? `@${state.summary.username}${state.summary.tier ? ` · ${state.summary.tier}` : ""}`
          : undefined}
        back={{ label: t("common.back"), onClick: goBack }}
        actions={state.kind === "ok" && !isSelf ? (
          blocked ? (
            <Button variant="secondary" size="sm" loading={blocking} onClick={handleUnblock}>
              {t("blocked.unblock")}
            </Button>
          ) : (
            <Button variant="destructive" size="sm" icon={<Ban size={14} aria-hidden />} loading={blocking} onClick={() => setConfirmBlock(true)}>
              {t("player.block")}
            </Button>
          )
        ) : undefined}
      />

      <main className="flex-1 px-4 pt-2">
        {state.kind === "loading" && (
          <div className="flex flex-col gap-2" aria-busy="true">
            <div className="h-20 rounded-2xl bg-surface animate-pulse" />
            {[1, 2, 3].map((i) => <div key={i} className="h-14 rounded-2xl bg-surface animate-pulse" />)}
          </div>
        )}

        {state.kind === "pro" && (
          <ProLock locked title={t("player.proTitle")} description={t("player.proDesc")}>
            <LockedPreview />
          </ProLock>
        )}

        {state.kind === "hidden" && (
          <EmptyState
            icon={<EyeOff size={24} />}
            message={<><span className="block font-bold text-fg">{t("player.hiddenTitle")}</span>{t("player.hiddenDesc")}</>}
            action={backToLeague}
          />
        )}

        {state.kind === "missing" && (
          <EmptyState icon={<UserX size={24} />} message={t("player.notFound")} action={backToLeague} />
        )}

        {state.kind === "error" && (
          <ErrorState error={state.error} title={t("player.errorTitle")} onRetry={() => setReloadKey((k) => k + 1)} />
        )}

        {state.kind === "ok" && (
          /* Ordinateur : le joueur à gauche, ses coupons à droite (2026-12-07). */
          <div className="flex flex-col gap-4 md:grid md:grid-cols-5 md:gap-6 md:items-start">
            <div className="md:col-span-2 md:sticky md:top-24">
              <FormCard summary={state.summary} />
            </div>
            <section className="md:col-span-3">
              <SectionHeader title={t("player.slipsTitle")} count={state.slips.length} />
              {state.slips.length === 0 ? (
                // Un joueur actif mais sans coupon depuis la coupure n'est PAS un
                // joueur qui se cache : les deux situations n'appellent pas la
                // même réaction, elles ne partagent donc pas le même écran.
                <EmptyState compact message={t("player.noSlipsYet")} />
              ) : (
                <div className="flex flex-col gap-2">
                  {state.slips.map((s, i) => <SlipCard key={s.id} slip={s} defaultOpen={i === firstOpen} />)}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={confirmBlock}
        title={t("block.title", { name: title })}
        description={t("block.description")}
        confirmLabel={t("block.confirm")}
        onConfirm={handleBlock}
        onCancel={() => setConfirmBlock(false)}
      />

      <BottomNav />
    </div>
  );
}
