import { useMemo, useState } from "react";
import {
  Activity,
  CircleCheck,
  FlaskConical,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import type { Sensor, Zone } from "../../drizzle/schema";
import type { SimulationEventType } from "../../shared/const";
import { SIM_EVENT_LABELS, STATE_LABELS } from "../lib/format";
import { errorText, trpc } from "../lib/trpc";
import { Button, Chip, ErrorBox, Field, Select } from "./ui";

const EVENT_BUTTONS: Array<{
  type: SimulationEventType;
  icon: typeof Activity;
  className: string;
  hint: string;
}> = [
  {
    type: "no_activity",
    icon: CircleCheck,
    className: "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10",
    hint: "قراءة سليمة بدرجات منخفضة — تقود إلى «لا مؤشرات»",
  },
  {
    type: "activity_detected",
    icon: Activity,
    className: "border-sky-500/40 text-sky-300 hover:bg-sky-500/10",
    hint: "تغيّر متوسط — يقود إلى «حركة محتملة» ويتصاعد مع التكرار",
  },
  {
    type: "possible_presence",
    icon: TriangleAlert,
    className: "border-amber-500/40 text-amber-300 hover:bg-amber-500/10",
    hint: "إشارة قوية — تقود إلى «يحتاج تفتيشًا» وتفتح حادثًا",
  },
  {
    type: "sensor_offline",
    icon: WifiOff,
    className: "border-zinc-500/40 text-zinc-300 hover:bg-zinc-500/10",
    hint: "فصل الجهاز — إن لم يبقَ جهاز نشط تتحول المنطقة إلى «غير متصل»",
  },
];

export function SimulationPanel({
  zones,
  sensors,
  initialZoneId,
  onEmitted,
}: {
  zones: Zone[];
  sensors: Omit<Sensor, "deviceKeyHash">[];
  initialZoneId?: number | null;
  onEmitted: () => void;
}) {
  const [zoneId, setZoneId] = useState<number | "">(initialZoneId ?? "");
  const [sensorId, setSensorId] = useState<string>("");
  const [lastResult, setLastResult] = useState<string | null>(null);

  const zoneSensors = useMemo(
    () => sensors.filter((s) => s.zoneId === zoneId),
    [sensors, zoneId],
  );

  const emit = trpc.simulation.emitEvent.useMutation({
    onSuccess: (outcome, variables) => {
      if (outcome.kind === "reading") {
        const to = STATE_LABELS[outcome.result.newState];
        setLastResult(
          outcome.result.stateChanged
            ? `حدث «${SIM_EVENT_LABELS[variables.eventType]}» → الحالة الجديدة: «${to}»`
            : `حدث «${SIM_EVENT_LABELS[variables.eventType]}» → الحالة ما زالت «${to}»`,
        );
      } else {
        setLastResult(
          outcome.zoneWentOffline
            ? "فُصل الجهاز وتحولت المنطقة إلى «غير متصل»"
            : "فُصل الجهاز — بقيت المنطقة على حالتها لوجود جهاز آخر نشط",
        );
      }
      onEmitted();
    },
  });

  const disabled = zoneId === "";

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2.5">
        <FlaskConical className="mt-0.5 size-4 shrink-0 text-violet-300" aria-hidden />
        <p className="text-xs leading-5 text-violet-200">
          <strong>وضع المحاكاة:</strong> أحداث اصطناعية لاختبار الواجهة والمنطق دون
          أجهزة فعلية. كل ما ينتج هنا موسوم «محاكاة» ولا يختلط بالقراءات الفعلية.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="المنطقة">
          <Select
            value={zoneId}
            onChange={(e) => {
              setZoneId(e.target.value ? Number(e.target.value) : "");
              setSensorId("");
            }}
          >
            <option value="">اختر منطقة…</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="الجهاز (اختياري)" hint="يُستخدم أول جهاز متاح إن لم تحدد">
          <Select
            value={sensorId}
            onChange={(e) => setSensorId(e.target.value)}
            disabled={disabled}
          >
            <option value="">تلقائي</option>
            {zoneSensors.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {s.status === "offline" ? "(غير متصل)" : ""}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {EVENT_BUTTONS.map(({ type, icon: Icon, className, hint }) => (
          <button
            key={type}
            type="button"
            title={hint}
            disabled={disabled || emit.isPending}
            onClick={() =>
              zoneId !== "" &&
              emit.mutate({
                zoneId,
                sensorId: sensorId || undefined,
                eventType: type,
              })
            }
            className={`flex items-center gap-2 rounded-lg border bg-surface-900/60 px-3 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {SIM_EVENT_LABELS[type]}
          </button>
        ))}
      </div>

      {disabled && (
        <p className="text-xs text-slate-500">اختر منطقة لإرسال أحداث المحاكاة.</p>
      )}
      {emit.error && <ErrorBox message={errorText(emit.error)} />}
      {lastResult && !emit.error && (
        <p className="rounded-lg border border-line bg-surface-900/60 px-3 py-2 text-xs leading-5 text-slate-300">
          <Chip tone="violet" className="me-2">
            محاكاة
          </Chip>
          {lastResult}
        </p>
      )}
    </div>
  );
}
