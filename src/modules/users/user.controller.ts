import type { RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { listQuerySchema } from '../../shared/http/common-schemas';
import { getActor } from '../../shared/middlewares/authz';
import { UsersService } from './user.service';
export class UserController {
  private readonly service: UsersService;
  constructor(ds: DataSource) { this.service = new UsersService(ds); }
  list: RequestHandler = async (req, res) => {
    const { page, limit, q, active } = listQuerySchema.parse(req.query);
    res.json(await this.service.list(page, limit, q, active === undefined ? undefined : active === 'true'));
  };
  create: RequestHandler = async (req, res) => {
    const created = await this.service.create(req.body, getActor(res.locals).id);
    res.status(201).location(`/api/v1/admin/users/${created.id}`).json(created);
  };
  get: RequestHandler = async (req, res) => {
    res.json(await this.service.get(req.params.id as string));
  };
  getPermissions: RequestHandler = async (req, res) => {
    res.json(await this.service.getPermissions(req.params.id as string));
  };
  update: RequestHandler = async (req, res) => {
    res.json(await this.service.update(req.params.id as string, req.body, getActor(res.locals).id));
  };
  setRoles: RequestHandler = async (req, res) => {
    res.json(await this.service.setRoles(req.params.id as string, req.body.roleCodes, getActor(res.locals).id));
  };
  resetPassword: RequestHandler = async (req, res) => {
    await this.service.resetPassword(req.params.id as string, req.body.password, getActor(res.locals).id);
    res.status(204).send();
  };
  remove: RequestHandler = async (req, res) => {
    await this.service.remove(req.params.id as string, getActor(res.locals).id);
    res.status(204).send();
  };
}
