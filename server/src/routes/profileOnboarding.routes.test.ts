import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * `POST /api/users/me/onboarding` — l'introduction des nouveaux comptes a été
 * vue (2026-12-14). L'identité vient du JETON, jamais du corps : un appelant
 * ne peut marquer que son propre compte.
 */

const mockAuth = { verifyAccessToken: vi.fn() };
const mockProfile = { completeOnboarding: vi.fn() };

vi.mock('../services/auth.service', () => mockAuth);
vi.mock('../services/profile.service', () => mockProfile);
vi.mock('../services/avatarStorage', () => ({ uploadAvatar: vi.fn(), deleteAvatarByUrl: vi.fn() }));
vi.mock('../services/subscription.service', () => ({ isPro: vi.fn() }));
// Le middleware d'authentification note l'activité du jour en base : hors sujet ici.
vi.mock('../services/growth.service', () => ({ touchActivity: vi.fn() }));

async function app() {
  const { default: routes } = await import('./profile.routes');
  const a = express();
  a.use(express.json());
  a.use('/api/users', routes);
  return a;
}

const AUTH = { Authorization: 'Bearer token' };

describe('POST /api/users/me/onboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProfile.completeOnboarding.mockResolvedValue(undefined);
  });

  it('401 sans jeton, et rien n’est écrit', async () => {
    const res = await request(await app()).post('/api/users/me/onboarding');
    expect(res.status).toBe(401);
    expect(mockProfile.completeOnboarding).not.toHaveBeenCalled();
  });

  it('204 et marque le compte DU JETON, pas celui du corps', async () => {
    mockAuth.verifyAccessToken.mockReturnValue({ sub: 'u1', email: 'a@b.com', role: 'user' });
    const res = await request(await app()).post('/api/users/me/onboarding').set(AUTH).send({ userId: 'u2' });
    expect(res.status).toBe(204);
    expect(mockProfile.completeOnboarding).toHaveBeenCalledWith('u1');
  });
});
