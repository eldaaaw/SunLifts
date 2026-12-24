import type { ArchiveFilters } from "./archive";
import { CONTRACT_STATES, QUOTE_PAYMENTS, QUOTE_STATUSES, isContractState, isPaymentStatus, isQuotePayment, isQuoteStatus } from "./tracking-labels";

export const PAY_KEYS = ["paid", "unpaid", "scheduled", "partial"] as const;

/** يقرأ مرشّحات قوائم العقود وعروض الأسعار من معاملات الرابط (مشترك بين القوائم والتقارير) */
export function filtersFromParams(type: "contract" | "quote", get: (k: string) => string | undefined): ArchiveFilters {
  const state = (["official", "draft", "revising"] as const).find((s) => s === get("state"));
  const pay = isPaymentStatus(get("pay")) ? (get("pay") as ArchiveFilters["pay"]) : undefined;
  const cstate = isContractState(get("cstate")) ? (get("cstate") as ArchiveFilters["cstate"]) : undefined;
  const qstatus = isQuoteStatus(get("qstatus")) ? (get("qstatus") as ArchiveFilters["qstatus"]) : undefined;
  const qpay = isQuotePayment(get("qpay")) ? (get("qpay") as ArchiveFilters["qpay"]) : undefined;
  const list = (k: string, ok: readonly string[]) => {
    const v = (get(k) ?? "").split(",").map((x) => x.trim()).filter((x) => ok.includes(x));
    return v.length && v.length < ok.length ? v : undefined;      // كل القيم = بلا مرشح
  };
  const agent = /^[0-9a-f-]{36}$/i.test(get("agent") ?? "") ? get("agent") : undefined;
  return {
    type, q: get("q") || undefined, state, from: get("from") || undefined, to: get("to") || undefined,
    ...(type === "contract"
      ? { pay, cstate, agent, payIn: list("fpay", PAY_KEYS), stateIn: list("fstate", CONTRACT_STATES) as ArchiveFilters["stateIn"] }
      : { qstatus, qpay, qstatusIn: list("fqs", QUOTE_STATUSES) as ArchiveFilters["qstatusIn"], qpayIn: list("fqpay", QUOTE_PAYMENTS) as ArchiveFilters["qpayIn"] }),
  };
}

/** الرابط القانوني لمعاملات التقرير (مرتّبة) ليُوقَّع بها رمز الطباعة */
export function canonicalQuery(params: Record<string, string | undefined>): string {
  const entries = Object.entries(params).filter(([k, v]) => v !== undefined && v !== "" && k !== "t").sort(([a], [b]) => a.localeCompare(b));
  return new URLSearchParams(entries as [string, string][]).toString();
}
