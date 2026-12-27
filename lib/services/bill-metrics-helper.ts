export interface BillRelationTargetHop {
  relation_type: string;
  target_bill?: {
    approval_status: string;
  } | null;
}

export interface BillRelationNode {
  relation_type: string;
  target_bill?: {
    approval_status: string;
    outgoing_relations?: BillRelationTargetHop[] | null;
  } | null;
}

export interface BillForMetrics {
  approval_status: string;
  outgoing_relations?: BillRelationNode[] | null;
}

export interface BillMetricsSummary {
  total_bills: number;
  bills_presentado: number;
  bills_en_comision: number;
  bills_aprobado: number;
  bills_rechazado: number;
  bills_retirado_por_autor: number;
  bills_en_proceso: number;
  bills_remitido_al_senado: number;
  approval_rate: number | null;
}

const PROPAGATION_RELATIONS = new Set(["REMITIDO_A_SENADO", "ACUMULADO_EN"]);

const MILESTONE_RANK: Record<string, number> = {
  APROBADO: 1,
  AUTOGRAFA: 2,
  PUBLICADO: 3,
};

const APPROVED_STATUSES = new Set([
  "APROBADO",
  "PUBLICADO",
  "AUTOGRAFA",
  "APROBADO_PRIMERA_VOTACION",
]);

const REJECTED_STATUSES = new Set(["AL_ARCHIVO", "DECRETO_ARCHIVO"]);

/**
 * Resuelve el estado legislativo efectivo de un expediente considerando su
 * trazabilidad bicameral (ej. un -CD remitido o acumulado en un -S que luego
 * fue aprobado, convertido en autógrafa o publicado en El Peruano).
 */
export function resolveEffectiveBillApprovalStatus(
  bill: BillForMetrics,
): string {
  let bestStatus = bill.approval_status;
  let bestRank = MILESTONE_RANK[bestStatus] ?? 0;

  const relations = bill.outgoing_relations ?? [];
  for (const rel of relations) {
    if (!PROPAGATION_RELATIONS.has(rel.relation_type)) continue;
    const target = rel.target_bill;
    if (!target) continue;

    const targetRank = MILESTONE_RANK[target.approval_status] ?? 0;
    if (targetRank > bestRank) {
      bestRank = targetRank;
      bestStatus = target.approval_status;
    }

    // Segundo salto: -CD acumulado en otro -CD que luego fue remitido a un -S
    const secondHop = target.outgoing_relations ?? [];
    for (const hop of secondHop) {
      if (!PROPAGATION_RELATIONS.has(hop.relation_type)) continue;
      const hopTarget = hop.target_bill;
      if (!hopTarget) continue;
      const hopRank = MILESTONE_RANK[hopTarget.approval_status] ?? 0;
      if (hopRank > bestRank) {
        bestRank = hopRank;
        bestStatus = hopTarget.approval_status;
      }
    }
  }

  return bestStatus;
}

/**
 * Fuente única de verdad matemática para métricas de proyectos de ley de un legislador.
 * - `REMITIDO_AL_SENADO` sin sanción final en Senado cuenta en `bills_en_proceso` (criterio estricto).
 * - Si el expediente `-S` vinculado llega a `APROBADO` / `AUTOGRAFA` / `PUBLICADO`,
 *   el crédito se propaga al autor original de `-CD`.
 */
export function computeBillMetricsSummary(
  bills: BillForMetrics[],
): BillMetricsSummary {
  const total_bills = bills.length;
  let bills_presentado = 0;
  let bills_en_comision = 0;
  let bills_aprobado = 0;
  let bills_rechazado = 0;
  let bills_retirado_por_autor = 0;
  let bills_remitido_al_senado = 0;

  for (const bill of bills) {
    if (bill.approval_status === "PRESENTADO") bills_presentado++;
    if (bill.approval_status === "EN_COMISION") bills_en_comision++;
    if (bill.approval_status === "REMITIDO_AL_SENADO") {
      bills_remitido_al_senado++;
    }

    const effectiveStatus = resolveEffectiveBillApprovalStatus(bill);

    if (APPROVED_STATUSES.has(effectiveStatus)) {
      bills_aprobado++;
    } else if (REJECTED_STATUSES.has(effectiveStatus)) {
      bills_rechazado++;
    } else if (effectiveStatus === "RETIRADO_POR_AUTOR") {
      bills_retirado_por_autor++;
    }
  }

  const bills_en_proceso = Math.max(
    0,
    total_bills - bills_aprobado - bills_rechazado - bills_retirado_por_autor,
  );
  const approval_rate =
    total_bills > 0
      ? Number(((bills_aprobado / total_bills) * 100).toFixed(2))
      : null;

  return {
    total_bills,
    bills_presentado,
    bills_en_comision,
    bills_aprobado,
    bills_rechazado,
    bills_retirado_por_autor,
    bills_en_proceso,
    bills_remitido_al_senado,
    approval_rate,
  };
}
