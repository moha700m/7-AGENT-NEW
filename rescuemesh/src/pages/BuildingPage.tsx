import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  BellRing,
  Clock3,
  FlaskConical,
  MapPinned,
  Plus,
  RadioTower,
  ScrollText,
  TriangleAlert,
} from "lucide-react";
import { errorText, trpc } from "../lib/trpc";
import { Button, Card, Chip, ErrorBox, LoadingRows, cx } from "../components/ui";
import { ZoneMap } from "../components/ZoneMap";
import { EventLogPanel } from "../components/EventLogPanel";
import { SimulationPanel } from "../components/SimulationPanel";
import { IncidentsPanel } from "../components/IncidentsPanel";
import { SensorsPanel } from "../components/SensorsPanel";
import { CreateZoneModal } from "../components/CreateZoneModal";
import { ZoneDetailDrawer } from "../components/ZoneDetailDrawer";
import { formatRelative } from "../lib/format";

type Tab = "log" | "incidents" | "simulation" | "sensors";

export function BuildingPage() {
  const params = useParams<{ id: string }>();
  const buildingId = Number(params.id);
  const utils = trpc.useUtils();

  const [tab, setTab] = useState<Tab>("log");
  const [selectedZoneId, setSelectedZoneId] = useState<number | null>(null);
  const [createZoneOpen, setCreateZoneOpen] = useState(false);

  const building = trpc.building.get.useQuery(
    { id: buildingId },
    { enabled: Number.isFinite(buildingId), refetchInterval: 4000 },
  );
  const summary = trpc.dashboard.summary.useQuery(
    { buildingId },
    { enabled: Number.isFinite(buildingId), refetchInterval: 4000 },
  );

  const selectedZone = useMemo(
    () => building.data?.zones.find((z) => z.id === selectedZoneId) ?? null,
    [building.data, selectedZoneId],
  );

  function refreshAll() {
    utils.building.get.invalidate({ id: buildingId });
    utils.dashboard.summary.invalidate({ buildingId });
    utils.eventLog.list.invalidate();
    utils.incident.list.invalidate();
  }

  if (building.isLoading) {
    return <LoadingRows rows={5} />;
  }
  if (building.error) {
    return (
      <div className="space-y-3">
        <ErrorBox message={errorText(building.error)} />
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-sky-400">
          <ArrowRight className="size-4" aria-hidden />
          العودة إلى المباني
        </Link>
      </div>
    );
  }
  if (!building.data) return null;

  const { zones, sensors } = building.data;
  const s = summary.data;

  const tabs: Array<{ id: Tab; label: string; icon: typeof ScrollText; badge?: number }> = [
    { id: "log", label: "سجل الأحداث", icon: ScrollText },
    { id: "incidents", label: "الحوادث", icon: BellRing, badge: s?.openIncidents },
    { id: "simulation", label: "المحاكاة", icon: FlaskConical },
    { id: "sensors", label: "الأجهزة", icon: RadioTower },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            to="/"
            className="mb-1 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-sky-300"
          >
            <ArrowRight className="size-3.5" aria-hidden />
            كل المباني
          </Link>
          <h2 className="truncate text-lg font-bold text-slate-100">
            {building.data.building.name}
          </h2>
          {building.data.building.description && (
            <p className="truncate text-xs text-slate-400">
              {building.data.building.description}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <Clock3 className="size-3.5" aria-hidden />
          آخر تحديث: {s ? formatRelative(s.lastUpdateAt, s.serverNow) : "…"}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <KpiCard
          icon={MapPinned}
          label="المناطق"
          value={s?.zonesTotal}
          sub={`${s?.byState.clear ?? 0} لا مؤشرات · ${s?.byState.unknown ?? 0} غير معروف`}
        />
        <KpiCard
          icon={TriangleAlert}
          label="تحتاج تفتيشًا"
          value={s?.byState.needs_check}
          tone={s && s.byState.needs_check > 0 ? "amber" : undefined}
          sub={`${s?.byState.possible_activity ?? 0} حركة محتملة`}
        />
        <KpiCard
          icon={RadioTower}
          label="أجهزة غير متصلة"
          value={s?.sensorsOffline}
          tone={s && s.sensorsOffline > 0 ? "zinc" : undefined}
          sub={`من أصل ${s?.sensorsTotal ?? 0} جهاز`}
        />
        <KpiCard
          icon={BellRing}
          label="حوادث مفتوحة"
          value={s?.openIncidents}
          tone={s && s.openIncidents > 0 ? "amber" : undefined}
          sub="بانتظار تأكيد الاستلام"
        />
      </div>

      {s && s.byState.needs_check > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-2.5"
        >
          <TriangleAlert className="size-5 shrink-0 text-amber-400" aria-hidden />
          <p className="text-sm font-medium text-amber-200">
            مناطق تحتاج تحققًا ميدانيًا (بحسب الأولوية):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {s.needsCheckZones.map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => setSelectedZoneId(z.id)}
                className="rounded-full border border-amber-500/50 bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                {z.name} · أولوية {z.priority}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-5">
        <Card
          className="xl:col-span-3"
          title="مخطط المبنى"
          actions={
            <Button variant="secondary" onClick={() => setCreateZoneOpen(true)}>
              <Plus className="size-4" aria-hidden />
              إضافة منطقة
            </Button>
          }
        >
          <ZoneMap
            zones={zones}
            floorPlanUrl={building.data.building.floorPlanUrl}
            selectedZoneId={selectedZoneId}
            onSelect={(id) => setSelectedZoneId(id)}
          />
        </Card>

        <div className="xl:col-span-2">
          <div
            role="tablist"
            aria-label="لوحات المعلومات"
            className="mb-3 grid grid-cols-4 gap-1 rounded-xl border border-line bg-surface-800/80 p-1"
          >
            {tabs.map(({ id, label, icon: Icon, badge }) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cx(
                  "relative flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium transition-colors sm:flex-row sm:justify-center sm:text-xs",
                  tab === id
                    ? "bg-surface-600 text-slate-100"
                    : "text-slate-400 hover:bg-surface-700 hover:text-slate-200",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
                {badge != null && badge > 0 && (
                  <span className="absolute -top-1 left-1 grid size-4 place-items-center rounded-full bg-amber-500 text-[9px] font-bold text-black">
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          <Card>
            {tab === "log" && (
              <EventLogPanel
                buildingId={buildingId}
                zones={zones}
                sensors={sensors}
              />
            )}
            {tab === "incidents" && (
              <IncidentsPanel buildingId={buildingId} onChanged={refreshAll} />
            )}
            {tab === "simulation" && (
              <SimulationPanel
                zones={zones}
                sensors={sensors}
                initialZoneId={selectedZoneId}
                onEmitted={refreshAll}
              />
            )}
            {tab === "sensors" && (
              <SensorsPanel
                buildingId={buildingId}
                zones={zones}
                sensors={sensors}
                onChanged={refreshAll}
              />
            )}
          </Card>
        </div>
      </div>

      <CreateZoneModal
        open={createZoneOpen}
        onClose={() => setCreateZoneOpen(false)}
        buildingId={buildingId}
        onCreated={refreshAll}
      />

      <ZoneDetailDrawer
        zone={selectedZone}
        sensors={sensors}
        onClose={() => setSelectedZoneId(null)}
      />
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: typeof MapPinned;
  label: string;
  value: number | undefined;
  sub?: string;
  tone?: "amber" | "zinc";
}) {
  return (
    <div
      className={cx(
        "rounded-xl border bg-surface-800/80 px-3.5 py-3",
        tone === "amber" ? "border-amber-500/50" : "border-line",
      )}
    >
      <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
        <Icon
          className={cx("size-4", tone === "amber" ? "text-amber-400" : "text-slate-500")}
          aria-hidden
        />
        {label}
      </div>
      <p
        className={cx(
          "mt-1 text-2xl font-bold",
          tone === "amber" ? "text-amber-300" : "text-slate-100",
        )}
      >
        {value ?? "…"}
      </p>
      {sub && <p className="mt-0.5 truncate text-[10px] text-slate-500">{sub}</p>}
    </div>
  );
}
