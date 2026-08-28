import { Navigate, Route, Routes } from "react-router-dom";
import { LifeBuoy, LogOut, ShieldAlert } from "lucide-react";
import { trpc } from "./lib/trpc";
import { LoginPage } from "./pages/LoginPage";
import { BuildingsPage } from "./pages/BuildingsPage";
import { BuildingPage } from "./pages/BuildingPage";
import { Button, Chip } from "./components/ui";

export function App() {
  const utils = trpc.useUtils();
  const me = trpc.auth.me.useQuery();
  const logout = trpc.auth.logout.useMutation({
    onSuccess: () => utils.auth.me.invalidate(),
  });

  if (me.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <LifeBuoy className="size-10 animate-pulse text-sky-400" aria-hidden />
          <p className="text-sm">جارٍ تحميل RescueMesh…</p>
        </div>
      </div>
    );
  }

  if (!me.data) {
    return <LoginPage />;
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-surface-900/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-lg border border-sky-500/40 bg-sky-500/10">
              <LifeBuoy className="size-5 text-sky-400" aria-hidden />
            </span>
            <div>
              <h1 className="text-base font-bold leading-5 text-slate-100">
                RescueMesh
              </h1>
              <p className="text-[11px] leading-4 text-slate-400">
                لوحة عمليات الإنقاذ الداخلي
              </p>
            </div>
            <Chip tone="violet" className="hidden sm:inline-flex">
              نموذج أولي v0.1
            </Chip>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-slate-400 sm:block">
              {me.data.displayName}
              <span className="ms-1 text-slate-600">
                ({me.data.role === "admin" ? "مشرف النظام" : "قائد عملية"})
              </span>
            </span>
            <Button
              variant="ghost"
              onClick={() => logout.mutate()}
              loading={logout.isPending}
              aria-label="تسجيل الخروج"
            >
              <LogOut className="size-4" aria-hidden />
              خروج
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5">
        <Routes>
          <Route path="/" element={<BuildingsPage />} />
          <Route path="/buildings/:id" element={<BuildingPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <footer className="sticky bottom-0 z-20 border-t border-amber-500/30 bg-surface-900/95 backdrop-blur">
        <p className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-2 text-[11px] leading-4 text-amber-200/90">
          <ShieldAlert className="size-4 shrink-0 text-amber-400" aria-hidden />
          النظام أداة مساعدة ولا يستبدل أجهزة الإنقاذ أو القرار البشري. النتائج مؤشرات
          محتملة تحتاج إلى تحقق ميداني، ولا يضمن النظام اكتشاف الأشخاص أو تحديد مواقعهم.
        </p>
      </footer>
    </div>
  );
}
