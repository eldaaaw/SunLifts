import type { DocumentInput } from "./schemas";

export type Settings = {
  companyName: string;       // اسم الطرف الأول في العقد
  taxLegalName: string;      // الاسم النظامي في عرض السعر
  vatNumber: string;
  crNumber: string;
  address: string;
  postalCode: string;
  hqText: string;
  phone: string;
  email: string;
  letterheadUrl: string | null;
  signatureUrl: string | null;
  stampUrl: string | null;
  signerName: string;
  signerTitle: string;
  signerPhone: string;
  techManagerName: string;        // اسم المدير الفني (يظهر في المرفقات)
  techSignatureUrl: string | null; // توقيعه الثابت في كل المرفقات
  vatRate: number;
  bankBeneficiary: string;        // بيانات البنك لخطاب المطالبة (ترحيل 061)
  bankName: string;
  bankIban: string;
};

/** الشكل الموحّد الذي يستهلكه DocumentSheet (المعاينة + PDF). */
export type DocumentData = Omit<DocumentInput, "id"> & {
  id?: string;
  status: "draft" | "confirmed" | "superseded";
  serialNumber: string | null;
  revision: number;
  settings: Settings;
};

export type PdfMode = "full" | "clean";
