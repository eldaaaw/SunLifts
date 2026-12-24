import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageGuard } from "@/lib/auth";

// الأرشيف القديم المشترك: صار للعقود صفحة (/contracts) ولعروض الأسعار صفحة (/quotes). نحافظ على الروابط المحفوظة.
export const metadata: Metadata = { title: "الأرشيف" };

export default async function LegacyArchive({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("contracts.view", "quotes.view");
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "type") qs.set(k, v);
  redirect(`${sp.type === "quote" ? "/quotes" : "/contracts"}${qs.toString() ? `?${qs}` : ""}`);
}
