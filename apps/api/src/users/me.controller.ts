import { Controller, Get, Inject } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { PrismaClient } from "@cali/db";
import type { AuthUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators.js";
import { PRISMA } from "../prisma/prisma.module.js";

@ApiTags("users")
@ApiBearerAuth()
@Controller("me")
export class MeController {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  @Get()
  async me(@CurrentUser() user: AuthUser) {
    const profile = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        id: true,
        phone: true,
        email: true,
        createdAt: true,
        student: { select: { studentNo: true, firstName: true, lastName: true, postName: true } },
      },
    });
    return { ...profile, roles: user.roles };
  }
}
