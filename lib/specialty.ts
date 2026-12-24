// تخصص الموظف (آمن للمتصفح): مهندس / فني / إدارة. يُختار لكل مستخدم من صفحة الإدارة، ويُصفّى به دليل «فريق العمل».
// (غير «الفرق»: مجموعات عمل بمشرف وأعضاء، في lib/work-teams.ts)
export type Specialty = "engineer" | "technician" | "admin";
export const SPECIALTIES: Specialty[] = ["engineer", "technician", "admin"];
export const SPECIALTY_LABEL: Record<Specialty, string> = { engineer: "مهندس", technician: "فني", admin: "إدارة" };
/** عنوان شريحة التصفية بالجمع */
export const SPECIALTY_PLURAL: Record<Specialty, string> = { engineer: "مهندسين", technician: "فنيين", admin: "إدارة" };

/** المهن المعروضة عند إضافة موظف (وأي مسمى آخر يُكتب يدوياً، حتى 60 حرفاً) */
export const PROFESSIONS = ["إداري", "مشرف", "مهندس ميكانيكا", "مهندس كهرباء", "فني ميكانيكا", "فني كهرباء", "عامل"] as const;
export const JOB_TITLE_MAX = 60;

/** التخصص المشتق من المهنة لشرائح «فريق العمل»: مهندس… / فني… / إداري؛ غيرها (مشرف، عامل، مسمى مخصص) بلا تخصص */
export function specialtyOfJob(title: string): Specialty | null {
  const t = title.trim();
  return t.startsWith("مهندس") ? "engineer" : t.startsWith("فني") ? "technician" : t.startsWith("إداري") || t.startsWith("اداري") ? "admin" : null;
}
