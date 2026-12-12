import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap.js";
import { NotificationsService } from "../src/notifications/notifications.service.js";

/** Codes OTP « envoyés », capturés à la place du vrai SMS. */
export const sentCodes = new Map<string, string>();

export async function createTestApp(): Promise<INestApplication> {
  loadLocalEnv();
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(NotificationsService)
    .useValue({
      sendOtp: (phone: string, code: string) => {
        sentCodes.set(phone, code);
        return Promise.resolve();
      },
    })
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

/** .env local s'il existe (en CI, les variables viennent du workflow). */
function loadLocalEnv(): void {
  const file = resolve(import.meta.dirname, "../../../.env");
  if (existsSync(file)) process.loadEnvFile(file);
}
