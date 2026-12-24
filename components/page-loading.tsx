import { AppShell } from "./app-shell";

export function PageLoading({ active }: { active?: Parameters<typeof AppShell>[0]["active"] }) {
  return (
    <AppShell active={active}>
      <div role="status" aria-live="polite" className="space-y-3">
        <span className="sr-only">جارٍ التحميل…</span>
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
        <div className="h-24 animate-pulse rounded-lg bg-muted" />
      </div>
    </AppShell>
  );
}
