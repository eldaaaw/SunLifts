"use client";
/** طلب لمسارات الصيانة الوقائية: يعيد JSON أو يرمي رسالة الخادم العربية */
export async function pmFetch<T = unknown>(url: string, method: string, body?: object | FormData): Promise<T> {
  const form = body instanceof FormData;
  let res: Response;
  try { res = await fetch(url, { method, headers: body && !form ? { "Content-Type": "application/json" } : undefined, body: form ? body : body && JSON.stringify(body) }); }
  catch { throw new Error("تعذّر الاتصال. تحقق من الشبكة ثم أعد المحاولة."); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((Array.isArray(j.issues) ? j.issues[0]?.message : null) ?? j.error ?? "تعذّر التنفيذ");
  return j as T;
}
