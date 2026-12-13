import { z } from "zod";
export const opsSearch = z.object({
  days: z
    .union([z.literal(7), z.literal(14), z.literal(30), z.literal(90)])
    .optional()
    .catch(undefined),
  state: z.enum(["all", "active", "planned", "closure", "emergency"]).optional().catch(undefined),
  q: z.string().max(200).optional().catch(undefined),
  sort: z.enum(["priority", "near", "impact", "date"]).optional().catch(undefined),
  page: z.number().int().min(1).max(20).optional().catch(undefined),
});
