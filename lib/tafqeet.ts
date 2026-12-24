// تفقيط المبالغ بالعربية: 1300 => "ألف وثلاثمائة ريال فقط لا غير"
const ONES = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const TEENS = ["عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
const TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const HUND = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

function below1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100), r = n % 100;
  if (h) parts.push(HUND[h]);
  if (r) {
    if (r < 10) parts.push(ONES[r]);
    else if (r < 20) parts.push(TEENS[r - 10]);
    else {
      const o = r % 10, t = Math.floor(r / 10);
      parts.push(o ? `${ONES[o]} و${TENS[t]}` : TENS[t]);   // واحد وعشرون
    }
  }
  return parts.join(" و");
}

// 1 => ألف | 2 => ألفان | 3..10 => ثلاثة آلاف | 11+ => أحد عشر ألف
function group(n: number, one: string, two: string, plural: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return n <= 10 ? `${below1000(n)} ${plural}` : `${below1000(n)} ${one}`;
}

export function tafqeetInt(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "صفر";
  const m = Math.floor(n / 1_000_000), t = Math.floor((n % 1_000_000) / 1000), r = n % 1000;
  const parts: string[] = [];
  if (m) parts.push(group(m, "مليون", "مليونان", "ملايين"));
  if (t) parts.push(group(t, "ألف", "ألفان", "آلاف"));
  if (r) parts.push(below1000(r));
  return parts.join(" و");
}

/** مبلغ بالريال السعودي بصيغة العقد: "... ريال فقط لا غير" */
export function tafqeetSar(amount: number): string {
  const total = Math.round(Math.abs(amount) * 100);
  const riyals = Math.floor(total / 100), halalas = total % 100;
  let s = `${tafqeetInt(riyals)} ريال`;
  if (halalas) s += ` و${tafqeetInt(halalas)} هللة`;
  return `${s} فقط لا غير`;
}
