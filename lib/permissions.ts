// الصلاحيات (بلا اعتماد على الخادم: تُستخدم في الواجهة وفي الخادم)
export const PERMISSIONS = [
  { key: "visits.view", label: "عرض الزيارات الدورية", group: "الصيانة الوقائية" },
  { key: "visits.manage", label: "جدولة الزيارات وفحصها وإنهاؤها", group: "الصيانة الوقائية" },
  { key: "tickets.view", label: "البلاغات (عرض ومتابعة)", group: "الصيانة الوقائية" },
  { key: "tickets.dispatch", label: "توزيع البلاغات (تكليف وأهمية وتصعيد)", hint: "يتلقى تصعيد المستوى الثاني عند تجاوز المهلة", group: "الصيانة الوقائية" },
  { key: "inventory.view", label: "عرض مخزون قطع الغيار", group: "قطع الغيار" },
  { key: "inventory.manage", label: "إدارة القطع واستلامها وتسوية الجرد", hint: "حجز القطع للبلاغات وصرفها لكل من يتابع البلاغات", group: "قطع الغيار" },
  { key: "dashboard.view", label: "لوحة المعلومات", group: "عام" },
  // أقسام أرقام المنشأة في ملخص الأعمال (البطاقات التشغيلية تتبع صلاحياتها المعتادة)
  { key: "dashboard.financial", label: "ملخص الأعمال: البطاقات المالية", group: "ملخص الأعمال" },
  { key: "dashboard.charts", label: "ملخص الأعمال: الرسوم البيانية والإحصائيات", group: "ملخص الأعمال" },
  { key: "dashboard.expiring", label: "ملخص الأعمال: تنبيهات العقود", group: "ملخص الأعمال" },
  { key: "tasks.view", label: "المهام (عرض وإضافة وإنجاز)", group: "عام" },
  { key: "team.view", label: "فريق العمل (دليل الموظفين وأرقامهم)", group: "عام" },
  { key: "reports.view", label: "تحميل التقارير", group: "عام" },
  { key: "contracts.view", label: "عرض العقود", group: "العقود" },
  { key: "contracts.create", label: "إنشاء العقود (ونسخها وتجديدها واستيرادها)", group: "العقود" },
  { key: "contracts.edit", label: "تعديل العقود وإعداداتها", group: "العقود" },
  { key: "contracts.approve", label: "اعتماد العقود", group: "العقود" },
  { key: "contracts.export", label: "تحميل العقود PDF", group: "العقود" },
  { key: "contracts.cancel", label: "إلغاء العقد", group: "العقود" },
  { key: "contracts.delete", label: "حذف العقد نهائياً", group: "العقود" },
  { key: "payments.manage", label: "حالة السداد والتذكير ورفع المعاملة في الدفاع المدني", group: "العقود" },
  { key: "payments.edit", label: "تعديل المطالبات والتحصيلات المسجلة", group: "العقود" },
  { key: "payments.delete", label: "حذف المطالبات والتحصيلات", group: "العقود" },
  { key: "payments.opening", label: "تسجيل المسدَّد خارج النظام (رصيد افتتاحي أو استثناء بسبب مكتوب ورقم سري)", hint: "يغيّر حالة السداد دون تحصيل في السجل المالي، فيُطلب سبب ورقم سري ويُسجَّل في سجل العمليات", group: "العقود" },
  { key: "purchases.view", label: "عرض الفواتير الضريبية والموردين", group: "المالية" },
  { key: "purchases.create", label: "تسجيل الفواتير الضريبية واستيرادها", group: "المالية" },
  { key: "purchases.edit", label: "تعديل الفواتير الضريبية", group: "المالية" },
  { key: "purchases.delete", label: "حذف الفواتير الضريبية", group: "المالية" },
  { key: "purchases.export", label: "تصدير الفواتير الضريبية (Excel وPDF)", group: "المالية" },
  { key: "payroll.view", label: "عرض الرواتب وأرصدة الموظفين", group: "المالية" },
  { key: "payroll.create", label: "إضافة موظف وتسجيل إضافي وبدل مناوبة ومكافأة وخصم", group: "المالية" },
  { key: "payroll.edit", label: "تعديل بيانات الموظف وراتبه وإعدادات الرواتب", group: "المالية" },
  { key: "payroll.delete", label: "حذف حركات الرواتب والموظفين", group: "المالية" },
  { key: "payroll.export", label: "تصدير كشوف الحساب ومسير الرواتب", group: "المالية" },
  { key: "payroll.approve", label: "إثبات رواتب الشهر وصرف المبالغ واعتماد الإضافي وإقفال الشهر", group: "المالية" },
  { key: "accounts.view", label: "عرض الحسابات الجارية والعهد والتحصيلات", group: "المالية" },
  { key: "accounts.create", label: "تسجيل حركات الحسابات والعهد وتحويل المطالبات", group: "المالية" },
  { key: "accounts.edit", label: "تعديل الأشخاص وحركاتهم", group: "المالية" },
  { key: "accounts.delete", label: "حذف الحركات والعهد والأشخاص وإلغاء تحويل المطالبات", group: "المالية" },
  { key: "accounts.export", label: "تصدير كشوف الحسابات والتحصيلات", group: "المالية" },
  { key: "payroll.self", label: "عرض راتبي (راتب المستخدم نفسه ومستحقاته والمتبقي له)", group: "المالية" },
  { key: "payroll.overtime", label: "تسجيل إضافي لفريقه (بالساعات فقط، بلا مبالغ ولا رواتب)", group: "المالية" },
  // عروض الأسعار والمكتبة: بطاقة واحدة في إدارة الأدوار، وصف تحت الصف لما يحتاج توضيحاً.
  // المكتبة ثلاث درجات: الوصول (تصفّح واختيار) ← الإضافة ← الإدارة؛ الأعلى يتضمن الأدنى (LIBRARY_VIEW / LIBRARY_ADD)
  { key: "quotes.view", label: "عرض عروض الأسعار", group: "عروض الأسعار والمكتبة" },
  { key: "quotes.create", label: "إنشاء عروض الأسعار ونسخها", group: "عروض الأسعار والمكتبة" },
  { key: "quotes.edit", label: "تعديل عروض الأسعار وحذف مسوداتها", group: "عروض الأسعار والمكتبة" },
  { key: "quotes.approve", label: "اعتماد عروض الأسعار", group: "عروض الأسعار والمكتبة" },
  { key: "quotes.delete", label: "حذف عروض الأسعار نهائياً", group: "عروض الأسعار والمكتبة" },
  { key: "quotes.export", label: "تحميل عروض الأسعار PDF", group: "عروض الأسعار والمكتبة" },
  { key: "quotes.track", label: "تغيير حالة العرض (إرسال/تعميد) وربطه بعقد", group: "عروض الأسعار والمكتبة" },
  { key: "execution.manage", label: "متابعة التنفيذ", hint: "تحديث حالة بنود العروض المعمَّدة ونسبة إنجازها وملاحظاتها، وجدولة زيارات التركيب", group: "عروض الأسعار والمكتبة" },
  { key: "costs.view", label: "رؤية التكلفة والربح (النسخة الداخلية)", group: "عروض الأسعار والمكتبة" },
  { key: "catalog.view", label: "الوصول للمكتبة", hint: "تصفّح مكتبة البنود واختيار بنودها في عروض الأسعار", group: "عروض الأسعار والمكتبة" },
  { key: "catalog.add", label: "إضافة بنود للمكتبة", hint: "يسمح بحفظ أصناف جديدة في المكتبة لاستخدامها في عروض الأسعار", group: "عروض الأسعار والمكتبة" },
  { key: "catalog.manage", label: "إدارة المكتبة", hint: "تعديل البنود وحذفها، ووحدات القياس، وقالب المعاينة", group: "عروض الأسعار والمكتبة" },
  { key: "inspections.view", label: "عرض معاينات المواقع", group: "المعاينات" },
  { key: "inspections.edit", label: "إنشاء المعاينات وتعديلها وحذفها ورفع صورها", group: "المعاينات" },
  { key: "inspections.export", label: "تحميل تقارير المعاينات PDF", group: "المعاينات" },
  { key: "agents.view", label: "عرض المناديب والعمولات", group: "المناديب" },
  { key: "agents.manage", label: "إدارة المناديب وتسجيل دفعات العمولات", group: "المناديب" },
  { key: "clients.manage", label: "العملاء (عرض وتعديل ودمج)", group: "البيانات" },
  { key: "portal.manage", label: "بوابة العملاء (دعوة ملاك المباني وإلغاء وصولهم)", hint: "إتاحة المستحقات المالية في البوابة تتطلب أيضاً صلاحية المطالبات المالية", group: "البيانات" },
  { key: "users.manage", label: "إدارة المستخدمين والأدوار وسجل العمليات", group: "الإدارة" },
] as const;

export type Perm = (typeof PERMISSIONS)[number]["key"];

/** صفوف «صلاحيات ملخص الأعمال» في إدارة الأدوار: العنوان والوصف كما يظهران */
export const DASHBOARD_GROUP = "ملخص الأعمال";
export const DASHBOARD_PERMS: { key: Perm; title: string; hint: string }[] = [
  { key: "dashboard.financial", title: "البطاقات المالية", hint: "عرض العمولات، عروض الأسعار، وقيمة العقود" },
  { key: "dashboard.charts", title: "الرسوم البيانية والإحصائيات", hint: "عرض حالات العقود وعروض الأسعار والرسوم الدائرية والقيمة الشهرية" },
  { key: "dashboard.expiring", title: "تنبيهات العقود", hint: "عرض العقود التي تنتهي خلال 60 يوماً" },
];
export const PERM_KEYS = PERMISSIONS.map((p) => p.key) as string[];
/** وصف الصلاحية تحت عنوانها في إدارة الأدوار (إن وُجد) */
export const permHint = (p: (typeof PERMISSIONS)[number]): string | undefined => ("hint" in p ? p.hint : undefined);

/* ---------------- مصفوفة الصلاحيات (الأقسام × الإجراءات) ----------------
   كل خانة مفتاح صلاحية يفرضه الخادم. الخانات التي يحكمها مفتاح واحد في قسم ما (مثل «إنشاء وتعديل وحذف» العملاء)
   تتبدّل معاً، والخانة غير الموجودة لا تنطبق على القسم. «إضافية» = صلاحيات خاصة بالقسم خارج الأعمدة الستة. */
export const ACTIONS = ["view", "create", "edit", "delete", "export", "approve"] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<Action, string> = { view: "عرض", create: "إنشاء", edit: "تعديل", delete: "حذف", export: "تصدير", approve: "اعتماد" };
export type MatrixRow = { key: string; label: string; section: string; cells: Partial<Record<Action, Perm>>; extras?: { perm: Perm; label: string; standalone?: boolean }[]; hint?: string };
export const MATRIX: MatrixRow[] = [
  { key: "contracts", section: "المبيعات", label: "العقود", hint: "التصدير: تحميل العقد وملحقاته PDF. الحذف: حذف العقد نهائياً",
    cells: { view: "contracts.view", create: "contracts.create", edit: "contracts.edit", delete: "contracts.delete", export: "contracts.export", approve: "contracts.approve" },
    extras: [{ perm: "contracts.cancel", label: "إلغاء العقد" }] },
  { key: "quotes", section: "المبيعات", label: "عروض الأسعار", hint: "الحذف: حذف العرض نهائياً (المسودات تُحذف مع التعديل)",
    cells: { view: "quotes.view", create: "quotes.create", edit: "quotes.edit", delete: "quotes.delete", export: "quotes.export", approve: "quotes.approve" },
    // «التكلفة والربح» تخص العقود أيضاً (تكاليف العقد)، فلا تتطلب عرض العروض
    extras: [{ perm: "quotes.track", label: "حالة العرض والتعميد والربط بعقد" }, { perm: "costs.view", label: "التكلفة والربح", standalone: true }, { perm: "execution.manage", label: "متابعة التنفيذ" }] },
  { key: "catalog", section: "المبيعات", label: "مكتبة البنود",
    cells: { view: "catalog.view", create: "catalog.add", edit: "catalog.manage", delete: "catalog.manage" } },
  { key: "clients", section: "المبيعات", label: "العملاء", hint: "مفتاح واحد: العرض والتعديل والدمج",
    cells: { view: "clients.manage", create: "clients.manage", edit: "clients.manage", delete: "clients.manage" },
    extras: [{ perm: "portal.manage", label: "بوابة العملاء" }] },
  { key: "agents", section: "المبيعات", label: "المناديب والعمولات",
    cells: { view: "agents.view", create: "agents.manage", edit: "agents.manage", delete: "agents.manage", approve: "agents.manage" } },
  { key: "inspections", section: "التشغيل", label: "معاينات المواقع",
    cells: { view: "inspections.view", create: "inspections.edit", edit: "inspections.edit", delete: "inspections.edit", export: "inspections.export" } },
  { key: "visits", section: "التشغيل", label: "الزيارات الدورية",
    cells: { view: "visits.view", create: "visits.manage", edit: "visits.manage", approve: "visits.manage" } },
  { key: "tickets", section: "التشغيل", label: "البلاغات", cells: { view: "tickets.view", create: "tickets.view", edit: "tickets.view" },
    extras: [{ perm: "tickets.dispatch", label: "توزيع البلاغات" }] },
  { key: "inventory", section: "التشغيل", label: "قطع الغيار", hint: "الإنشاء والتعديل: القطع واستلام الكميات وتسوية الجرد",
    cells: { view: "inventory.view", create: "inventory.manage", edit: "inventory.manage" } },
  { key: "tasks", section: "التشغيل", label: "المهام", cells: { view: "tasks.view", create: "tasks.view", edit: "tasks.view" } },
  { key: "team", section: "التشغيل", label: "فريق العمل", cells: { view: "team.view" } },
  { key: "payments", section: "المالية", label: "المطالبات المالية والسداد", hint: "التعديل: تصحيح مطالبة أو تحصيل مسجّل (المبلغ والتاريخ والبيان)",
    cells: { view: "payments.manage", create: "payments.manage", edit: "payments.edit", delete: "payments.delete" },
    extras: [{ perm: "payments.opening", label: "المسدَّد خارج النظام" }] },
  { key: "purchases", section: "المالية", label: "الفواتير الضريبية والموردون", hint: "الإنشاء يشمل الاستيراد من Excel",
    cells: { view: "purchases.view", create: "purchases.create", edit: "purchases.edit", delete: "purchases.delete", export: "purchases.export" } },
  { key: "accounts", section: "المالية", label: "الحسابات الجارية والعهد", hint: "تحويل المطالبات إلى أشخاص، والسلف والدفع عنّا، والعهد وتصفيتها، والتحصيلات",
    cells: { view: "accounts.view", create: "accounts.create", edit: "accounts.edit", delete: "accounts.delete", export: "accounts.export" } },
  { key: "payroll", section: "المالية", label: "الرواتب", hint: "التعديل: تصحيح أي حركة (التاريخ والمبلغ والساعات). الاعتماد: إثبات الرواتب والصرف واعتماد إضافي المشرفين وإقفال الشهر",
    cells: { view: "payroll.view", create: "payroll.create", edit: "payroll.edit", delete: "payroll.delete", export: "payroll.export", approve: "payroll.approve" },
    // لا تتطلبان عرض الرواتب: كل موظف يرى راتبه هو، والمشرف يسجّل ساعات فريقه بلا مبالغ
    extras: [{ perm: "payroll.self", label: "عرض راتبي", standalone: true }, { perm: "payroll.overtime", label: "تسجيل إضافي لفريقه", standalone: true }] },
  { key: "dashboard", section: "عام", label: "لوحة المعلومات", cells: { view: "dashboard.view" } },
  { key: "reports", section: "عام", label: "التقارير", cells: { export: "reports.view" } },
  { key: "users", section: "عام", label: "المستخدمون والأدوار وسجل العمليات", cells: { view: "users.manage", create: "users.manage", edit: "users.manage", delete: "users.manage" } },
];

/** درجات المكتبة: كل درجة تتضمن ما دونها (من يدير المكتبة يصل إليها ويضيف إليها) */
export const LIBRARY_VIEW: Perm[] = ["catalog.view", "catalog.add", "catalog.manage"];
export const LIBRARY_ADD: Perm[] = ["catalog.add", "catalog.manage"];
/** تبعيات المفاتيح في إدارة الأدوار: تشغيل مفتاح يشغّل ما يحتاجه، وإيقافه يوقف ما يعتمد عليه */
// + كل إجراء في قسم من المصفوفة يتطلب «عرض» القسم نفسه (تشغيل «تعديل العقود» يشغّل «عرض العقود»)
export const PERM_REQUIRES: Partial<Record<Perm, Perm[]>> = (() => {
  const req: Partial<Record<Perm, Perm[]>> = { "catalog.add": ["catalog.view"], "catalog.manage": ["catalog.view"] };
  for (const r of MATRIX) {
    const view = r.cells.view;
    if (!view) continue;
    for (const p of [...Object.values(r.cells), ...(r.extras ?? []).filter((x) => !x.standalone).map((x) => x.perm)]) {
      if (p && p !== view && !(req[p] ?? []).includes(view)) req[p] = [...(req[p] ?? []), view];
    }
  }
  return req;
})();
export const isPerm = (v: unknown): v is Perm => PERM_KEYS.includes(v as string);

export type SessionUser = {
  id: string; username: string; displayName: string; roleId: string; roleName: string;
  isAdmin: boolean; permissions: string[];
  /** كلمة مرور وضعها المدير: تُغيَّر قبل أي صفحة أخرى (ترحيل 006) */
  mustChangePassword?: boolean;
};
/** المدير يملك كل الصلاحيات دائماً */
export const can = (u: Pick<SessionUser, "isAdmin" | "permissions"> | null | undefined, perm: Perm) =>
  !!u && (u.isAdmin || u.permissions.includes(perm));
/** يملك إحدى الصلاحيات (مثل LIBRARY_VIEW) */
export const canAny = (u: Pick<SessionUser, "isAdmin" | "permissions"> | null | undefined, perms: Perm[]) => perms.some((p) => can(u, p));
