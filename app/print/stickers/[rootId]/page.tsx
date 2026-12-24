import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { verifyPrintToken } from "@/lib/print-token";
import { contractStickers, parseIds, stickerUrl } from "@/lib/stickers";
import { StickerSheet } from "@/components/sticker-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط: الرمز يوقّع العقد والمصاعد المختارة وعنوان رابط QR معاً، فلا يُعدَّل أي منها في الرابط
export default async function StickersPrint({ params, searchParams }: {
  params: Promise<{ rootId: string }>; searchParams: Promise<{ ids?: string; b?: string; t?: string }>;
}) {
  const { rootId } = await params;
  const { ids = "", b = "", t = "" } = await searchParams;
  if (!verifyPrintToken(`stickers:${rootId}`, "full", t, `${ids}|${b}`)) notFound();
  const data = await contractStickers(rootId, parseIds(ids)).catch(() => notFound());
  const qr = Object.fromEntries(await Promise.all(data.stickers.map(async (s) => [s.id,
    await QRCode.toString(stickerUrl(b, s.id), { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } }),
  ] as const)));
  return <StickerSheet data={data} qr={qr} />;
}
