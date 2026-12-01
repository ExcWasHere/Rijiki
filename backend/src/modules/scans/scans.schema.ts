import { z } from 'zod';

/**
 * Field teks multipart `POST /api/scans`; foto ada di field `image`.
 * `shoe_id` terisi bila scan dilakukan atas sepatu tersimpan.
 */
export const createScanSchema = z.object({
  shoe_id: z.string().uuid('shoe_id tidak valid').optional(),
  conf: z.coerce.number().min(0.05, 'conf minimal 0.05').max(0.95, 'conf maksimal 0.95').optional(),
});

export type CreateScanInput = z.infer<typeof createScanSchema>;
