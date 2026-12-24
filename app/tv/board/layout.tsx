import type { Metadata, Viewport } from "next";

export const metadata: Metadata = { title: "شاشة المكتب", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#0A0A0A", colorScheme: "dark" };

/**
 * شاشة المكتب داكنة دائماً، بلا شريط التطبيق. التخطيط الجذري (app/layout.tsx) وحده يملك <body>،
 * فطبقة ثابتة تغطي الشاشة كلها بالخلفية الداكنة بدل تعديل body، بلا تمرير ولا تحديد للنص.
 */
export default function TvLayout({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 overflow-hidden bg-[#0A0A0A] text-white select-none selection:bg-transparent [color-scheme:dark]">{children}</div>;
}
