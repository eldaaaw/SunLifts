import { pool } from "./db";
import { HttpError } from "./errors";
import { DEFAULT_OPTIONS, OPTION_KINDS, OPTION_MAX_LEN, normalizeOption, type FieldOptions, type OptionKind } from "./options-defaults";

/** كل الخيارات مجمّعة حسب النوع، بترتيب الإضافة */
export async function listOptions(): Promise<FieldOptions> {
  const out = Object.fromEntries(OPTION_KINDS.map((k) => [k, [] as string[]])) as FieldOptions;
  const { rows } = await pool.query(`select kind, value from field_options order by seq`);
  for (const r of rows) if (r.kind in out) out[r.kind as OptionKind].push(r.value);
  // نوع بلا ترحيله بعد (قاعدة قديمة): قيمه الافتراضية، فلا ينكسر النموذج
  for (const k of OPTION_KINDS) if (!out[k].length) out[k] = [...DEFAULT_OPTIONS[k]];
  return out;
}

/** إضافة خيار (إن وُجد مسبقاً يُعاد كما هو بلا تكرار) */
export async function addOption(kind: string, raw: string): Promise<{ kind: OptionKind; value: string }> {
  if (!OPTION_KINDS.includes(kind as OptionKind)) throw new HttpError(400, "نوع الخيار غير صالح");
  const value = normalizeOption(raw ?? "");
  if (!value) throw new HttpError(400, "القيمة مطلوبة");
  if (value.length > OPTION_MAX_LEN) throw new HttpError(400, `القيمة طويلة جداً (الحد ${OPTION_MAX_LEN} حرفاً)`);
  await pool.query(`insert into field_options (kind, value) values ($1,$2) on conflict (tenant_id, kind, value) do nothing`, [kind, value]);
  return { kind: kind as OptionKind, value };
}
