import { Controller, Get } from "@nestjs/common";
import type { AuditLog } from "@cali/db";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Can } from "../auth/decorators.js";
import { AuditService } from "./audit.service.js";

@ApiTags("audit")
@ApiBearerAuth()
@Controller("staff/audit")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Can("audit.read")
  list(): Promise<AuditLog[]> {
    return this.audit.latest();
  }
}
