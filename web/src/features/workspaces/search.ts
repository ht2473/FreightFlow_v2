import { z } from "zod";

const id = z.string().uuid().optional().catch(undefined);
export const workspaceSearch = z.object({ space: id, facility: id });
