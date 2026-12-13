import { Link, useLocation, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { trail } from "../pageTrail";

// Ссылка на родительский раздел возвращает к прежним параметрам, если пришли из него.
export function ReturnLink({ to, children }: { to: "/analytics" | "/network" | "/facilities"; children: ReactNode }) {
  const router = useRouter();
  const location = useLocation();
  const prev = trail.previous(location.state.__TSR_index, location.pathname);
  if (prev?.path === to && !prev.card) {
    return (
      <button type="button" className="btn btn-sm" onClick={() => router.history.go(prev.delta)}>
        {children}
      </button>
    );
  }
  return (
    <Link to={to} className="btn btn-sm">
      {children}
    </Link>
  );
}
