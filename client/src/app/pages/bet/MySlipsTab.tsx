/**
 * MySlipsTab.tsx
 *
 * Extrait de BetBuilderPage.tsx le 2026-08-10.
 *
 * Refonte UX du 2026-12-07 (décisions du user) :
 *   - « Envoyer en salle » et « Partager » deviennent des icônes nommées
 *     (`IconButton`) ; « Annuler le pari » reste en texte ;
 *   - la phrase « Réglé automatiquement… » est dite UNE fois sous « En cours »,
 *     plus sur chaque coupon ; le libellé « ARAKICE » du pied est retiré (reste
 *     de l'ancienne capture DOM — l'image partagée est dessinée et garde sa
 *     marque, voir `slipShareCanvas.ts`) ;
 *   - la feuille « Envoyer en salle » passe par `ui/Dialog` (portail) : rendue
 *     dans la carte, elle s'ouvrait DANS la carte (le `backdrop-filter` de
 *     `.icy-card` piège `position: fixed`) ;
 *   - chaque sélection est un LIEN vers son match (était un bouton +
 *     `navigate`) ; dates dans la langue de l'interface (étaient en anglais) ;
 *   - le bilan de « Vérifier les résultats » est un toast (il passait par un
 *     bandeau d'erreur détourné, préfixe `TIER_UP:`).
 */

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Lock, Share2, Clock, History, Trophy, AlertCircle, RefreshCw, MessageSquare, X, Check, Minus, ChevronRight } from "lucide-react";
import { profileApiService } from "../../services/userService";
import type { ChatRoom } from "../../types/user";
import { getMySlips, settleMySlips, cancelSlip } from "../../services/slipApiService";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ErrorState } from "../../components/ErrorState";
import type { BetSlip } from "../../services/slipApiService";
import { shareImageBlob, ShareUnavailableError } from "../../services/shareImage";
import { renderSlipShareCard } from "../../services/slipShareCanvas";
import type { SlipShareLabels } from "../../services/slipShareCanvas";
import { bookParlayPrice, formatChance } from "./betParts";
import { useOddsFormat } from "../../context/OddsFormatContext";
import { useI18n } from "../../i18n";
import { outcomeKey } from "../../services/slipOutcome";
import { toast } from "../../toast";
import { userErrorMessage } from "../../services/errors";
import { Button, Card, Dialog, EmptyState, IconButton, SectionHeader, Spinner } from "../../ui";


// ─── Textes de l'image de partage ─────────────────────────────────────────────

/**
 * `slipShareCanvas` ne traduit rien : c'est un module de dessin, sans React ni
 * `useI18n` (et `translate` n'est pas exporté). Les textes de l'image sont donc
 * composés ici, là où le hook existe, et passés au rendu.
 */
function shareLabels(
  slip: BetSlip,
  { t, lang }: Pick<ReturnType<typeof useI18n>, "t" | "lang">,
  fmtOdds: (decimal: number) => string,
): SlipShareLabels {
  const settled = slip.outcome !== "pending";
  const when    = new Date(settled && slip.resolvedAt ? slip.resolvedAt : slip.placedAt);
  const date    = when.toLocaleDateString(lang === "fr" ? "fr-CA" : "en-US", { month: "long", day: "numeric" });
  const n       = Array.isArray(slip.legs) ? slip.legs.length : 0;
  // Cote du LIVRE figée au verrouillage (`bookPrice`, depuis le 2026-09-30).
  // Les anciens coupons n'ont que la cote du modèle : pas de cote affichée
  // plutôt qu'une cote de modèle présentée comme celle du livre.
  const legsArr = Array.isArray(slip.legs) ? slip.legs : [];
  const price   = bookParlayPrice(legsArr as { gameId?: string; bookPrice?: number }[]);
  const odds    = price != null ? fmtOdds(price) : null;

  return {
    dateLine:   t(settled ? "share.settledOn" : "share.lockedOn", { date }),
    combined:   t("share.combined"),
    summary:    odds != null
      ? t(n === 1 ? "share.summaryOne" : "share.summary", { n, odds })
      : t(n === 1 ? "share.summaryOneNoOdds" : "share.summaryNoOdds", { n }),
    // L'issue est un mot, pas une couleur d'anneau : l'anneau garde l'échelle
    // de probabilité, y compris sur un coupon gagné à 27 %.
    // Trois issues possibles une fois réglé, pas deux : un coupon `void`
    // affiché « PERDU » accuserait le joueur d'avoir raté un pari que le
    // serveur n'a jamais jugé.
    outcome:    settled ? t(outcomeKey(slip.outcome)).toLocaleUpperCase(lang) : null,
    xp:         slip.xpAwarded > 0 ? `+${slip.xpAwarded} XP` : null,
    disclaimer: t("share.disclaimer"),
    moreLegs:   (k: number) => t("share.moreLegs", { n: k }),
  };
}

// ─── Envoyer un coupon dans une salle ─────────────────────────────────────────

/**
 * Choisir la salle, puis envoyer — sans passer par l'écran du salon.
 *
 * ⚠️ Le message ne transporte que le `slipId` : c'est le SERVEUR qui reconstruit
 * la carte depuis `bet_slips`, en filtrant sur le propriétaire (voir migration
 * 036). Deux conséquences à ne pas défaire :
 *   - on ne peut envoyer que SON coupon, et personne ne peut fabriquer une
 *     carte de toutes pièces depuis le client ;
 *   - ce chemin ne touche pas `show_slips`. Envoyer un coupon dans une salle ne
 *     le rend PAS visible sur la page joueur, et avoir masqué sa page joueur
 *     n'empêche pas de l'envoyer.
 */
function ShareToRoomSheet({ slip, onClose }: { slip: BetSlip; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<ChatRoom[] | null>(null);
  const [sending, setSending] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    profileApiService.getChatRooms()
      .then((r) => { if (alive) setRooms(r.filter((room) => room.isMember !== false)); })
      .catch(() => { if (alive) setRooms([]); });
    return () => { alive = false; };
  }, []);

  async function send(room: ChatRoom) {
    setSending(room.id);
    try {
      await profileApiService.sendMessage(room.id, {
        // Le texte reste MODÉRÉ et obligatoire côté serveur : la carte ne
        // remplace pas le message, elle l'accompagne.
        text:   t("slip.shareRoomMessage", {
          n:   slip.legCount,
          pct: slip.combinedProbability != null ? `${formatChance(slip.combinedProbability)}%` : "—",
        }),
        slipId: slip.id,
      });
      onClose();
      // Un bouton de toast ne peut pas être un lien : `navigate` après l'action.
      toast.success(t("slip.sharedToRoom", { room: room.name }), {
        action: { label: t("slip.openRoom"), onClick: () => navigate("/league") },
      });
    } catch (err: any) {
      toast.error(userErrorMessage(err, t("slip.shareRoomFailed")));
    } finally {
      setSending(null);
    }
  }

  return (
    <Dialog open placement="bottom" title={t("slip.pickRoom")} closeLabel={t("common.close")} onClose={onClose}>
      {rooms === null ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {[1, 2, 3].map((i) => <div key={i} className="h-12 icy-tile rounded-xl animate-pulse" />)}
        </div>
      ) : rooms.length === 0 ? (
        <EmptyState compact message={t("slip.noRooms")} />
      ) : (
        <div className="flex flex-col gap-1.5 max-h-[46vh] overflow-y-auto">
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => { void send(room); }}
              disabled={sending !== null}
              className="min-h-12 flex items-center gap-3 px-3 py-2.5 rounded-xl icy-tile text-left active:scale-[0.98] transition-transform disabled:opacity-50"
            >
              <span className="text-title shrink-0" aria-hidden>{room.icon}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-label font-medium text-fg truncate">{room.name}</span>
                <span className="block text-caption text-fg-3">{t("slip.roomMembers", { n: room.memberCount })}</span>
              </span>
              {sending === room.id && <Spinner className="text-fg-2" />}
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}

// ─── Issue d'une sélection ────────────────────────────────────────────────────

/**
 * Le ✓ / ✗ posé à côté d'UNE sélection.
 *
 * Il apparaît aussi sur un pari EN COURS : le serveur décide chaque sélection
 * au fur et à mesure que son match se termine et conserve le résultat sans
 * régler le ticket (`settlement.service.ts`). Un parlay de trois matchs dont
 * deux sont joués se lit donc ligne par ligne, au lieu de trois lignes
 * identiques jusqu'au dernier coup de sifflet.
 *
 * La pastille garde sa place même sans résultat — un cercle vide plutôt que
 * rien — sinon les lignes se décalent latéralement dès qu'un match se termine.
 *
 * Exporté le 2026-12-07 : la page d'un autre parieur (`PlayerBetsPage`) dessine
 * ses sélections avec la même pastille (elle avait sa copie, avec une horloge).
 */
const MARK = "w-4 h-4 rounded-full flex items-center justify-center shrink-0";
export function LegResultMark({ result, slipPending }: { result?: string; slipPending: boolean }) {
  const { t } = useI18n();
  const mark = (label: string, cls: string, icon?: ReactNode) => (
    <span title={label} aria-label={label} role="img" className={`${MARK} ${cls}`}>{icon}</span>
  );
  if (result === "win") return mark(t("slip.legWon"), "bg-ok/15 border border-ok/45 text-ok", <Check size={10} strokeWidth={3} />);
  if (result === "loss") return mark(t("slip.legLost"), "bg-danger/15 border border-danger/45 text-danger", <X size={10} strokeWidth={3} />);
  if (result === "void") return mark(t("slip.legVoid"), "bg-surface border border-line-strong text-fg-3", <Minus size={10} strokeWidth={3} />);
  // Sans résultat, deux situations différentes — et les confondre ferait passer
  // une sélection jamais jugée pour une sélection encore en jeu :
  //   · pari en cours  → cercle vide, « pas encore décidée » ;
  //   · pari déjà réglé → tiret, « non évaluée » (marché sans règle de
  //     règlement, ou ticket antérieur à la conservation du détail).
  if (!slipPending) return mark(t("slip.legUnknown"), "bg-surface text-fg-3", <Minus size={10} strokeWidth={3} />);
  return mark(t("slip.legPending"), "border border-dashed border-line-strong");
}

// ─── Lignes d'une sélection ───────────────────────────────────────────────────

/**
 * Ce que la carte écrit pour une sélection : une ligne forte, une ligne pâle.
 *
 * Pari de match ou d'équipe : le sujet (« MTL vs TOR »), puis la sélection.
 * Pari JOUEUR : le sujet n'est plus que l'équipe du joueur (« MTL ») — la
 * ligne forte est alors ce qui a été parié, l'équipe passe dessous.
 *
 * Les coupons placés avant ce changement portent l'identifiant NHL du joueur
 * comme sujet (« 8478402 ») et un logo introuvable construit à partir de lui.
 * Ils sont en base, on ne les réécrit pas : le code est simplement tu, et le
 * logo masqué (voir `isPlayerIdLogo`).
 */
const PLAYER_ID = /^\d{5,}$/;
const TEAM_ONLY = /^[A-Za-z]{2,3}$/;

function legLines(leg: { subjectName?: string; selection?: string; marketType?: string }): {
  primary: string;
  secondary: string | null;
} {
  const name = (leg.subjectName ?? "").trim();
  const bet  = leg.selection ?? leg.marketType ?? "";
  if (!name || PLAYER_ID.test(name)) return { primary: bet, secondary: null };
  if (TEAM_ONLY.test(name))          return { primary: bet, secondary: name.toUpperCase() };
  return { primary: name, secondary: bet };
}

/** Logo NHL fabriqué à partir d'un identifiant de joueur (anciens coupons). */
const isPlayerIdLogo = (url: string) => /\/\d{5,}_light\.svg$/.test(url);

// ─── Slip card (My Slips) ─────────────────────────────────────────────────────

function SlipCard({ slip, onCancel }: { slip: BetSlip; onCancel?: () => void }) {
  const { t, lang } = useI18n();
  const { odds } = useOddsFormat();
  const [sharing, setSharing] = useState(false);
  const [roomPicker, setRoomPicker] = useState(false);

  async function handleShare() {
    setSharing(true);
    try {
      // L'image est DESSINÉE, pas capturée : elle ne dépend donc plus de ce que
      // cette carte-ci affiche, ni d'un logo tiers qui refuserait le CORS.
      const png = await renderSlipShareCard(slip, shareLabels(slip, { t, lang }, odds));
      await shareImageBlob(png, `arakice-slip-${slip.id}.png`, "ArakIce");
    } catch (err) {
      // Avant : un `console.warn` seul — indiscernable d'un bouton mort.
      console.warn("[Share] failed:", err);
      toast.error(
        err instanceof ShareUnavailableError
          ? t("slip.shareUnavailable")
          : t("slip.shareFailed"),
      );
    } finally {
      setSharing(false);
    }
  }

  const isPending = slip.outcome === "pending";
  const isWin = slip.outcome === "win";
  const isVoid = slip.outcome === "void";
  // Dans la langue de l'interface (2026-12-07 : « Dec 7, 2026 » même en français).
  const locale = lang === "fr" ? "fr-CA" : "en-US";
  const placed = new Date(slip.placedAt);
  const date = placed.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
  const time = placed.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });

  // Un coupon annulé se lit comme « en attente » : gris, neutre, sans anneau
  // de couleur. C'est un non-événement, pas une défaite.
  const isNeutral    = isPending || isVoid;
  const outcomeCls   = isNeutral ? "bg-surface border-line text-fg-2" : isWin ? "bg-ok/10 border-ok/25 text-ok" : "bg-danger/10 border-danger/25 text-danger";
  const outcomeLabel = t(outcomeKey(slip.outcome));
  const OutcomeIcon  = isNeutral ? Clock : isWin ? Trophy : AlertCircle;

  return (
    <Card padding="none" className={`overflow-hidden ${isNeutral ? "" : isWin ? "ring-1 ring-ok/40" : "ring-1 ring-danger/40"}`}>
      {/* En-tête : issue, type, date, % combiné */}
      <div className="flex items-start justify-between gap-2 px-4 pt-3 pb-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-caption font-bold ${outcomeCls}`}>
            <OutcomeIcon size={12} aria-hidden />
            {outcomeLabel}
          </span>
          {slip.isParlay
            ? <span className="text-caption font-medium px-2 py-0.5 rounded-full bg-surface-2 border border-line text-fg-2">{t("player.parlayLegs", { n: String(slip.legCount) })}</span>
            : <span className="text-caption text-fg-3">{t("player.single")}</span>}
        </div>
        <div className="text-right shrink-0">
          <p className="text-caption text-fg-3">{date} · {time}</p>
          {slip.combinedProbability != null && (
            <p className="text-title font-bold text-ml tabular-nums">
              {formatChance(slip.combinedProbability)}% <span className="text-caption font-medium">{t("slip.chance")}</span>
            </p>
          )}
        </div>
      </div>

      {/* Sélections */}
      <ul className="px-4 pb-3 flex flex-col">
        {(slip.legs as any[]).map((leg, i) => {
          const lines = legLines(leg);
          // Toucher une sélection ouvre SON match (demande du user,
          // 2026-10-06) — un LIEN depuis le 2026-12-07. `gameId` est
          // l'identifiant NHL, le même que la route de prédiction. Les très
          // vieux coupons sans `gameId` restent des lignes inertes plutôt
          // qu'un lien vers une page introuvable.
          const gameId = leg.gameId ? String(leg.gameId) : null;
          const inner = (
            <>
              {leg.subjectLogo?.startsWith("http") && !isPlayerIdLogo(leg.subjectLogo)
                ? <img src={leg.subjectLogo} alt="" className="w-5 h-5 object-contain shrink-0" />
                : leg.subjectLogo?.startsWith("http")
                  // Ancien coupon joueur : on garde la place du logo pour que
                  // les lignes restent alignées, sans image cassée.
                  ? <span className="w-5 h-5 shrink-0" />
                  : <span className="w-5 h-5 rounded-full bg-surface shrink-0" />}
              <span className="flex-1 min-w-0">
                <span className="block text-caption font-medium text-fg truncate">{lines.primary}</span>
                {lines.secondary && <span className="block text-caption text-fg-3 truncate">{lines.secondary}</span>}
              </span>
              <span className="text-caption font-bold text-ml shrink-0 tabular-nums">
                {formatChance(leg.probability)}% <span className="font-medium">{t("slip.chance")}</span>
              </span>
              <LegResultMark result={leg.result} slipPending={isPending} />
              {gameId && <ChevronRight size={14} className="text-fg-3 shrink-0" aria-hidden />}
            </>
          );
          const row = "flex items-center gap-2 py-1.5";
          return (
            <li key={i} className="border-t border-line first:border-0">
              {gameId ? (
                <Link
                  to={`/stats/prediction/game/${gameId}`}
                  aria-label={t("slip.openGame", { bet: lines.primary })}
                  className={`${row} rounded-lg -mx-1 px-1 hover:bg-surface active:bg-surface transition-colors`}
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

      {/* XP gagnés / perdus */}
      {slip.xpAwarded > 0 && (
        <p className="mx-4 mb-3 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-warn/10 border border-warn/20 text-warn text-caption font-bold">
          <Trophy size={12} aria-hidden /> +{slip.xpAwarded} {t("slip.xpEarned")}
        </p>
      )}
      {slip.xpAwarded < 0 && (
        <p className="mx-4 mb-3 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-danger/10 border border-danger/20 text-danger text-caption font-bold">
          <AlertCircle size={12} aria-hidden /> {slip.xpAwarded} XP
        </p>
      )}

      {/* Pied : Annuler (en cours seulement ; le serveur refuse une fois le
          premier match commencé, `cancelSlip`) — Envoyer en salle, Partager.
          Icônes nommées (décision du user, 2026-12-07) ; `gap-3` : deux
          `IconButton` (tap-44) collés se marcheraient dessus. */}
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-t border-line">
        {isPending && onCancel ? (
          <Button variant="destructive" size="sm" icon={<X size={14} aria-hidden />} onClick={onCancel}>
            {t("slip.cancel")}
          </Button>
        ) : <span />}
        <div className="flex items-center gap-3">
          <IconButton label={t("slip.shareToRoom")} icon={<MessageSquare size={16} />} onClick={() => setRoomPicker(true)} />
          <IconButton
            label={t("slip.sharePhoto")}
            icon={sharing ? <Spinner /> : <Share2 size={16} />}
            disabled={sharing}
            onClick={() => { void handleShare(); }}
          />
        </div>
      </div>

      {roomPicker && <ShareToRoomSheet slip={slip} onClose={() => setRoomPicker(false)} />}
    </Card>
  );
}

// ─── My Slips tab ─────────────────────────────────────────────────────────────

export function MySlipsTab({
  user,
  onPendingCount,
}: {
  user: any;
  /** Remonte le nombre de coupons en cours à la page (pastille de l'onglet). */
  onPendingCount?: (n: number) => void;
}) {
  const { t } = useI18n();
  const [slips, setSlips] = useState<BetSlip[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  /** L'échec du CHARGEMENT : remplace la liste (`ErrorState` + Réessayer). */
  const [loadError, setLoadError] = useState<unknown>(null);
  // L'historique est replié par défaut : jusqu'à 100 coupons réglés
  // repoussaient les paris en cours hors de l'écran. Le titre garde le
  // compte visible, pour qu'on sache ce qu'il y a derrière sans l'ouvrir.
  const [historyOpen, setHistoryOpen] = useState(false);
  // Pari dont l'annulation attend confirmation.
  const [cancelTarget, setCancelTarget] = useState<BetSlip | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getMySlips(100);
      setSlips(data);
      onPendingCount?.(data.filter((s) => s.outcome === "pending").length);
    } catch (err: any) {
      setLoadError(err ?? new Error(t("slip.loadFailed")));
    } finally {
      setLoading(false);
    }
    // `user?.id` et non `user` : AuthContext remplace l'objet quand le profil
    // arrive, ce qui rechargeait les 100 coupons une seconde fois.
  }, [user?.id]);

  useEffect(() => { load(); }, [load]);

  // Demande au serveur de régler les paris en cours. Le bilan est un toast
  // (2026-12-07) : il passait par le bandeau d'ERREUR, préfixé `TIER_UP:`.
  async function handleCheckResults() {
    setResolving(true);
    try {
      const summary = await settleMySlips();
      if (summary.settled > 0) {
        toast.success(t("slip.settledSummary", { n: String(summary.settled), w: String(summary.wins), l: String(summary.losses) }));
      } else {
        toast.info(t("slip.noFinished"));
      }
      // Rechargement INCONDITIONNEL : même sans ticket réglé, la passe vient
      // peut-être de décider une sélection d'un pari en cours (le ✓ ligne par
      // ligne).
      await load();
    } catch (err: any) {
      toast.error(userErrorMessage(err, t("slip.checkFailed")));
    } finally {
      setResolving(false);
    }
  }

  async function confirmCancel() {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      await cancelSlip(cancelTarget.id);
      toast.success(t("slip.cancelled"));
      setCancelTarget(null);
      await load();
    } catch (err: any) {
      toast.error(err?.code === "GAME_STARTED" ? t("slip.cancelStarted") : t("slip.cancelFailed"));
      setCancelTarget(null);
      // Le pari a peut-être été réglé entre-temps : montrer l'état réel.
      await load();
    } finally {
      setCancelling(false);
    }
  }

  if (!user) {
    return (
      <EmptyState
        icon={<Lock size={24} />}
        message={<><span className="block font-bold text-fg">{t("slip.signin")}</span>{t("slip.signinHint")}</>}
      />
    );
  }

  const pending = slips.filter((s) => s.outcome === "pending");
  const resolved = slips.filter((s) => s.outcome !== "pending");

  // `pb-32` retiré (2026-12-07) : la page réserve déjà 112 px sous l'onglet,
  // les deux s'additionnaient (~240 px de vide en bas).
  return (
    <div className="flex flex-col gap-5 pt-1">
      {loading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 icy-tile rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : loadError ? (
        <ErrorState error={loadError} onRetry={() => { void load(); }} />
      ) : slips.length === 0 ? (
        <EmptyState
          icon={<History size={24} />}
          message={<><span className="block font-bold text-fg">{t("slip.noSlips")}</span>{t("slip.noSlipsHint")}</>}
        />
      ) : (
        <>
          {/* En cours */}
          {pending.length > 0 && (
            <section>
              <SectionHeader
                title={t("slip.active")}
                count={pending.length}
                description={t("slip.autoSettle")}
                actions={
                  <Button variant="secondary" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={resolving} onClick={() => { void handleCheckResults(); }}>
                    {t("slip.checkResults")}
                  </Button>
                }
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {pending.map((s) => (
                  <SlipCard key={s.id} slip={s} onCancel={() => setCancelTarget(s)} />
                ))}
              </div>
            </section>
          )}

          {/* Historique */}
          {resolved.length > 0 && (
            <section>
              <SectionHeader
                title={t("slip.history")}
                icon={<History size={14} aria-hidden />}
                count={resolved.length}
                collapsible={{ collapsed: !historyOpen, onToggle: () => setHistoryOpen((o) => !o), showLabel: t("home.show"), hideLabel: t("home.hide") }}
              />
              {historyOpen && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {resolved.map((s) => (
                    <SlipCard key={s.id} slip={s} />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title={t("slip.cancelTitle")}
        description={t("slip.cancelBody")}
        confirmLabel={cancelling ? "…" : t("slip.cancelConfirm")}
        cancelLabel={t("slip.cancelKeep")}
        destructive
        onConfirm={() => { void confirmCancel(); }}
        onCancel={() => { if (!cancelling) setCancelTarget(null); }}
      />
    </div>
  );
}
