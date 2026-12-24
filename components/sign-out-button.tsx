"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, LogOut } from "lucide-react";

/** زر خروج مستقل (صفحة /suspended): يحذف الجلسة ثم ينتقل لصفحة الدخول */
export function SignOutButton({ label = "الخروج" }: { label?: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
        router.replace("/login");
        router.refresh();
      }}
      className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-medium text-primary-foreground hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60"
    >
      {busy ? <LoaderCircle aria-hidden="true" size={18} className="animate-spin motion-reduce:animate-none" /> : <LogOut aria-hidden="true" size={18} />}
      {label}
    </button>
  );
}
