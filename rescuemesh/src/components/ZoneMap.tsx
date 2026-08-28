import type { Zone } from "../../drizzle/schema";
import { ZONE_STATES } from "../../shared/const";
import { STATE_LABELS, formatConfidence } from "../lib/format";
import { STATE_ICONS, STATE_STYLES } from "./StateBadge";
import { cx } from "./ui";

/**
 * مخطط ثنائي الأبعاد للمبنى: المناطق مستطيلات قابلة للنقر بإحداثيات نسبية (0–100).
 * إن وُجد رابط مخطط للمبنى يُعرض كخلفية باهتة تحت الشبكة.
 */
export function ZoneMap({
  zones,
  floorPlanUrl,
  selectedZoneId,
  onSelect,
}: {
  zones: Zone[];
  floorPlanUrl?: string | null;
  selectedZoneId?: number | null;
  onSelect: (zoneId: number) => void;
}) {
  return (
    <div>
      <div
        className="plan-grid relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-line bg-surface-900"
        role="group"
        aria-label="مخطط المبنى"
        dir="ltr"
      >
        {floorPlanUrl && (
          <img
            src={floorPlanUrl}
            alt="مخطط المبنى المرفوع"
            className="absolute inset-0 h-full w-full object-contain opacity-30"
          />
        )}
        {zones.length === 0 && (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">
            لا توجد مناطق بعد — أضف منطقة لبدء المراقبة
          </p>
        )}
        {zones.map((zone) => {
          const Icon = STATE_ICONS[zone.currentState];
          const selected = zone.id === selectedZoneId;
          return (
            <button
              key={zone.id}
              type="button"
              onClick={() => onSelect(zone.id)}
              dir="rtl"
              style={{
                left: `${zone.x}%`,
                top: `${zone.y}%`,
                width: `${zone.width}%`,
                height: `${zone.height}%`,
              }}
              className={cx(
                "absolute flex flex-col items-center justify-center gap-0.5 rounded-md border-2 p-1 transition-colors",
                STATE_STYLES[zone.currentState].zone,
                selected && "ring-2 ring-sky-400 ring-offset-2 ring-offset-surface-900",
              )}
              aria-pressed={selected}
              aria-label={`${zone.name} — ${STATE_LABELS[zone.currentState]}`}
            >
              <Icon
                className={cx("size-4 shrink-0", STATE_STYLES[zone.currentState].text)}
                aria-hidden
              />
              <span className="max-w-full truncate text-[11px] font-semibold leading-tight text-slate-100">
                {zone.name}
              </span>
              <span
                className={cx(
                  "max-w-full truncate text-[10px] leading-tight",
                  STATE_STYLES[zone.currentState].text,
                )}
              >
                {STATE_LABELS[zone.currentState]}
                {zone.currentState !== "unknown" && zone.currentState !== "offline"
                  ? ` · ${formatConfidence(zone.stateConfidence)}`
                  : ""}
              </span>
            </button>
          );
        })}
      </div>

      <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="مفتاح الحالات">
        {ZONE_STATES.map((state) => {
          const Icon = STATE_ICONS[state];
          return (
            <li
              key={state}
              className={cx(
                "inline-flex items-center gap-1 text-[11px]",
                STATE_STYLES[state].text,
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {STATE_LABELS[state]}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
