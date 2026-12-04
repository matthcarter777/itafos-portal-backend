import type { RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { allPermissions } from './permission.service';
export class PermissionController {
  constructor(private readonly ds: DataSource) {}
  list: RequestHandler = async (_req, res) => { res.json(await allPermissions(this.ds.manager)); };
}
