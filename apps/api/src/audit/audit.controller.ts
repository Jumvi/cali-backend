import { Controller, Get } from "@nestjs/common";
import type { AuditLog } from "@cali/db";
import { ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { Can } from "../auth/decorators.js";
import { Doc } from "../common/openapi.js";
import { AuditService } from "./audit.service.js";

const auditSchema = z.object({
  id: z.uuid(),
  actorType: z.string().nullable(),
  actorId: z.uuid().nullable(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

@ApiTags("audit")
@Controller("staff/audit")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Doc("50 dernières entrées du journal d'audit", {
    response: z.array(auditSchema),
    errors: { 403: ["FORBIDDEN"] },
  })
  @Get()
  @Can("audit.read")
  list(): Promise<AuditLog[]> {
    return this.audit.latest();
  }
}
