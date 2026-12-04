import type { RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { getActor } from '../../shared/middlewares/authz';
import { AuthService } from './auth.service';
export class AuthController {
  private readonly service: AuthService;
  constructor(ds: DataSource) { this.service = new AuthService(ds); }
  login: RequestHandler = async (req, res) => {
    res.json(await this.service.login(req.body.email, req.body.password,
      { ipAddress: req.ip, userAgent: req.get('user-agent') }));
  };
  refresh: RequestHandler = async (req, res) => {
    res.json(await this.service.refresh(req.body.refreshToken,
      { ipAddress: req.ip, userAgent: req.get('user-agent') }));
  };
  logout: RequestHandler = async (req, res) => {
    await this.service.logout(req.body.refreshToken);
    res.status(204).send();
  };
  me: RequestHandler = async (_req, res) => { res.json({ user: getActor(res.locals) }); };
}
