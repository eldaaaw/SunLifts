/** الرقم التسلسلي للمصعد (E-1500…) بشارة أحادية المسافة خافتة بجوار اسمه */
export function ElevatorSerial({ serial }: { serial: string }) {
  return <span dir="ltr" className="shrink-0 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">{serial}</span>;
}
