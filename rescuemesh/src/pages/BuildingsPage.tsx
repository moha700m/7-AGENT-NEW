import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, FlaskConical, MapPinned, Plus, TriangleAlert } from "lucide-react";
import { errorText, trpc } from "../lib/trpc";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  LoadingRows,
  Modal,
  Textarea,
} from "../components/ui";
import { formatDateTime } from "../lib/format";

export function BuildingsPage() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const buildings = trpc.building.list.useQuery();
  const [createOpen, setCreateOpen] = useState(false);

  const runScenario = trpc.simulation.runScenario.useMutation({
    onSuccess: (data) => {
      utils.building.list.invalidate();
      navigate(`/buildings/${data.buildingId}`);
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-100">المباني</h2>
          <p className="text-xs text-slate-400">
            أنشئ مبنى وقسّمه إلى مناطق، أو شغّل سيناريو محاكاة جاهزًا للتجربة
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => runScenario.mutate()}
            loading={runScenario.isPending}
            title="ينشئ مبنى تجريبيًا ويشغّل 20 حدث محاكاة على 4 مناطق"
          >
            <FlaskConical className="size-4 text-violet-300" aria-hidden />
            سيناريو محاكاة جاهز
          </Button>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden />
            مبنى جديد
          </Button>
        </div>
      </div>

      {runScenario.error && <ErrorBox message={errorText(runScenario.error)} />}
      {buildings.isLoading && <LoadingRows rows={3} />}
      {buildings.error && <ErrorBox message={errorText(buildings.error)} />}

      {buildings.data && buildings.data.length === 0 && (
        <Card>
          <EmptyState
            icon={<Building2 className="size-8 text-slate-600" aria-hidden />}
            text="لا توجد مبانٍ بعد. أنشئ مبنى جديدًا أو شغّل سيناريو المحاكاة الجاهز لاستكشاف اللوحة."
          />
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {buildings.data?.map((building) => (
          <button
            key={building.id}
            type="button"
            onClick={() => navigate(`/buildings/${building.id}`)}
            className="group rounded-xl border border-line bg-surface-800/80 p-4 text-start transition-colors hover:border-sky-500/50 hover:bg-surface-700/70"
          >
            <div className="mb-2 flex items-start justify-between gap-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface-900 text-slate-400 group-hover:text-sky-300">
                <Building2 className="size-5" aria-hidden />
              </span>
              {building.needsCheck > 0 ? (
                <Chip tone="amber">
                  <TriangleAlert className="size-3" aria-hidden />
                  {building.needsCheck} تحتاج تفتيشًا
                </Chip>
              ) : (
                <Chip tone="slate">لا تنبيهات</Chip>
              )}
            </div>
            <h3 className="font-semibold text-slate-100">{building.name}</h3>
            {building.description && (
              <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">
                {building.description}
              </p>
            )}
            <div className="mt-3 flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <MapPinned className="size-3.5" aria-hidden />
                {building.zonesTotal} منطقة
              </span>
              <span>أُنشئ {formatDateTime(building.createdAt)}</span>
            </div>
          </button>
        ))}
      </div>

      <CreateBuildingModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}

function CreateBuildingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [floorPlanUrl, setFloorPlanUrl] = useState("");

  const create = trpc.building.create.useMutation({
    onSuccess: (building) => {
      utils.building.list.invalidate();
      onClose();
      navigate(`/buildings/${building.id}`);
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate({
      name,
      description: description || undefined,
      floorPlanUrl: floorPlanUrl || undefined,
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="إنشاء مبنى جديد">
      <form onSubmit={submit} className="space-y-4">
        <Field label="اسم المبنى">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="مثال: مبنى سكني — شارع الملك فيصل"
            required
            maxLength={100}
          />
        </Field>
        <Field label="وصف (اختياري)">
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="ملاحظات عن الموقع أو حالة المبنى"
          />
        </Field>
        <Field
          label="رابط صورة المخطط (اختياري)"
          hint="رابط https أو data:image — يُعرض كخلفية باهتة تحت شبكة المناطق"
        >
          <Input
            value={floorPlanUrl}
            onChange={(e) => setFloorPlanUrl(e.target.value)}
            placeholder="https://…"
            dir="ltr"
          />
        </Field>
        {create.error && <ErrorBox message={errorText(create.error)} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button type="submit" variant="primary" loading={create.isPending}>
            إنشاء المبنى
          </Button>
        </div>
      </form>
    </Modal>
  );
}
