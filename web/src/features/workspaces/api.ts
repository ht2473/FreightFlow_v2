import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { problemMessage, redirectToLogin } from "@/shared/api/client";
import { toast } from "@/shared/ui/toast";

export const roles = { owner: "Владелец", editor: "Редактор", reader: "Читатель" };
export type Role = keyof typeof roles;
export type Space = {
  owner: string;
  id: string;
  organizationId: string;
  organization: string;
  name: string;
  role: Role;
};
export type Member = { id: string; name: string; role: Role };
export type Publication = {
  id: string;
  kind: "report" | "scenario";
  resourceId: string;
  title: string;
  author: string;
  canRemove: boolean;
  format?: string;
  expiresAt?: string;
};
export type Thread = { facilityId: string; name: string; count: number; latest: string };
export type Details = {
  projects: { id: string; name: string; role: Role }[];
  members: Member[];
  publications: Publication[];
  threads: Thread[];
};
export type Comment = {
  id: string;
  author: string;
  authorId: string;
  body: string;
  createdAt: string;
  editedAt?: string;
};
export type Discussion = { name: string; active: boolean; comments: Comment[]; next?: string };

export type Change =
  | { action: "create"; name: string; organizationId?: string; organization?: string }
  | { action: "rename" | "rename_org"; space: string; name: string }
  | { action: "create_project"; name: string; space: string }
  | { action: "delete"; space: string }
  | { action: "add_member"; space: string; email: string; role: string }
  | { action: "change_role"; space: string; target: string; role: string }
  | {
      action: "remove_member" | "unpublish" | "delete_comment" | "share_scenario" | "share_report";
      space: string;
      target: string;
    }
  | { action: "comment" | "edit_comment"; space: string; target: string; body: string };

export function endpoint(change: Change) {
  if (change.action === "create") {
    const { organizationId, organization, name } = change;
    return { path: "", data: { organizationId, organization, name } };
  }
  const { space, action, ...data } = change;
  if ("target" in data) {
    const { target, ...fields } = data;
    return { path: `${space}/${action}/${target}`, data: fields };
  }
  return { path: `${space}/${action}`, data };
}

export const base = "/api/workspaces/";
export async function request<T>(path: string, signal?: AbortSignal, body?: object): Promise<T> {
  const res = await fetch(base + path, {
    signal,
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json", "X-FreightFlow-Action": "workspace" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (res.status === 401) redirectToLogin();
  if (!res.ok) throw await res.json().catch(() => null);
  return res.json();
}

export const freshness = { staleTime: 0, gcTime: 0, refetchInterval: 60000, retry: false };
export function useSpaces() {
  return useQuery({ queryKey: ["workspaces"], queryFn: ({ signal }) => request<Space[]>("", signal), ...freshness });
}

export function useChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: Change) => {
      const { path, data } = endpoint(change);
      return request<{ space: string }>(path, undefined, data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workspaces"] });
    },
    onError: (err) => toast.error(problemMessage(err)),
  });
}

export function organizationOptions(spaces: Space[]) {
  const owned = spaces.filter((s) => s.role === "owner");
  return [...new Map(owned.map((s) => [s.organizationId, s.organization])).entries()].map(([id, label]) => ({
    id,
    label,
  }));
}

export const spaceLabel = (space: Space) => `${space.organization} · ${space.name}`;
export function spaceOptions(spaces: Space[]) {
  const names = new Set<string>();
  const duplicate = new Set<string>();
  for (const space of spaces) {
    const label = spaceLabel(space);
    if (names.has(label)) duplicate.add(label);
    names.add(label);
  }
  return spaces.map((space) => ({
    id: space.id,
    label: duplicate.has(spaceLabel(space))
      ? `${spaceLabel(space)} · ${space.owner} (${space.id.slice(-6)})`
      : spaceLabel(space),
  }));
}

// При переходе из карточки объекта не подставляем случайную команду.
export function currentSpace(spaces: Space[], search: { space?: string; facility?: string }, last?: string) {
  if (search.space) return spaces.find((s) => s.id === search.space);
  const previous = spaces.find((s) => s.id === last);
  if (previous) return previous;
  if (search.facility && spaces.length > 1) return undefined;
  return spaces[0];
}
