import {
  CircleCheck,
  CircleHelp,
  Radar,
  TriangleAlert,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import type { ZoneState } from "../../shared/const";
import { STATE_LABELS } from "../lib/format";
import { cx } from "./ui";

export const STATE_ICONS: Record<ZoneState, LucideIcon> = {
  unknown: CircleHelp,
  clear: CircleCheck,
  possible_activity: Radar,
  needs_check: TriangleAlert,
  offline: WifiOff,
};

/** لكل حالة لون ورمز ونص — لا يُعتمد اللون وحده */
export const STATE_STYLES: Record<
  ZoneState,
  { badge: string; zone: string; text: string }
> = {
  unknown: {
    badge: "bg-slate-500/10 text-slate-400 border-slate-500/30",
    zone: "border-dashed border-slate-500/50 bg-slate-500/5 hover:bg-slate-500/10",
    text: "text-slate-400",
  },
  clear: {
    badge: "bg-emerald-500/10 text-emerald-300 border-emerald-500/40",
    zone: "border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/15",
    text: "text-emerald-300",
  },
  possible_activity: {
    badge: "bg-sky-500/10 text-sky-300 border-sky-500/40",
    zone: "border-sky-500/60 bg-sky-500/15 hover:bg-sky-500/20",
    text: "text-sky-300",
  },
  needs_check: {
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/50",
    zone: "border-amber-500/70 bg-amber-500/15 hover:bg-amber-500/25 needs-check-pulse",
    text: "text-amber-300",
  },
  offline: {
    badge: "bg-zinc-500/10 text-zinc-400 border-zinc-500/40",
    zone: "border-zinc-500/50 bg-zinc-500/10 hover:bg-zinc-500/15",
    text: "text-zinc-400",
  },
};

export function StateBadge({
  state,
  size = "sm",
}: {
  state: ZoneState;
  size?: "sm" | "lg";
}) {
  const Icon = STATE_ICONS[state];
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border font-medium",
        size === "lg" ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-[11px]",
        STATE_STYLES[state].badge,
      )}
    >
      <Icon className={size === "lg" ? "size-4" : "size-3"} aria-hidden />
      {STATE_LABELS[state]}
    </span>
  );
}
