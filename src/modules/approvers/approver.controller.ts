import type { RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { getActor } from '../../shared/middlewares/authz';
import { ApproverService } from './approver.service';
export class ApproverController {
  private readonly service: ApproverService;
  constructor(ds: DataSource) { this.service = new ApproverService(ds); }
  list: RequestHandler = async (_req, res) => { res.json(await this.service.list()); };
  configure: RequestHandler = async (req, res) => {
    res.json(await this.service.configure(req.params.id as string, req.body.isActive, req.body.scope, getActor(res.locals).id));
  };
}
