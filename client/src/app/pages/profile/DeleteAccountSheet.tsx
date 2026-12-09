/**
 * DeleteAccountSheet — suppression de compte depuis l'app (Guideline 5.1.1(v)).
 *
 * Deux étapes : l'avertissement, puis la reconfirmation. L'étape 2 ne s'ouvre
 * qu'après la réponse du serveur, qui décide de la méthode : mot de passe, ou
 * code par courriel pour un compte Google (qui n'a pas de mot de passe). Le
 * client ne devine pas — il ne sait pas quel type de compte il a en main.
 *
 * 2026-12-09 (refonte du Profil) : `ui/Dialog` (portail, Échap, focus gardé —
 * c'était un `fixed` maison), boutons `ui/Button`, tokens. Échap et le fond ne
 * ferment pas pendant un envoi (`close` l'ignore quand `busy`).
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "../../toast";
import { useAuth } from "../../context/AuthContext";
import { useSubscription } from "../../context/SubscriptionContext";
import { tokenStore } from "../../services/tokenStore";
import { accountApiService, ApiError, type ReauthMethod } from "../../services/userService";
import { useI18n } from "../../i18n";
import { userErrorMessage } from "../../services/errors";
import { Button, Dialog } from "../../ui";

export function DeleteAccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { logout } = useAuth();
  const { isPro, status: subStatus } = useSubscription();
  const navigate = useNavigate();
  const [method, setMethod] = useState<ReauthMethod | null>(null);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function close() {
    if (busy) return;
    setMethod(null);
    setSecret("");
    setError(null);
    onClose();
  }

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const r = await accountApiService.startDeletion();
      setMethod(r.method);
    } catch (e: any) {
      setError(userErrorMessage(e, t("account.deleteFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!method || !secret.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await accountApiService.deleteAccount(method === "password" ? { password: secret } : { code: secret.trim() });
    } catch (e: any) {
      setBusy(false);
      if (e instanceof ApiError && e.code === "REAUTH_FAILED") setError(t("account.wrongPassword"));
      else if (e instanceof ApiError && e.status === 400) setError(t("account.wrongCode"));
      // 502 (Stripe) et le reste : le message serveur dit déjà que rien n'a été supprimé.
      else setError(e instanceof ApiError && e.status < 500 ? t("account.deleteFailed") : (userErrorMessage(e, t("account.deleteFailed"))));
      return;
    }
    // Le compte n'existe plus : ses jetons non plus. `logout` peut échouer sur
    // un jeton déjà effacé — la session locale doit tomber quand même.
    try { await logout(); } catch { await tokenStore.clear(); }
    toast.success(t("account.deleted"));
    navigate("/", { replace: true });
  }

  const fieldCls =
    "w-full rounded-xl bg-surface border border-line-strong px-3 py-2.5 text-body text-fg outline-none placeholder:text-fg-3 focus:border-danger/60 transition-colors";

  return (
    <Dialog open placement="bottom" title={t("account.deleteTitle")} closeLabel={t("common.close")} onClose={close}>
      <p className="text-body text-fg-2 mb-2">{t("account.deleteWhat")}</p>
      {isPro && (
        <p className="text-body text-fg-2 mb-2">
          {/* Un abonnement Apple ne s'annule pas avec le compte (APPLE_PLAN 6.4) :
              le serveur n'a aucun moyen de l'arrêter. */}
          {t(subStatus?.source === "apple" ? "account.deleteSubApple" : "account.deleteSub")}
        </p>
      )}

      {method && (
        <form
          className="flex flex-col gap-2 mt-3"
          onSubmit={(e) => { e.preventDefault(); void confirm(); }}
        >
          <label className="text-label font-semibold text-fg-2" htmlFor="delete-account-secret">
            {method === "password" ? t("account.passwordPrompt") : t("account.codePrompt")}
          </label>
          <input
            id="delete-account-secret"
            data-autofocus
            autoFocus
            className={fieldCls}
            type={method === "password" ? "password" : "text"}
            inputMode={method === "code" ? "numeric" : undefined}
            autoComplete={method === "password" ? "current-password" : "one-time-code"}
            maxLength={method === "code" ? 6 : undefined}
            placeholder={method === "password" ? t("account.password") : t("account.code")}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </form>
      )}

      {error && <p className="text-label text-danger mt-2" role="alert">{error}</p>}

      <div className="flex gap-2 mt-5">
        <Button variant="tertiary" onClick={close} disabled={busy} className="flex-1">
          {t("common.cancel")}
        </Button>
        <Button
          variant="destructive"
          onClick={method ? confirm : start}
          disabled={!!method && !secret.trim()}
          loading={busy}
          className="flex-1"
        >
          {method ? (busy ? t("account.deleting") : t("account.deleteForever")) : t("account.deleteContinue")}
        </Button>
      </div>
    </Dialog>
  );
}
