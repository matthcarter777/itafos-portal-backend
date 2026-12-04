import { z } from 'zod';
const email = z.email().max(254).transform((v) => v.trim().toLowerCase());
const fullName = z.string().trim().min(2).max(160);
export const roleCodesSchema = z.array(z.string().regex(/^[A-Z][A-Z0-9_]{2,60}$/)).min(1).max(10);
export const createUserSchema = z.object({ email, fullName, password: z.string().min(12).max(200), roleCodes: roleCodesSchema }).strict();
export const updateUserSchema = z.object({ fullName: fullName.optional(), isActive: z.boolean().optional() }).strict().refine((v) => Object.keys(v).length > 0, 'Informe ao menos um campo');
export const resetPasswordSchema = z.object({ password: z.string().min(12).max(200) }).strict();
export const assignRolesSchema = z.object({ roleCodes: roleCodesSchema }).strict();
export type CreateUserInput = z.infer<typeof createUserSchema>;
