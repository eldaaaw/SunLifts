/** بحث عربي متسامح: يتجاهل التشكيل والتطويل والهمزات (أإآ=ا) والتاء المربوطة (ة=ه) والألف المقصورة (ى=ي) والأرقام الهندية. آمن للمتصفح. */
export function normalizeAr(s: string): string {
  return (s ?? "")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ء/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toLowerCase().replace(/\s+/g, " ").trim();
}

/** كل كلمات الاستعلام موجودة في النص (بأي ترتيب). استعلام فارغ = لا تطابق. */
export function matchesAll(haystackNorm: string, queryNorm: string): boolean {
  if (!queryNorm) return false;
  return queryNorm.split(" ").every((t) => haystackNorm.includes(t));
}

/** تصفية وترتيب: ما يبدأ نصه بالاستعلام أولاً ثم ما تظهر الكلمة فيه أبكر. */
export function searchItems<T>(items: T[], query: string, texts: (t: T) => string[], limit = 8): T[] {
  const q = normalizeAr(query);
  if (!q) return [];
  const scored: { t: T; s: number }[] = [];
  for (const t of items) {
    const parts = texts(t).map(normalizeAr);
    const hay = parts.join(" ");
    if (!matchesAll(hay, q)) continue;
    const first = parts[0] ?? "";
    scored.push({ t, s: first.startsWith(q) ? 0 : first.includes(q) ? 1 : 2 });
  }
  return scored.sort((a, b) => a.s - b.s).slice(0, limit).map((x) => x.t);
}

/** الحرف الأول للصورة الرمزية بلا «ال»: الباشا => ب */
export function nameInitial(name: string): string {
  const n = (name ?? "").trim();
  return (/^ال./.test(n) ? n.slice(2) : n).charAt(0);
}
