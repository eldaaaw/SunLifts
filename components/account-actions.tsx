"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, Settings, UserRound } from "lucide-react";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";

const itemClass =
  "flex min-h-[44px] w-full cursor-default select-none items-center gap-3 rounded-lg px-3 py-2.5 text-start text-sm font-semibold outline-none transition-colors duration-150 focus:bg-accent data-[highlighted]:bg-accent";

function useLogout() {
  const router = useRouter();
  return async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  };
}

export function AccountActions({ close, admin }: { close?: () => void; admin: boolean }) {
  const logout = useLogout();
  return (
    <>
      {admin && (
        <Link href="/admin" onClick={close} className={itemClass}>
          <Settings aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
          <span>الإدارة</span>
        </Link>
      )}
      <Link href="/account#pw-h" onClick={close} className={itemClass}>
        <KeyRound aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
        <span>استعادة كلمة المرور</span>
      </Link>
      <button
        type="button"
        onClick={() => void logout()}
        className={`${itemClass} text-destructive focus:bg-destructive/10 data-[highlighted]:bg-destructive/10`}
      >
        <LogOut aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
        <span>الخروج</span>
      </button>
    </>
  );
}

/** قائمة الحساب: صورة رمزية بأول حرف من الاسم، وفيها كلمة المرور ثم الخروج بالأحمر (الإدارة زر الإعدادات بجوارها) */
export function DesktopAccountMenu({ active = false, name = "" }: { active?: boolean; name?: string }) {
  const initial = name.trim().charAt(0);
  const logout = useLogout();
  return (
    <DropdownMenuPrimitive.Root dir="rtl">
      <DropdownMenuPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={name ? `قائمة الحساب: ${name}` : "قائمة الحساب"}
          aria-current={active ? "page" : undefined}
          className="press-feedback group hidden size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:inline-flex"
        >
          <span aria-hidden="true" className={`flex size-8 items-center justify-center rounded-full text-sm font-bold transition-colors duration-150 ${active ? "bg-[#0284C7] text-white" : "bg-slate-100 text-slate-700 ring-1 ring-slate-200 group-hover:bg-slate-200 group-data-[state=open]:bg-slate-200"}`}>
            {initial || <UserRound className="size-4" strokeWidth={1.75} />}
          </span>
        </button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="end"
          sideOffset={8}
          collisionPadding={16}
          className="elevated-surface z-50 min-w-56 rounded-xl border p-1.5 text-popover-foreground outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95"
        >
          {name && <DropdownMenuPrimitive.Label className="truncate px-3 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{name}</DropdownMenuPrimitive.Label>}
          <DropdownMenuPrimitive.Item asChild>
            <Link href="/account#pw-h" className={itemClass}>
              <KeyRound aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
              <span>استعادة كلمة المرور</span>
            </Link>
          </DropdownMenuPrimitive.Item>
          <DropdownMenuPrimitive.Separator className="-mx-1.5 my-1.5 h-px bg-border/70" />
          <DropdownMenuPrimitive.Item
            onSelect={() => void logout()}
            className={`${itemClass} text-destructive focus:bg-destructive/10 data-[highlighted]:bg-destructive/10`}
          >
            <LogOut aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
            <span>الخروج</span>
          </DropdownMenuPrimitive.Item>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
