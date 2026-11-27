import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type CurrentUserPayload } from './current-user.decorator.js';
import { SupabaseAuthGuard } from './supabase-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '@prisma/client';
import { ConflictException, NotFoundException } from '@nestjs/common';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({ summary: 'Get current authenticated user' })
  async me(@CurrentUser() user: CurrentUserPayload) {
    const dbUser = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, email: true, createdAt: true },
    });
    if (!dbUser) throw new NotFoundException('User not found');
    return dbUser;
  }

  @Post('claim-legacy')
  @UseGuards(SupabaseAuthGuard)
  @ApiOperation({ summary: 'Claim legacy subjects for current user' })
  async claimLegacy(@CurrentUser() user: CurrentUserPayload) {
    const legacyUserId = '00000000-0000-4000-8000-000000000001';
    if (user.id === legacyUserId) {
      return { claimed: 0, message: 'Already using legacy account' };
    }

    const legacySubjects = await this.prisma.subject.findMany({
      where: { userId: legacyUserId },
      select: { id: true, name: true },
    });

    if (legacySubjects.length === 0) {
      return { claimed: 0, message: 'No legacy subjects to claim' };
    }

    let claimed = 0;
    for (const subject of legacySubjects) {
      try {
        await this.prisma.subject.update({
          where: { id: subject.id },
          data: { userId: user.id },
        });
        claimed++;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          // Name collision - skip this subject
          continue;
        }
        throw error;
      }
    }

    return { claimed, total: legacySubjects.length };
  }
}