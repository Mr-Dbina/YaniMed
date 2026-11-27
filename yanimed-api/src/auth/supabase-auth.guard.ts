import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

interface SupabaseJWTPayload extends JWTPayload {
  sub: string;
  email?: string;
  aud?: string | string[];
  role?: string;
}

// Subject.userId is a UUID column; raw SQL casts the JWT "sub" with ::uuid.
// Reject a non-UUID subject at the boundary (401) instead of letting Postgres
// raise 22P02 as a 500 further down.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
  private readonly testBypass: boolean;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {
    this.testBypass =
      process.env.NODE_ENV === 'test' && process.env.TEST_AUTH_BYPASS === 'true';
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      if (this.testBypass) {
        return this.attachTestUser(request);
      }
      throw new UnauthorizedException('Missing or invalid Authorization header');
    }

    const token = authHeader.slice(7);

    try {
      const payload = await this.verifyToken(token);
      const userId = payload.sub;
      const email = payload.email ?? null;

      if (!userId) {
        throw new UnauthorizedException('Invalid token: missing subject');
      }
      if (!UUID_PATTERN.test(userId)) {
        throw new UnauthorizedException('Invalid token: subject is not a UUID');
      }

      await this.upsertUser(userId, email);

      request.user = { id: userId, email };
      return true;
    } catch (error) {
      if (this.testBypass) {
        const testUserId = request.headers['x-test-user-id'] as string;
        if (testUserId && UUID_PATTERN.test(testUserId)) {
          await this.upsertUser(testUserId, null);
          request.user = { id: testUserId, email: null };
          return true;
        }
        return this.attachTestUser(request);
      }
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private async verifyToken(token: string): Promise<SupabaseJWTPayload> {
    const supabaseUrl = this.config.get<string>('SUPABASE_URL');
    const jwtSecret = this.config.get<string>('SUPABASE_JWT_SECRET');

    if (supabaseUrl) {
      if (!this.jwks) {
        this.jwks = createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
      }
      const { payload } = await jwtVerify<SupabaseJWTPayload>(token, this.jwks, {
        issuer: `${supabaseUrl}/auth/v1`,
        audience: 'authenticated',
      });
      return payload;
    }

    if (jwtSecret) {
      const { payload } = await jwtVerify<SupabaseJWTPayload>(token, new TextEncoder().encode(jwtSecret), {
        audience: 'authenticated',
      });
      return payload;
    }

    throw new Error('No Supabase verification method configured');
  }

  private async upsertUser(userId: string, email: string | null): Promise<void> {
    await this.prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, email },
      update: { email },
    });
  }

  private attachTestUser(request: any): boolean {
    const testUserId = '00000000-0000-4000-8000-000000000001';
    request.user = { id: testUserId, email: 'legacy@yanimed.local' };
    return true;
  }
}