import {
  CanActivate, ExecutionContext, ForbiddenException, HttpException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

/** Separate from voice: local-development quota shared by chat callers only. */
@Injectable()
export class ChatGuard implements CanActivate {
  private windowStart = 0;
  private count = 0;

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:3001')
      .split(',').map((origin) => origin.trim());
    if (req.headers.origin && !origins.includes(req.headers.origin)) {
      throw new ForbiddenException('Origin is not allowed.');
    }
    const now = Date.now();
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now;
      this.count = 0;
    }
    if (++this.count > 10) {
      throw new HttpException('Chat request limit exceeded. Retry in one minute.', 429);
    }
    return true;
  }
}
