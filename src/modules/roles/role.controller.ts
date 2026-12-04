import type { RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { getActor } from '../../shared/middlewares/authz';
import { RolesService } from './role.service';
export class RoleController {
  private readonly service: RolesService;
  constructor(ds: DataSource) { this.service = new RolesService(ds); }
  list: RequestHandler = async (_req, res) => { res.json(await this.service.list()); };
  create: RequestHandler = async (req, res) => {
    const role = await this.service.create(req.body.code, req.body.description, getActor(res.locals).id);
    res.status(201).json(role);
  };
  permissions: RequestHandler = async (req, res) => {
    res.json(await this.service.permissions(req.params.id as string));
  };
  setPermissions: RequestHandler = async (req, res) => {
    res.json(await this.service.setPermissions(req.params.id as string, req.body.permissions, getActor(res.locals).id));
  };
}
