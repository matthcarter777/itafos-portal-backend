import { z } from 'zod';
export const createRoleSchema = z.object({ code: z.string().regex(/^[A-Z][A-Z0-9_]{2,60}$/), description: z.string().trim().min(3).max(255) }).strict();
export const rolePermissionsSchema = z.object({ permissions: z.array(z.string().min(3).max(100)).max(100) }).strict();
