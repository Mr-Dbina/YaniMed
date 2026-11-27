import { SignJWT } from 'jose';

/**
 * The generation e2e suite boots a real (non-test-runner) app, so the auth
 * guard must accept a signed token. Set the HS256 secret and suppress the
 * remote JWKS path before AppModule loads its config.
 */
export const E2E_USER_ID = '00000000-0000-4000-8000-000000000001';

const E2E_JWT_SECRET = 'zz-e2e-jwt-secret';

process.env.SUPABASE_URL = '';
process.env.SUPABASE_JWT_SECRET = E2E_JWT_SECRET;

export function signE2eToken(): Promise<string> {
  return new SignJWT({ email: 'e2e@yanimed.local' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(E2E_USER_ID)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(E2E_JWT_SECRET));
}
