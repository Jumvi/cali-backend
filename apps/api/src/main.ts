import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { configureApp } from "./bootstrap.js";

// eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- options documentées de NestFactory.create (type déclaré en classe)
const app = await NestFactory.create(AppModule, { bufferLogs: true });
const config = configureApp(app);
await app.listen(config.PORT, "0.0.0.0");
