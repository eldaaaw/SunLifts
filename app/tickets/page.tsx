import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TicketsBoard } from "@/components/tickets-board";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listTicketClients } from "@/lib/tickets-data";
import { assignOptions, listTickets, receiverOptions } from "@/lib/tickets-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "البلاغات" };

// وقت الطلب يُمرَّر للوحة لتطابق الأرشفة (72 ساعة) في الخادم والمتصفح عند التهيئة
const requestTime = () => Date.now();

export default async function TicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("tickets.view");
  const ticket = (await searchParams).ticket;
  const openId = typeof ticket === "string" ? ticket : null;
  // التكليف لمن يوزّع البلاغات أو يدير الفرق والجهات الخارجية
  const canDispatch = can(me, "tickets.dispatch"), canAssign = canDispatch || can(me, "users.manage");
  const options = canAssign ? await assignOptions() : undefined;
  return (
    <AppShell active="tickets">
      {/* حذف البلاغ للمدير فقط (إجراء هدّام) */}
      <TicketsBoard initial={await listTickets()} openId={openId} canQuote={can(me, "quotes.create")} canDelete={me.isAdmin} canDispatch={canDispatch} clients={await listTicketClients()} receivers={await receiverOptions()} meId={me.id} serverNow={requestTime()} assign={options} />
    </AppShell>
  );
}
