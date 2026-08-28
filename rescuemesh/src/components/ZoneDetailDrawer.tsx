import { useEffect, useMemo, useRef } from "react";
import { X } from "lucide-react";
import type { Sensor, Zone } from "../../drizzle/schema";
import { SOURCE_LABELS, STATE_DESCRIPTIONS, describeEvent, formatConfidence, formatDateTime, formatRelative } from "../lib/format";
import { errorText, trpc } from "../lib/trpc";
import { StateBadge } from "./StateBadge";
import { Chip, EmptyState, ErrorBox, LoadingRows, cx } from "./ui";

export function ZoneDetailDrawer({
  zone,
  sensors,
  onClose,
}: {
  zone: Zone | null;
  sensors: Omit<Sensor, "deviceKeyHash">[];
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const zoneSensors = useMemo(
    () => sensors.filter((s) => zone && s.zoneId === zone.id),
    [sensors, zone],
  );

  const transitions = trpc.eventLog.list.useQuery(
    {
      buildingId: zone?.buildingId ?? 0,
      zoneId: zone?.id,
      eventType: "state_changed",
      limit: 8,
    },
    { enabled: zone != null, refetchInterval: 4000 },
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    if (zone) {
      document.addEventListener("keydown", onKey);
      panelRef.current?.focus();
    }
    return () => document.removeEventListener("keydown", onKey);
  }, [zone, onClose]);

  if (!zone) return null;

  const confidencePct = Math.round(zone.stateConfidence * 100);

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden
      />
      <aside
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-label={`تفاصيل المنطقة ${zone.name}`}
        className="fixed inset-y-0 left-0 z-40 flex w-[min(94vw,400px)] flex-col border-e border-line bg-surface-900 shadow-2xl"
        dir="rtl"
      >
        <header className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <h3 className="text-base font-bold text-slate-100">{zone.name}</h3>
            {zone.label && <p className="text-xs text-slate-400">{zone.label}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق التفاصيل"
            className="rounded p-1 text-slate-400 hover:bg-surface-700 hover:text-slate-200"
          >
            <X className="size-4" aria-hidden />
          </button>
        </header>

        <div className="panel-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
          <div className="space-y-2">
            <StateBadge state={zone.currentState} size="lg" />
            <p className="text-xs leading-5 text-slate-400">
              {STATE_DESCRIPTIONS[zone.currentState]}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">مستوى الثقة</span>
              <span className="font-semibold text-slate-200">
                {formatConfidence(zone.stateConfidence)}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-surface-700"
              role="progressbar"
              aria-valuenow={confidencePct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="مستوى الثقة"
            >
              <div
                className={cx(
                  "h-full rounded-full transition-all",
                  zone.currentState === "needs_check" ? "bg-amber-500" : "bg-sky-500",
                )}
                style={{ width: `${confidencePct}%` }}
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-800/60 p-3 text-xs">
            <dt className="text-slate-500">أولوية التفتيش</dt>
            <dd className="text-slate-200">{zone.priority} من 5</dd>
            <dt className="text-slate-500">مصدر آخر حالة</dt>
            <dd className="text-slate-200">
              {zone.stateSource ? SOURCE_LABELS[zone.stateSource] : "—"}
            </dd>
            <dt className="text-slate-500">آخر قراءة</dt>
            <dd className="text-slate-200" title={formatDateTime(zone.lastReadingAt)}>
              {formatRelative(zone.lastReadingAt)}
            </dd>
            <dt className="text-slate-500">آخر تغيّر حالة</dt>
            <dd className="text-slate-200" title={formatDateTime(zone.stateChangedAt)}>
              {formatRelative(zone.stateChangedAt)}
            </dd>
          </dl>

          <section>
            <h4 className="mb-2 text-xs font-semibold text-slate-300">
              الأجهزة في المنطقة ({zoneSensors.length})
            </h4>
            {zoneSensors.length === 0 ? (
              <p className="text-xs text-slate-500">
                لا توجد أجهزة — أضف وحدة من تبويب «الأجهزة» لتفعيل المحاكاة.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {zoneSensors.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between rounded-md border border-line/60 bg-surface-800/60 px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate text-slate-200">{s.name}</span>
                    <Chip
                      tone={
                        s.status === "active"
                          ? "emerald"
                          : s.status === "offline"
                            ? "slate"
                            : "rose"
                      }
                    >
                      {s.status === "active"
                        ? "نشط"
                        : s.status === "offline"
                          ? "غير متصل"
                          : "معطّل"}
                    </Chip>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h4 className="mb-2 text-xs font-semibold text-slate-300">
              آخر انتقالات الحالة
            </h4>
            {transitions.isLoading && <LoadingRows rows={2} />}
            {transitions.error && <ErrorBox message={errorText(transitions.error)} />}
            {transitions.data && transitions.data.items.length === 0 && (
              <EmptyState text="لم تتغير حالة المنطقة بعد" />
            )}
            <ol className="space-y-1.5">
              {transitions.data?.items.map((event) => (
                <li
                  key={event.id}
                  className="rounded-md border border-line/60 bg-surface-800/60 px-2.5 py-1.5"
                >
                  <p className="text-xs leading-5 text-slate-200">
                    {describeEvent({
                      eventType: event.eventType,
                      payloadJson: event.payloadJson,
                      zoneName: zone.name,
                    })}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {formatRelative(event.createdAt)} ·{" "}
                    {SOURCE_LABELS[event.source]}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </aside>
    </>
  );
}
