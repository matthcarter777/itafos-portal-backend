import { z } from 'zod';
export const loginSchema = z.object({ email: z.email().max(254).transform((v) => v.toLowerCase()), password: z.string().min(1).max(500) }).strict();
export const refreshSchema = z.object({ refreshToken: z.string().min(50).max(200) }).strict();
export type LoginInput = z.infer<typeof loginSchema>;
