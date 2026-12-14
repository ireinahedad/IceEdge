-- 057_onboarding.sql
-- Introduction des nouveaux comptes (onboarding, 2026-12-14).
--
-- `onboarding_completed_at` : NULL = le compte n'a pas encore vu (ni passé)
-- l'introduction ; une date = c'est fait, elle ne réapparaît plus, sur aucun
-- appareil. Le client ne l'affiche QUE pour une valeur NULL explicite.
--
-- Les comptes qui existent au moment de la migration ne doivent PAS la voir
-- (exigence du user) : on les marque tous comme « déjà faits », à leur date de
-- création. Le ledger `schema_migrations` garantit que cet UPDATE ne tourne
-- qu'une fois : les comptes créés ensuite gardent NULL.
--
-- ⚠️ ORDRE DE DÉPLOIEMENT : cette migration AVANT le serveur. `GET /api/users/me`
-- lit la colonne ; sans elle, la requête échoue (500) et le profil ne charge plus.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

UPDATE users
   SET onboarding_completed_at = created_at
 WHERE onboarding_completed_at IS NULL;
