"use client";
import { useEffect, useRef } from "react";
import { Eraser } from "lucide-react";

/** لوحة توقيع باللمس أو القلم أو الفأرة. onChange تأخذ PNG بخلفية بيضاء، أو null حين تُمسح */
export function SignaturePad({ onChange, disabled }: { onChange: (png: Blob | null) => void; disabled?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ id: number; x: number; y: number } | null>(null);
  const length = useRef(0);          // طول الخط: نقرة عابرة ليست توقيعاً
  const clear = () => {
    const c = ref.current!, g = c.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.lineWidth = 4; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "#111827";
    length.current = 0;
  };
  useEffect(clear, []);
  // دقة ثابتة (800×320) تُعرض بعرض الشاشة: الإحداثيات تُحوَّل، فلا يضيع التوقيع عند تدوير الجوال
  const at = (e: React.PointerEvent) => { const c = ref.current!, r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height }; };
  const end = (e: React.PointerEvent) => {
    if (last.current?.id !== e.pointerId) return;
    last.current = null;
    if (length.current > 60) ref.current!.toBlob((b) => onChange(b), "image/png");
  };
  return (
    <div>
      <canvas ref={ref} width={800} height={320} role="img" aria-label="مساحة توقيع العميل"
        className={`aspect-[5/2] w-full touch-none rounded-xl border border-border bg-white ${disabled ? "pointer-events-none opacity-60" : "cursor-crosshair"}`}
        onPointerDown={(e) => { if (last.current) return; e.currentTarget.setPointerCapture(e.pointerId); last.current = { id: e.pointerId, ...at(e) }; }}
        onPointerMove={(e) => {
          const p = last.current; if (p?.id !== e.pointerId) return;
          const n = at(e), g = ref.current!.getContext("2d")!;
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(n.x, n.y); g.stroke();
          length.current += Math.hypot(n.x - p.x, n.y - p.y); last.current = { id: p.id, ...n };
        }}
        onPointerUp={end} onPointerCancel={end} />
      <button type="button" disabled={disabled} onClick={() => { clear(); onChange(null); }} className="press-feedback mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary disabled:opacity-50"><Eraser aria-hidden="true" className="size-4" />مسح التوقيع</button>
    </div>
  );
}
