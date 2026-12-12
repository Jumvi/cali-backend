import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { WorkerModule } from "./worker.module.js";

/** Worker sans HTTP : consomme les files BullMQ (persistées dans Valkey, aucune perte au redémarrage). */
// eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- options documentées de NestFactory (type déclaré en classe)
const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
app.useLogger(app.get(Logger));
app.enableShutdownHooks();
