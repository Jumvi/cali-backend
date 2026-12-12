import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { MeController } from "./me.controller.js";
import { StudentsService } from "./students.service.js";

@Module({ imports: [AuthModule], controllers: [MeController], providers: [StudentsService] })
export class UsersModule {}
