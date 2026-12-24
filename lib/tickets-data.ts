import { pool } from "./db";
import type { TicketClient, TicketElevator } from "./tickets";
import { BUILDING_DISPLAY, elevatorLabel } from "./assets";

/**
 * العملاء ومصاعدهم لنموذج البلاغ: المصاعد المسجلة (المباني والمصاعد) وحدها (ترحيل 059).
 * استثناء مؤقت: عقد فعّال لم يُربط به أي مصعد بعد (عقد قديم قيد المراجعة في elevator_reconciliation) تظهر له مصاعد
 * مؤقتة بعدده المكتوب (معرّفها «root:n»، تُحفظ في البلاغ بعقده دون مصعد) إلى أن تُختار مصاعده.
 */
export async function listTicketClients(): Promise<TicketClient[]> {
  const { rows } = await pool.query(
    `select c.id, c.name, c.phone, c.address,
            coalesce(json_agg(json_build_object('root', d.root_id, 'serial', d.serial_number, 'location', d.project_location, 'count', d.meta->>'elevatorsCount')
                     order by d.issue_date desc) filter (where d.root_id is not null
                       and not exists (select 1 from contract_elevators_link l where l.contract_root_id = d.root_id)), '[]') unlinked_sites
       from clients c
       left join lateral (
         select distinct on (x.root_id) x.root_id, x.serial_number, x.project_location, x.meta, x.issue_date
           from documents x left join contract_tracking t on t.root_id = x.root_id
          where x.client_id = c.id and x.doc_type = 'contract' and x.status = 'confirmed' and coalesce(t.state, 'active') = 'active'
          order by x.root_id, x.revision desc
       ) d on true
      group by c.id order by c.name`
  );
  // المصاعد المسجلة (المباني والمصاعد) مع عقد كل مصعد: أحدث عقد معتمد فعّال يشمله
  const registered = (await pool.query(
    `select b.client_id, e.id, ${BUILDING_DISPLAY} as building, e.name_or_number,
            (select l.contract_root_id from contract_elevators_link l
               join lateral (select status from documents where root_id = l.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
               left join contract_tracking t on t.root_id = l.contract_root_id
              where l.elevator_id = e.id order by (d.status = 'confirmed' and coalesce(t.state, 'active') = 'active') desc limit 1) as contract_root_id
       from elevators e join buildings b on b.id = e.building_id order by b.name, b.label, e.name_or_number`)).rows;
  const byClient = new Map<string, TicketElevator[]>();
  for (const e of registered) (byClient.get(e.client_id) ?? byClient.set(e.client_id, []).get(e.client_id)!)
    .push({ id: e.id, elevatorId: e.id, label: elevatorLabel(e.building, e.name_or_number), contractRootId: e.contract_root_id ?? undefined });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone ?? "",
    // المسجّلة، ثم المؤقتة لعقود فعّالة بلا مصاعد مرتبطة بعد (قيد المراجعة)
    elevators: [...(byClient.get(r.id) ?? []), ...(r.unlinked_sites as { root: string; serial: string | null; location: string | null; count: string | null }[]).flatMap((s) => {
      const place = s.location?.trim() || r.address?.trim() || `موقع العقد ${s.serial ?? ""}`.trim();
      const n = Math.min(100, Math.max(1, Number.parseInt(s.count ?? "", 10) || 1));
      return Array.from({ length: n }, (_, i) => ({ id: `${s.root}:${i + 1}`, label: n > 1 ? `${place} — مصعد ${i + 1}` : place, contractRootId: s.root }));
    })],
  }));
}
