import type { ReactNode } from "react";
import type { DocumentData } from "@/lib/types";
import type { Item } from "./paged-document";
import { TECH_CHECKS } from "@/lib/attachments";
import { hijriIso } from "@/lib/dates";

/**
 * مرفقات العقد الثلاثة بصيغة ملفاتكم: مشهد والتزام، شهادة إنزال مصعد (الدفاع المدني)، تقرير فني بسلامة المصاعد.
 *  - مدير الصيانة: توقيع المفوض بالتوقيع + الختم (نفس توقيع العقد، من إعدادات المنشأة).
 *  - المدير الفني: توقيعه الثابت من الإعدادات (company_settings.tech_signature_url) في كل المرفقات.
 *  - النسخة النظيفة (clean): بلا صور توقيع أو ختم.
 */
export const attachmentCss = `
.a-title { text-align:center; margin:4mm 0 4mm; }
.a-title span { font-size:17pt; font-weight:800; text-decoration:underline; text-decoration-thickness:.4mm; text-underline-offset:1.6mm; }
.a-dates { font-weight:700; margin-bottom:4mm; }
.a-dates div { display:grid; grid-template-columns:30mm auto; justify-content:start; }
.a-p { margin:0 0 2.5mm; text-align:justify; line-height:1.75; font-weight:600; }
.a-list { margin:0 0 3mm; padding:0; list-style:none; }
.a-list li { display:flex; gap:2mm; margin-bottom:2.5mm; text-align:justify; line-height:1.75; font-weight:600; }
.a-list .n { flex:0 0 8mm; }
.a-center { text-align:center; font-weight:800; margin:4mm 0 3mm; }
.a-bold { font-weight:800; }
.a-sign { display:grid; grid-template-columns:1fr 1fr; gap:8mm; margin-top:4mm; }
.a-sign .role { font-weight:800; margin-bottom:1.5mm; }
.a-sign .row { display:flex; align-items:flex-start; gap:2mm; min-height:9mm; font-weight:800; }
.a-sign .row.tall { min-height:20mm; }
.a-sign img.sig { height:14mm; margin-top:-2mm; }
.a-sign img.stamp { height:19mm; }
.a-sign img.sig2 { height:13mm; margin-top:-1mm; }
table.a-tbl { width:100%; border-collapse:collapse; margin:0 0 3.5mm; font-weight:700; }
table.a-tbl td { border:1px solid #1b1f23; padding:.9mm 2.2mm; }
table.a-tbl td.k { width:38mm; text-align:right; font-weight:800; }
.t-title { text-align:center; font-size:16pt; font-weight:800; margin:4mm 0 4mm; }
.t-h { font-weight:800; text-decoration:underline; margin:3mm 0 2mm; }
table.t-info td.k { width:34mm; }
table.t-info { font-size:10pt; }
.t-meta { display:flex; justify-content:space-between; font-weight:800; margin:2mm 0 3mm; }
table.t-checks { width:100%; border-collapse:collapse; table-layout:fixed; font-size:9.3pt; font-weight:700; }
table.t-checks th, table.t-checks td { border:1px solid #1b1f23; padding:.95mm 1.4mm; line-height:1.38; vertical-align:middle; }
table.t-checks th { font-weight:800; }
table.t-checks td.no { text-align:center; font-weight:800; }
table.t-checks td.st { text-align:center; color:var(--red); font-weight:800; }
.t-sign { display:flex; justify-content:space-between; align-items:flex-start; margin-top:3mm; font-weight:800; min-height:25mm; }
.t-sign .eng { position:relative; min-width:60mm; }
.t-sign img.sig { height:15mm; margin-top:1mm; display:block; }
.t-sign img.stamp { height:21mm; }
`;

const Var = ({ v, blank = "…………" }: { v?: string | number | null; blank?: string }) => <span className="var">{v === undefined || v === null || v === "" ? blank : v}</span>;
const block = (key: string, node: ReactNode): Item => ({ kind: "block", key, node });
const plural = (n?: number) => (n === 1 ? "مصعد" : "مصاعد");

/** المالك إن أُضيف، وإلا العميل نفسه */
const ownerOf = (d: DocumentData) => (d.meta.hasOwner && d.meta.ownerName?.trim()) || d.client.name;

function info(d: DocumentData) {
  const a = d.meta.attachments ?? {};
  const date = d.meta.startDate || d.issueDate;
  return {
    a, date, hijri: hijriIso(date),
    // اسم المبنى في الملحقات: المكتوب فيها، وإلا اسم المبنى من العقد إن اختير إظهاره، وإلا اسم العميل
    building: a.buildingName || (d.meta.showBuildingName && d.internalName?.trim()) || d.client.name,
    count: d.meta.elevatorsCount,
    // «تصريح الحج» استُبدل بالسجل التجاري للطرف الثاني (يُطبع فقط إن كان شركة)
    cr: d.meta.partyIsCompany ? (d.meta.crNumber ?? "").trim() : "",
    // الترخيص السياحي للمبنى (لكل عقد/مبنى رقمه)
    license: (d.meta.tourismLicense ?? "").trim(),
    contractNo: d.serialNumber ?? "—",
    start: d.meta.startDate ?? "", end: d.meta.endDate ?? "",
  };
}

/** التاريخ / الموافق  (الأول هجري والثاني ميلادي) */
const Dates = ({ hijri, greg }: { hijri: string; greg: string }) => (
  <div className="a-dates"><div><span>التاريخ /</span><span>{hijri}</span></div><div><span>الموافق /</span><span>{greg}</span></div></div>
);

/** توقيعا مدير الصيانة (المفوض + الختم) والمدير الفني (توقيعه الثابت) */
function SignBlock({ d, full }: { d: DocumentData; full: boolean }) {
  const s = d.settings;
  return (
    <div className="a-sign">
      <div>
        <div className="role">مدير الصيانة</div>
        <div className="row"><span>السيد /</span><span>{s.signerName}</span></div>
        <div className="row"><span>التوقيع/</span>{full && s.signatureUrl && <img className="sig" src={s.signatureUrl} alt="" />}</div>
        <div className="row tall"><span>الختم/</span>{full && s.stampUrl && <img className="stamp" src={s.stampUrl} alt="" />}</div>
      </div>
      <div>
        <div className="role">المدير الفني</div>
        <div className="row"><span>السيد /</span><span>{s.techManagerName}</span></div>
        <div className="row"><span>التوقيع/</span>{full && s.techSignatureUrl && <img className="sig2" src={s.techSignatureUrl} alt="" />}</div>
      </div>
    </div>
  );
}

/* كل مرفق مقسَّم إلى كتل: يتسع في صفحة واحدة عادةً، وإن طال نص ينتقل الجزء الأخير لصفحة ثانية بدل التداخل مع التذييل */
const blockK = (key: string, node: ReactNode, keepWithNext = false): Item => ({ kind: "block", key, node, keepWithNext });

/* ---------------- مشهد والتزام ---------------- */
export function commitmentItems(d: DocumentData, full: boolean): Item[] {
  const i = info(d);
  return [
    blockK("c1", (
      <>
        <div className="a-title"><span>مشهد والتزام</span></div>
        <Dates hijri={i.hijri} greg={i.date} />
        <p className="a-p">تشهد {d.settings.companyName} بأن مصاعد مبنى / <b className="a-bold">{i.building}</b></p>
        <p className="a-p">
          عــدد <Var v={i.count} /> {plural(i.count)}{i.cr && <> - سجل تجاري رقم <Var v={i.cr} /></>} تتوفر فيها عناصر السلامة الميكانيكية
          والكهربائية اللازمة وجميع متطلبات السلامة بها (جرس الانذار – هاتف – باب داخلي - مروحة) تعمل بشكل
          جيد والمصاعد سليمة وغير متهالكة طوال مدة العقد المبرم كما نلتزم بالآتي:
        </p>
        <ol className="a-list">
          <li><span className="n" dir="ltr" style={{ textAlign: "right" }}>1-</span><span>تكثيف أعمال الصيانة الدورية بداية موسم الحج وأن يكون ذلك بحضور مالك أو مستأجر أو مسئول أو حارس المبنى</span></li>
          <li><span className="n" dir="ltr" style={{ textAlign: "right" }}>2-</span><span>التنفيذ بوضع الإشارات التحذيرية أثناء عمل الصيانة وخاصة عند تواجد الحجاج بالمبنى وعدم المغادرة إلا بعد التأكد من انتهاء أعمال الصيانة وإغلاق جميع الأبواب للمصعد في الأدوار.</span></li>
        </ol>
      </>
    ), true),
    blockK("c2", (<><div className="a-center">وعلى ما تم ذكره أعلاه تم التوقيع....</div><SignBlock d={d} full={full} /></>)),
  ];
}

/* ---------------- شهادة إنزال مصعد (للدفاع المدني) ---------------- */
export function fireItems(d: DocumentData, full: boolean): Item[] {
  const i = info(d);
  return [
    blockK("f1", (
      <>
        <div className="a-title"><span>شهادة إنزال مصعد</span></div>
        <Dates hijri={i.hijri} greg={i.date} />
        <p className="a-p a-bold">السادة / المديرية العامة للدفاع المدني المحترمين</p>
        <p className="a-p a-bold">عناية قسم السلامة</p>
        <p className="a-center" style={{ margin: "3mm 0" }}>السلام عليكم ورحمه الله وبركاته</p>
        <p className="a-p">نفيدكم نحن {d.settings.companyName} بأن المصاعد المركبة في المبنى التالي والمذكور بياناتها أدناه:</p>
        <table className="a-tbl">
          <tbody>
            <tr><td className="k">المالك</td><td>{ownerOf(d)}</td></tr>
            <tr><td className="k">السجل التجاري</td><td><span className="ltr">{i.cr}</span></td></tr>
            {i.license && <tr><td className="k">رقم الترخيص السياحي</td><td><span className="ltr">{i.license}</span></td></tr>}
            <tr><td className="k">موقع المبنى</td><td>{d.projectLocation}</td></tr>
            <tr><td className="k">رقم العقد</td><td><span className="ltr">{i.contractNo}</span></td></tr>
            <tr><td className="k">عدد المصاعد</td><td>{i.count}</td></tr>
            <tr><td className="k">مدة عقد الصيانة</td><td>من تاريخ/ <b>{i.start}</b> &nbsp;&nbsp; وحتى تاريخ/ <b>{i.end}</b></td></tr>
          </tbody>
        </table>
      </>
    )),
    blockK("f2", (
      <>
        <p className="a-p">
          قد تم تجهيزه للعمل في حالة حدوث حريق لا سمح الله للوصول للدور الأرضي حيث تقوم بفتح الأبواب ولا
          تعمل مرة أخرى الا بعد الانتهاء من الحريق وقد تم تركيب القطع اللازمة لذلك وتقوم الشركة بصيانة تلك
          القطع المركبة بكونترول المصاعد فقط وذلك من <b>{i.start}</b> وحتى تاريخ/ <b>{i.end}</b>
        </p>
        <p className="a-p">وهذه شهادة منا بذلك</p>
      </>
    ), true),
    blockK("f3", (<><div className="a-center">وتفضلوا بقبول فائق التحية والاحترام</div><SignBlock d={d} full={full} /></>)),
  ];
}

/* ---------------- تقرير فني بسلامة المصاعد ---------------- */
export function techItems(d: DocumentData, full: boolean): Item[] {
  const i = info(d), s = d.settings, skip = new Set(i.a.techSkip ?? []);
  const half = TECH_CHECKS.length / 2;           // 14 بنداً في كل نصف
  const cell = (k: number) => (
    <>
      <td className="no">{k + 1}</td><td>{TECH_CHECKS[k]}</td><td className="st">{skip.has(k) ? "" : "√"}</td>
    </>
  );
  return [
    blockK("t1", (
      <>
        <div className="t-title">تقرير فني بسلامه مصعد/مصاعد بتاريخ {i.date}</div>
        <div className="t-h">أولا-: البيانات الأساسية للمنشأه.</div>
        <table className="a-tbl t-info">
          <tbody>
            <tr><td className="k">أسم المالك</td><td>{ownerOf(d)}</td><td className="k">الموقع</td><td>{d.projectLocation}</td></tr>
            <tr><td className="k">نشاط المنشأه</td><td>{i.a.activity}</td><td className="k">عدد الدوار</td><td>{i.a.floors || d.meta.stops}</td></tr>
            <tr><td className="k">أسم شركة المصاعد</td><td>{s.companyName}</td><td className="k">عدد المصاعد</td><td>{i.count}</td></tr>
          </tbody>
        </table>
        <div className="t-meta">
          <span>سجل تجاري رقم: <Var v={i.cr} blank="" /></span>
          <span>عقد صيانة من تاريخ <b>{i.start}</b> الى <b>{i.end}</b></span>
        </div>
        <div className="t-h">ثانيا: - متطلبات الامان في المصاعد-:</div>
      </>
    ), true),
    blockK("t2", (
      <table className="t-checks">
        <colgroup><col style={{ width: "7mm" }} /><col /><col style={{ width: "11mm" }} /><col style={{ width: "7mm" }} /><col /><col style={{ width: "11mm" }} /></colgroup>
        <thead><tr><th>م</th><th>نوع الكشف</th><th>الحالة</th><th>م</th><th>نوع الكشف</th><th>الحالة</th></tr></thead>
        <tbody>
          {Array.from({ length: half }, (_, r) => <tr key={r}>{cell(r)}{cell(r + half)}</tr>)}
        </tbody>
      </table>
    )),
    blockK("t3", (
      <div className="t-sign">
        <div className="eng">
          <div>المهندس القائم بالكشف</div>
          {full && s.signatureUrl && <img className="sig" src={s.signatureUrl} alt="" />}
        </div>
        {full && s.stampUrl && <img className="stamp" src={s.stampUrl} alt="" />}
        <div>مدير الشركة</div>
      </div>
    )),
  ];
}
