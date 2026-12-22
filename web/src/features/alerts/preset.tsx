import { useNavigate } from "@tanstack/react-router";
import { can, useMe } from "@/shared/auth";
import { vertex } from "@/shared/savedItems";
import { Button } from "@/shared/ui";

type Preset = { scope: "area" | "corridor"; name: string; coords: [number, number][]; from?: string; until?: string };
let pending: (Preset & { id: string; user: string }) | undefined;
export function usePreset() {
  const me = useMe();
  if (pending && pending.user === me.data?.id && location.hash === "#" + pending.id) return pending;
}
export function Watch({ coords, scope, name, from, until }: Omit<Preset, "coords"> & { coords: number[][] }) {
  const navigate = useNavigate();
  const me = useMe().data;
  if (!me || !can(me, "alerts.own")) return null;
  if (coords.length > 2000) return <small>Для правила выберите участок до 2 000 точек.</small>;
  return (
    <Button
      size="sm"
      onPress={() => {
        const id = crypto.randomUUID();
        pending = { id, user: me.id, coords: vertex.array().parse(coords), scope, name, from, until };
        void navigate({ to: "/alerts/rules/new", hash: id });
      }}
    >
      {scope === "area" ? "Следить за областью" : "Следить за перекрытиями"}
    </Button>
  );
}
