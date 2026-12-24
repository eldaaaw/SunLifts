import type { StickerSheetData } from "@/lib/stickers";

/**
 * ستيكر المصعد A5 (التصميم 2 «الحمولة أولاً»): بلا تعبئة لتوفير الحبر — خطوط وإطارات ونص أسود فقط.
 * كل ستيكر صفحة A5 مستقلة. التصميم مرسوم على 560×794 (A5 بدقة 96) ومصغّر قليلاً داخل الصفحة
 * فيبقى هامش ≈4–6 مم لا تطبع فيه الطابعات النافثة.
 * qr: رمز QR لكل مصعد بصيغة SVG (يُولَّد في الخادم).
 */
const css = `
@page { size: A5; margin: 0; }
html, body { background: #ffffff !important; margin: 0; }
.stk-page { width: 148mm; height: 210mm; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.stk-page:not(:last-child) { break-after: page; }
.stk { zoom: 0.94; width: 560px; height: 794px; box-sizing: border-box; background: #fff; border: 3px solid #111; border-radius: 22px; overflow: hidden;
  display: flex; flex-direction: column; font-family: var(--font-document), 'IBM Plex Sans Arabic', system-ui, sans-serif; color: #111; direction: rtl;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.stk * { box-sizing: border-box; }
.stk-head { flex-shrink: 0; height: 88px; padding: 12px 24px; display: flex; align-items: center; justify-content: space-between; }
.stk-head img { width: 150px; height: 64px; object-fit: contain; }
.stk-count { display: flex; flex-direction: column; align-items: flex-end; }
.stk-muted { color: #3d4852; }
.stk-serial { flex-shrink: 0; padding: 2px 24px 0; display: flex; flex-direction: column; }
.stk-serial b { font-weight: 700; letter-spacing: 2px; direction: ltr; text-align: right; white-space: nowrap; overflow: hidden; }
.stk-line { height: 0; margin-top: 8px; border-top: 3px solid #6ec1e8; }
.stk-cap { flex-shrink: 0; margin: 14px 24px 0; padding: 14px 20px; border: 3px solid #111; border-radius: 16px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.stk-cap > div { display: flex; flex-direction: column; min-width: 0; }
.stk-rows { flex-shrink: 0; padding: 10px 24px 0; display: flex; flex-direction: column; }
.stk-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 5px 0; border-bottom: 1px solid #d5dbe0; }
.stk-row span:first-child { flex-shrink: 0; font-size: 14px; line-height: 24px; color: #3d4852; }
.stk-row span:last-child { min-width: 0; font-size: 17px; line-height: 24px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stk-bottom { flex-shrink: 0; display: flex; align-items: stretch; gap: 18px; padding: 0 24px 12px; }
.stk-qr { flex-shrink: 0; width: 144px; height: 144px; padding: 5px; border: 2px solid #111; border-radius: 6px; background: #fff; }
.stk-qr svg { display: block; width: 100%; height: 100%; }
.stk-em { flex: 1; min-width: 0; padding: 8px 12px; border: 2px solid #111; border-radius: 10px; display: flex; flex-direction: column; justify-content: center; gap: 2px; }
.stk-step { display: flex; align-items: center; gap: 6px; font-size: 13px; line-height: 20px; }
.stk-step i { flex-shrink: 0; width: 18px; height: 18px; border: 1.5px solid #111; border-radius: 9px; font-style: normal; font-size: 12px; line-height: 15px; text-align: center; font-weight: 700; }
.stk-foot { flex-shrink: 0; border-top: 2px solid #111; padding: 8px 24px; display: flex; align-items: center; justify-content: space-between; }
`;

const STEPS = ["حافظ على هدوئك، المصعد آمن.", "اضغط زر الإنذار داخل المصعد.", "اتصل بالرقم أدناه وانتظر الفني.", "لا تحاول فتح الأبواب بنفسك."];

/** الرقم التسلسلي يصغر مع طوله فلا يخرج عن عرض الستيكر */
const serialSize = (s: string) => (s.length <= 6 ? 104 : s.length <= 7 ? 92 : s.length <= 8 ? 82 : s.length <= 10 ? 66 : 52);

export function StickerSheet({ data, qr }: { data: StickerSheetData; qr: Record<string, string> }) {
  const { capacity } = data;
  const capSize = capacity.main.length <= 9 ? 52 : capacity.main.length <= 14 ? 38 : 28;
  return (
    <div dir="rtl" lang="ar" data-paged-ready="true">
      <style>{css}</style>
      {data.stickers.map((s) => {
        const rows: [string, string][] = [
          ["المصعد", s.type ? `${s.name} · ${s.type}` : s.name],
          ["المبنى", s.building],
          ["العميل", data.client],
          ["رقم العقد", data.contractNumber],
          ["نوع العقد", data.title],
        ];
        return (
          <section key={s.id} className="stk-page" aria-label={`ستيكر المصعد ${s.serial}`}>
            <div className="stk">
              <div className="stk-head">
                {data.brand.logoUrl
                  // eslint-disable-next-line @next/next/no-img-element -- صفحة طباعة داخلية: الصورة الأصلية بلا معالجة
                  ? <img src={data.brand.logoUrl} alt={`شعار ${data.brand.name}`} />
                  : <b style={{ fontSize: 20, lineHeight: "24px" }}>{data.brand.name}</b>}
                <div className="stk-count">
                  <span className="stk-muted" style={{ fontSize: 13, lineHeight: "16px" }}>مصعد</span>
                  <span dir="ltr" style={{ fontSize: 28, lineHeight: "32px", fontWeight: 700 }}>{s.index} / {s.total}</span>
                </div>
              </div>

              <div className="stk-serial">
                <span className="stk-muted" style={{ fontSize: 14, lineHeight: "20px", fontWeight: 500 }}>الرقم التسلسلي للمصعد</span>
                <b style={{ fontSize: serialSize(s.serial), lineHeight: "104px" }}>{s.serial}</b>
                <div className="stk-line" />
              </div>

              <div className="stk-cap">
                <div>
                  <span style={{ fontSize: 15, lineHeight: "22px", fontWeight: 500, color: "#1a6f99" }}>الحمولة القصوى</span>
                  <span style={{ fontSize: capSize, lineHeight: "60px", fontWeight: 700, whiteSpace: "nowrap" }}>{capacity.main || "—"}</span>
                </div>
                {capacity.persons && (
                  <div style={{ alignItems: "flex-end" }}>
                    <span style={{ fontSize: 30, lineHeight: "40px", fontWeight: 700, whiteSpace: "nowrap" }}>{capacity.persons}</span>
                    <span className="stk-muted" style={{ fontSize: 14, lineHeight: "20px" }}>كحد أقصى</span>
                  </div>
                )}
              </div>

              <div className="stk-rows">
                {rows.map(([label, value]) => (
                  <div key={label} className="stk-row">
                    <span>{label}</span>
                    <span dir={label === "رقم العقد" ? "ltr" : undefined}>{value || "—"}</span>
                  </div>
                ))}
              </div>

              <div style={{ flexGrow: 1, minHeight: 0 }} />

              <div className="stk-bottom">
                <div className="stk-qr" role="img" aria-label="رمز QR لصفحة المصعد" dangerouslySetInnerHTML={{ __html: qr[s.id] ?? "" }} />
                <div className="stk-em">
                  <div style={{ fontSize: 15, lineHeight: "22px", fontWeight: 700, marginBottom: 4 }}>في حال الاحتجاز داخل المصعد</div>
                  {STEPS.map((t, i) => <div key={t} className="stk-step"><i>{i + 1}</i><span>{t}</span></div>)}
                </div>
              </div>

              <div className="stk-foot">
                <span style={{ fontSize: 16, lineHeight: "34px", fontWeight: 500 }}>للصيانة والطوارئ</span>
                <span dir="ltr" style={{ fontSize: 26, lineHeight: "34px", fontWeight: 700, letterSpacing: 1 }}>{data.phone}</span>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
