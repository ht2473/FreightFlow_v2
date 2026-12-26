import { z } from "zod";

const id = z.string().uuid().optional().catch(undefined);
export const workspaceSearch = z.object({
  space: id,
  facility: id,
  project: id,
  resource: z
    .string()
    .max(9000)
    .regex(/^\/(map|network)\?/u)
    .optional()
    .catch(undefined),
});
