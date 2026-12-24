import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";

/**
 * أرقام الصفحات الظاهرة: كلها إن كانت 5 فأقل، وإلا الأولى والأخيرة والحالية وجاراتها (siblings) ونقاط مكان الفجوات.
 * فجوة صفحة واحدة تُعرض رقماً لا نقاطاً (لا معنى لنقاط تخفي رقماً واحداً).
 */
export function pageItems(page: number, pages: number, siblings = 1): (number | "gap")[] {
  if (pages <= 5) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set([1, pages]);
  for (let p = page - siblings; p <= page + siblings; p++) if (p >= 1 && p <= pages) keep.add(p);
  const sorted = [...keep].sort((a, b) => a - b), out: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    const prev = sorted[i - 1];
    if (prev !== undefined && p - prev === 2) out.push(prev + 1);
    else if (prev !== undefined && p - prev > 2) out.push("gap");
    out.push(p);
  });
  return out;
}

/** التنقل بين صفحات قائمة: السابق والتالي على الطرفين، وأرقام الصفحات بينهما (أقل على الجوال: الحالية وحدها بين الأولى والأخيرة) */
export function PageNav({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  const list = (siblings: number, className: string) => (
    <PaginationContent className={className}>
      {pageItems(page, pages, siblings).map((p, i) => (
        <PaginationItem key={p === "gap" ? `gap-${i}` : p}>
          {p === "gap" ? <PaginationEllipsis /> : (
            <PaginationLink href={href(p)} isActive={p === page} aria-label={p === page ? `الصفحة ${p}، الحالية` : `الصفحة ${p}`}>{p}</PaginationLink>
          )}
        </PaginationItem>
      ))}
    </PaginationContent>
  );
  return (
    <Pagination>
      <PaginationPrevious href={page > 1 ? href(page - 1) : undefined} />
      {list(0, "sm:hidden")}
      {list(1, "hidden sm:flex")}
      <PaginationNext href={page < pages ? href(page + 1) : undefined} />
    </Pagination>
  );
}
