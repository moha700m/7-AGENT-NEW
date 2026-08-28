import { useMemo, useState } from "react";
import { ScrollText } from "lucide-react";
import type { Sensor, Zone } from "../../drizzle/schema";
import { EVENT_SOURCES, EVENT_TYPES, type EventSource, type EventType } from "../../shared/const";
import {
  EVENT_TYPE_LABELS,
  SOURCE_LABELS,
  describeEvent,
  formatRelative,
  formatTime,
} from "../lib/format";
import { errorText, trpc } from "../lib/trpc";
import { Button, Chip, EmptyState, ErrorBox, LoadingRows, Select, cx } from "./ui";

const PAGE_SIZE = 20;

type Period = "all" | "1h" | "24h";

const SOURCE_TONES: Record<EventSource, "violet" | "sky" | "slate" | "emerald"> = {
  simulation: "violet",
  gateway: "sky",
  manual: "emerald",
  system: "slate",
};

export function EventLogPanel({
  buildingId,
  zones,
  sensors,
  focusZoneId,
}: {
  buildingId: number;
  zones: Zone[];
  sensors: Omit<Sensor, "deviceKeyHash">[];
  focusZoneId?: number | null;
}) {
  const [zoneId, setZoneId] = useState<number | undefined>(undefined);
  const [eventType, setEventType] = useState<EventType | undefined>(undefined);
  const [source, setSource] = useState<EventSource | undefined>(undefined);
  const [period, setPeriod] = useState<Period>("all");
  const [periodFrom, setPeriodFrom] = useState<number | undefined>(undefined);
  const [offset, setOffset] = useState(0);

  const effectiveZone = zoneId ?? focusZoneId ?? undefined;

  const query = trpc.eventLog.list.useQuery(
    {
      buildingId,
      zoneId: effectiveZone,
      eventType,
      source,
      from: periodFrom,
      limit: PAGE_SIZE,
      offset,
    },
    { refetchInterval: 4000 },
  );

  const zoneNames = useMemo(
    () => new Map(zones.map((z) => [z.id, z.name])),
    [zones],
  );
  const sensorNames = useMemo(
    () => new Map(sensors.map((s) => [s.id, s.name])),
    [sensors],
  );

  function changePeriod(p: Period) {
    setPeriod(p);
    setOffset(0);
    if (p === "all") setPeriodFrom(undefined);
    if (p === "1h") setPeriodFrom(Date.now() - 3_600_000);
    if (p === "24h") setPeriodFrom(Date.now() - 86_400_000);
  }

  const total = query.data?.total ?? 0;
  const hasNext = offset + PAGE_SIZE < total;
  const hasPrev = offset > 0;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Select
          aria-label="فلترة حسب المنطقة"
          value={effectiveZone ?? ""}
          onChange={(e) => {
            setZoneId(e.target.value ? Number(e.target.value) : undefined);
            setOffset(0);
          }}
        >
          <option value="">كل المناطق</option>
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="فلترة حسب نوع الحدث"
          value={eventType ?? ""}
          onChange={(e) => {
            setEventType((e.target.value || undefined) as EventType | undefined);
            setOffset(0);
          }}
        >
          <option value="">كل الأنواع</option>
          {EVENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EVENT_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="فلترة حسب المصدر"
          value={source ?? ""}
          onChange={(e) => {
            setSource((e.target.value || undefined) as EventSource | undefined);
            setOffset(0);
          }}
        >
          <option value="">كل المصادر</option>
          {EVENT_SOURCES.map((s) => (
            <option key={s} value={s}>
              {SOURCE_LABELS[s]}
            </option>
          ))}
        </Select>
        <Select
          aria-label="الفترة الزمنية"
          value={period}
          onChange={(e) => changePeriod(e.target.value as Period)}
        >
          <option value="all">كل الفترات</option>
          <option value="1h">آخر ساعة</option>
          <option value="24h">آخر 24 ساعة</option>
        </Select>
      </div>

      {query.isLoading && <LoadingRows rows={5} />}
      {query.error && <ErrorBox message={errorText(query.error)} />}
      {query.data && query.data.items.length === 0 && (
        <EmptyState
          icon={<ScrollText className="size-7 text-slate-600" aria-hidden />}
          text="لا توجد أحداث مطابقة للفلاتر الحالية"
        />
      )}

      <ol className="panel-scroll max-h-[420px] space-y-1.5 overflow-y-auto pe-1">
        {query.data?.items.map((event) => (
          <li
            key={event.id}
            className={cx(
              "rounded-lg border border-line/70 bg-surface-900/60 px-3 py-2",
              event.eventType === "incident_opened" && "border-amber-500/40",
              event.eventType === "reading_rejected" && "border-rose-500/30",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] leading-5 text-slate-200">
                {describeEvent({
                  eventType: event.eventType,
                  payloadJson: event.payloadJson,
                  zoneName: event.zoneId ? zoneNames.get(event.zoneId) : undefined,
                  sensorName: event.sensorId
                    ? sensorNames.get(event.sensorId)
                    : undefined,
                })}
              </p>
              <Chip tone={SOURCE_TONES[event.source]} className="shrink-0">
                {SOURCE_LABELS[event.source]}
              </Chip>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              <time title={formatTime(event.createdAt)}>
                {formatRelative(event.createdAt)}
              </time>
              <span className="mx-1.5 text-slate-700">·</span>
              {EVENT_TYPE_LABELS[event.eventType as EventType] ?? event.eventType}
            </p>
          </li>
        ))}
      </ol>

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between border-t border-line pt-3 text-xs text-slate-400">
          <span>
            {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} من {total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              disabled={!hasPrev}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              السابق
            </Button>
            <Button
              variant="ghost"
              disabled={!hasNext}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              التالي
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
