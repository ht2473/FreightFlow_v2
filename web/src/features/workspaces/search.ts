import { z } from "zod";

const id = z.string().uuid().optional().catch(undefined);
export const workspaceSearch = z.object({
  space: id,
  facility: id,
  project: id,
  focus: z.enum(["mine", "late", "chat", "materials", "review"]).optional().catch(undefined),
  resource: z
    .string()
    .max(9000)
    .regex(/^\/(map|cartography|network)\?/u)
    .optional()
    .catch(undefined),
});
