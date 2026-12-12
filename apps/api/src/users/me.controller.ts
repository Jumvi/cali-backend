import { Controller, Get, HttpCode, Inject, Param, Patch, Post, Put } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import {
  type ChildCreate,
  childCreateSchema,
  type ChildResponse,
  childResponseSchema,
  type EmailRequest,
  emailRequestSchema,
  type MeResponse,
  meResponseSchema,
  type PasswordChange,
  passwordChangeSchema,
  type StudentResponse,
  studentResponseSchema,
  type StudentUpdate,
  studentUpdateSchema,
} from "@cali/contracts";
import type { PrismaClient } from "@cali/db";
import { z } from "zod";
import { AuthService } from "../auth/auth.service.js";
import type { AuthUser } from "../auth/auth.types.js";
import { Client, CurrentUser } from "../auth/decorators.js";
import type { ClientInfo } from "../auth/session.service.js";
import { Doc, ZodBody } from "../common/openapi.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { PRISMA } from "../prisma/prisma.module.js";
import { StudentsService } from "./students.service.js";

@ApiTags("me")
@Controller("me")
export class MeController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly auth: AuthService,
    private readonly students: StudentsService,
  ) {}

  @Doc("Compte connecté, rôles et fiche étudiant", { response: meResponseSchema })
  @Get()
  async me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    const { loginId, passwordHash, createdAt, ...profile } =
      await this.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          id: true,
          loginId: true,
          firstName: true,
          lastName: true,
          phone: true,
          email: true,
          passwordHash: true,
          createdAt: true,
        },
      });
    return {
      ...profile,
      createdAt: createdAt.toISOString(),
      identifier: loginId,
      hasPassword: passwordHash !== null,
      roles: user.roles,
      student: await this.students.own(user.id),
    };
  }

  @Doc("Ajoute ou change l'e-mail : un lien de confirmation est envoyé", {
    errors: { 429: ["RATE_LIMITED"] },
  })
  @Post("email")
  @HttpCode(204)
  async email(
    @CurrentUser() user: AuthUser,
    @ZodBody(emailRequestSchema) body: EmailRequest,
  ): Promise<void> {
    await this.auth.requestEmail(user.id, body.email);
  }

  @Doc("Définit ou change le mot de passe ; ferme les autres sessions", {
    errors: { 403: ["CREDENTIALS_INVALID"], 429: ["RATE_LIMITED"] },
  })
  @Put("password")
  @HttpCode(204)
  async password(
    @CurrentUser() user: AuthUser,
    @ZodBody(passwordChangeSchema) body: PasswordChange,
    @Client() client: ClientInfo,
  ): Promise<void> {
    await this.auth.changePassword(user, body.currentPassword, body.newPassword, client);
  }

  @Doc("Enfants rattachés au compte", { response: z.array(childResponseSchema) })
  @Get("children")
  children(@CurrentUser() user: AuthUser): Promise<ChildResponse[]> {
    return this.students.children(user.id);
  }

  @Doc("Inscrit un enfant, sans compte propre", {
    status: 201,
    response: childResponseSchema,
  })
  @Post("children")
  addChild(
    @CurrentUser() user: AuthUser,
    @ZodBody(childCreateSchema) body: ChildCreate,
  ): Promise<ChildResponse> {
    return this.students.addChild(user.id, body);
  }

  @Doc("Complète sa fiche ou celle de son enfant", {
    response: studentResponseSchema,
    errors: { 404: ["NOT_FOUND"] },
  })
  @Patch("students/:id")
  updateStudent(
    @CurrentUser() user: AuthUser,
    @Param("id", new ZodPipe(z.uuid())) id: string,
    @ZodBody(studentUpdateSchema) body: StudentUpdate,
  ): Promise<StudentResponse> {
    return this.students.update(user.id, id, body);
  }
}
