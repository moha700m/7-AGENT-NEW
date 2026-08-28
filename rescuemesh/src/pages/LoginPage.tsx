import { useState, type FormEvent } from "react";
import { LifeBuoy, LogIn } from "lucide-react";
import { errorText, trpc } from "../lib/trpc";
import { Button, ErrorBox, Field, Input } from "../components/ui";

export function LoginPage() {
  const utils = trpc.useUtils();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const login = trpc.auth.login.useMutation({
    onSuccess: () => utils.auth.me.invalidate(),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!username || !password) return;
    login.mutate({ username, password });
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <span className="grid size-14 place-items-center rounded-2xl border border-sky-500/40 bg-sky-500/10">
            <LifeBuoy className="size-8 text-sky-400" aria-hidden />
          </span>
          <h1 className="text-2xl font-bold text-slate-100">RescueMesh</h1>
          <p className="text-sm text-slate-400">
            لوحة عمليات مساعدة لفرق الإنقاذ داخل المباني
          </p>
        </div>

        <form
          onSubmit={submit}
          className="space-y-4 rounded-xl border border-line bg-surface-800/80 p-5"
        >
          <Field label="اسم المستخدم">
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              placeholder="admin"
              required
              autoFocus
            />
          </Field>
          <Field label="كلمة المرور">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
              required
            />
          </Field>
          {login.error && <ErrorBox message={errorText(login.error)} />}
          <Button
            type="submit"
            variant="primary"
            className="w-full"
            loading={login.isPending}
          >
            <LogIn className="size-4" aria-hidden />
            تسجيل الدخول
          </Button>
          <p className="text-center text-[11px] leading-4 text-slate-500">
            بيئة تجريبية: المستخدم الافتراضي admin وكلمة المرور الموثقة في README
          </p>
        </form>

        <p className="mt-4 text-center text-[11px] leading-5 text-slate-600">
          النظام أداة مساعدة ولا يستبدل أجهزة الإنقاذ أو القرار البشري
        </p>
      </div>
    </div>
  );
}
