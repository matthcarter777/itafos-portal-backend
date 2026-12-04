import { z } from 'zod';
export const configureApproverSchema = z.object({ isActive: z.boolean(), scope: z.record(z.string(), z.unknown()).default({}) }).strict();
