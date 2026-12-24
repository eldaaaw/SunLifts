import { NextResponse } from "next/server";
import { audit, confirmOwnPassword, requireUser } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { BANK_FIELDS, checkCompanyInput, loadCompany, updateCompany } from "@/lib/company";
import { bankGaps, identityGaps } from "@/lib/company-identity";

// «بيانات المنشأة» (ترحيل 061): لمدير النظام فقط. تغيير الحساب البنكي (يُطبع في خطاب المطالبة) يتطلب كلمة مرور المدير نفسه.
const LABEL: Record<string, string> = {
  companyName: "اسم المنشأة", taxLegalName: "الاسم النظامي", vatNumber: "الرقم الضريبي", crNumber: "السجل التجاري", address: "العنوان",
  postalCode: "الرمز البريدي", hqText: "نص المقر", phone: "الهاتف", email: "البريد", signerName: "المفوض", signerTitle: "صفة المفوض",
  signerPhone: "جوال المفوض", bankBeneficiary: "المستفيد", bankName: "البنك", bankIban: "الآيبان", quotePrefix: "بادئة العروض", contractPrefix: "بادئة العقود",
};

async function admin() {
  const me = await requireUser();
  if (!me.isAdmin) throw new HttpError(403, "بيانات المنشأة لمدير النظام فقط");
  return me;
}
const view = async () => {
  const profile = await loadCompany();
  return { profile, gaps: { identity: identityGaps(profile), bank: bankGaps(profile) } };
};

export async function GET() {
  try { await admin(); return NextResponse.json(await view()); } catch (e) { return handleError(e); }
}

// PUT /api/admin/company  body: CompanyInput [+ password عند تغيير بيانات البنك]
export async function PUT(req: Request) {
  try {
    const me = await admin();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const before = await loadCompany();
    const input = checkCompanyInput(body, before.vatRate);
    if (BANK_FIELDS.some((k) => input[k] !== before[k]))
      await confirmOwnPassword(me, typeof body.password === "string" ? body.password : "", "company.bank");
    const { changed } = await updateCompany(input);
    if (changed.length) await audit(me, "company.update", "بيانات المنشأة", changed.map((k) => LABEL[k] ?? k).join("، "));
    return NextResponse.json(await view());
  } catch (e) { return handleError(e); }
}
