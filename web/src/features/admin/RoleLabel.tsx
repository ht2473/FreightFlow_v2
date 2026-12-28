import {
  ChartNoAxesCombined,
  Database,
  Eye,
  type LucideIcon,
  Radio,
  ShieldCheck,
  SteeringWheel,
  UserRound,
} from "lucide-react";
import { isRoleCode, type RoleCode } from "@/shared/names";
import s from "./admin.module.css";

const roleIcons: Record<RoleCode, LucideIcon> = {
  admin: ShieldCheck,
  analyst: ChartNoAxesCombined,
  operator: Radio,
  viewer: Eye,
  driver: SteeringWheel,
  data_steward: Database,
};

export function RoleLabel({ code, name }: { code: string; name: string }) {
  const Icon = isRoleCode(code) ? roleIcons[code] : UserRound;
  return (
    <span className={s.roleLabel}>
      <Icon aria-hidden size={17} strokeWidth={1.7} />
      <span>{name}</span>
    </span>
  );
}
