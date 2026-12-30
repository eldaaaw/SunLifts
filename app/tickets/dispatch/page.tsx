import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { AutoRefresh } from "@/components/auto-refresh";
import { DispatchBoard } from "@/components/dispatch-board";
import { pageGuard } from "@/lib/auth";
import { openTickets } from "@/lib/tickets-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "توزيع البلاغات" };
const requestTime = () => Date.now();

export default async function DispatchPage() {
  await pageGuard("tickets.view");
  return (
    <AppShell active="dispatch">
      <AutoRefresh interval={30_000} />
      <header className="mb-6 flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">توزيع البلاغات</h1>
        <Link href="/tickets" className="press-feedback flex min-h-11 items-center rounded-full px-3 font-semibold text-primary hover:bg-primary/5">كل البلاغات</Link>
      </header>
      <DispatchBoard tickets={await openTickets()} serverNow={requestTime()} />
    </AppShell>
  );
}
