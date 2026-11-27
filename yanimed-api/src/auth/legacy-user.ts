export const LEGACY_USER_ID = '00000000-0000-4000-8000-000000000001';

// Services take userId as an optional trailing argument so database tests can
// exercise them without a request context. Production callers always pass it.
export function resolveDefaultUserId(): string {
  if (process.env.NODE_ENV === 'test') return LEGACY_USER_ID;
  throw new Error('userId is required');
}
