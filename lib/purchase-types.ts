// أنواع الفواتير الضريبية (المشتريات) والموردين: مشتركة بين الخادم والواجهة
export type Supplier = { id: string; name: string; vatNumber: string; invoices: number };

export type PurchaseInvoice = {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;          // YYYY-MM-DD
  supplierId: string;
  supplierName: string;
  supplierVat: string;
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  total: number;
  notes: string;
  createdByName: string | null;
  createdAt: string;
};

export type PurchaseTotals = { count: number; subtotal: number; vat: number; total: number };

/** مرشحات القائمة والتصدير: من/إلى (YYYY-MM-DD)، والبحث (رقم الفاتورة أو المورد أو رقمه الضريبي) */
export type PurchaseFilter = { from?: string; to?: string; q?: string };

export type PurchaseInput = {
  invoiceNumber: string; invoiceDate: string; subtotal: number; notes: string;
  supplierName: string; supplierVat: string;
};

/** نتيجة معاينة الاستيراد أو تنفيذه */
export type ImportReport = {
  total: number;                                   // صفوف البيانات في الملف
  valid: number;                                   // ما سيُستورد (أو استُورد)
  imported: number;                                // 0 في المعاينة
  preview: { row: number; date: string; number: string; supplier: string; vat: string; subtotal: number; tax: number; total: number; newSupplier: boolean }[];
  errors: { row: number; message: string }[];
  duplicates: { row: number; number: string; supplier: string }[];
  newSuppliers: string[];
  missingColumns: string[];
};

/** أعمدة ملف الاستيراد (القالب) بترتيبها */
export const IMPORT_COLUMNS = ["تاريخ الفاتورة", "رقم الفاتورة", "اسم المورد", "الرقم الضريبي للمورد", "المبلغ قبل الضريبة", "الضريبة", "الإجمالي", "ملاحظات"] as const;
export const IMPORT_MAX_BYTES = 3 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 3000;

/** «فاتورة واحدة»، «فاتورتان»، «3 فواتير»، «11 فاتورة» */
export function invoicesPhrase(n: number): string {
  if (n === 1) return "فاتورة واحدة";
  if (n === 2) return "فاتورتان";
  return n >= 3 && n <= 10 ? `${n} فواتير` : `${n} فاتورة`;
}
