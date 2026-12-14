import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useAuth } from "../../context/AuthContext";
import { profileApiService } from "../../services/userService";
import { trackEvent } from "../../analytics";
import { isDoneLocally, markDoneLocally } from "./onboardingStore";

/**
 * Portier de l'introduction des nouveaux comptes (2026-12-14).
 *
 * Monté UNE fois, dans `RootLayout` (routes.tsx). Il ne rend rien, sauf pour
 * un compte dont le profil dit explicitement `onboarding_completed_at: null` —
 * c'est-à-dire un compte créé APRÈS la migration 057. Les comptes existants
 * ont été marqués « vus » par la migration ; un serveur qui n'envoie pas encore
 * le champ (`undefined`) ne déclenche rien non plus : dans le doute, on ne
 * montre pas.
 *
 * Le parcours lui-même (`OnboardingFlow`) est en lazy : un compte qui l'a déjà
 * vu — presque tout le monde — n'en télécharge jamais le code.
 *
 * Pages où il ne s'ouvre pas : la connexion (elle redirige juste après), les
 * pages légales et le support (on doit pouvoir les lire), /pro (quelqu'un qui
 * s'inscrit depuis l'offre veut l'offre), et les outils /dev.
 */
const OnboardingFlow = lazy(() => import("./OnboardingFlow").then((m) => ({ default: m.OnboardingFlow })));

const NOT_ON = /^\/(login|auth|terms|privacy|support|pro|dev)(\/|$)/;

export type OnboardingEnd = "complete" | "skip" | "pro";

export function OnboardingGate() {
  const { user, updateUser } = useAuth();
  const { pathname } = useLocation();
  // Fermé pendant cette session : le temps que le profil se mette à jour, il
  // ne doit pas se rouvrir sur un rendu intermédiaire.
  const [closed, setClosed] = useState(false);

  const userId = user?.id;
  const pending = user?.onboarding_completed_at === null;
  const doneHere = userId ? isDoneLocally(userId) : false;

  // Fini sur cet appareil mais le serveur ne l'a pas su (appel perdu hors
  // ligne) : on le lui redit, en silence.
  useEffect(() => {
    if (!userId || !pending || !doneHere) return;
    profileApiService.completeOnboarding()
      .then(() => updateUser({ onboarding_completed_at: new Date().toISOString() }))
      .catch(() => { /* on réessaiera au prochain chargement */ });
  }, [userId, pending, doneHere, updateUser]);

  const finish = useCallback((how: OnboardingEnd) => {
    if (!userId) return;
    trackEvent(how === "complete" ? "onboarding_complete" : how === "skip" ? "onboarding_skip" : "onboarding_pro_click");
    // Local d'abord : même hors ligne, l'introduction ne revient pas.
    markDoneLocally(userId);
    setClosed(true);
    updateUser({ onboarding_completed_at: new Date().toISOString() });
    profileApiService.completeOnboarding().catch(() => { /* rattrapé par l'effet ci-dessus */ });
  }, [userId, updateUser]);

  if (!user || !pending || doneHere || closed || NOT_ON.test(pathname)) return null;
  return (
    <Suspense fallback={null}>
      <OnboardingFlow userId={user.id} onFinish={finish} />
    </Suspense>
  );
}
