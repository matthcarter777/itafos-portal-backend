import type { RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { listQuerySchema } from '../../shared/http/common-schemas';
import { listAudit } from './audit.service';
export class AuditController {
  constructor(private readonly ds: DataSource) {}
  list: RequestHandler = async (req, res) => {
    const { page, limit } = listQuerySchema.parse(req.query);
    res.json(await listAudit(this.ds, page, limit));
  };
}
