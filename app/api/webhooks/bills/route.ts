import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { createId } from "@paralleldrive/cuid2";
import type { billrelationtype, chambertype } from "@/prisma/generated/client";
import { computeBillMetricsSummary } from "@/lib/services/bill-metrics-helper";

const VALID_RELATION_TYPES = new Set<billrelationtype>([
  "REMITIDO_A_SENADO",
  "ACUMULADO_EN",
  "ACTUALIZACION_DE",
]);

interface IncomingBillRelation {
  source_number: string;
  target_number: string;
  relation_type: billrelationtype;
}

function inferBillChamberFromNumber(number: string): chambertype {
  const normalized = number.toUpperCase().trim();
  if (
    normalized.endsWith("-CD") ||
    normalized.includes("-CD-") ||
    normalized.includes("/CD")
  ) {
    return "DIPUTADOS";
  }
  if (
    normalized.endsWith("-S") ||
    normalized.includes("-S-") ||
    normalized.endsWith("-CS") ||
    normalized.includes("/CS")
  ) {
    return "SENADO";
  }
  return "CONGRESO";
}

/**
 * GET /api/webhooks/bills?period=2026-2031
 * Devuelve un mapa compacto de proyectos guardados para el diffing de Python.
 */
export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get("Authorization");
    const secretKey = process.env.API_SECRET_KEY;

    if (!secretKey || authHeader !== `Bearer ${secretKey}`) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period");

    const bills = await prisma.bill.findMany({
      where: period ? { period } : undefined,
      select: {
        number: true,
        chamber: true,
        approval_status: true,
        proposition_type: true,
        proponent_type: true,
        proponent_entity: true,
        is_multiparty: true,
        title_ai: true,
        summary: true,
        document_url: true,
        legislator_id: true,
        parliamentary_group_id: true,
        legislative_session: true,
        committees: true,
        _count: {
          select: {
            outgoing_relations: true,
            incoming_relations: true,
          },
        },
      },
    });

    const map: Record<string, unknown> = {};
    for (const b of bills) {
      const relationsCount =
        (b._count?.outgoing_relations ?? 0) +
        (b._count?.incoming_relations ?? 0);
      map[b.number] = {
        ...b,
        relations_count: relationsCount,
      };
    }

    return NextResponse.json({
      success: true,
      count: bills.length,
      bills: map,
    });
  } catch (error) {
    console.error("Error en GET bills snapshot:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/webhooks/bills
 * Recibe lotes de proyectos scrapeados, hace upsert y recalcula métricas.
 */
export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("Authorization");
    const secretKey = process.env.API_SECRET_KEY;

    if (!secretKey) {
      return NextResponse.json(
        { error: "API_SECRET_KEY no configurada en el servidor" },
        { status: 500 },
      );
    }

    if (!authHeader || authHeader !== `Bearer ${secretKey}`) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const payload = await request.json();

    if (!Array.isArray(payload)) {
      return NextResponse.json(
        { error: "El payload debe ser un array de proyectos de ley" },
        { status: 400 },
      );
    }

    const results = {
      inserted: 0,
      updated: 0,
      relations_linked: 0,
      skipped_sin_autor: 0,
      errors: [] as string[],
    };

    const affectedLegislatorIds = new Set<string>();
    const pendingRelations: IncomingBillRelation[] = [];
    const updatedTargetBillIds = new Set<string>();

    function parseDateSafe(dateVal: unknown): Date {
      if (!dateVal) return new Date();
      const str = String(dateVal).trim();
      if (str.includes("/")) {
        const parts = str.split("/");
        if (parts.length === 3) {
          const [day, month, year] = parts;
          const parsed = new Date(
            `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T00:00:00.000Z`,
          );
          if (!isNaN(parsed.getTime())) return parsed;
        }
      }
      const d = new Date(str);
      return isNaN(d.getTime()) ? new Date() : d;
    }

    for (const data of payload) {
      try {
        if (!data.number || !data.submission_date) {
          results.errors.push(
            `Faltan campos obligatorios en el proyecto: ${data.number || "desconocido"}`,
          );
          continue;
        }

        const existingBill = await prisma.bill.findUnique({
          where: { number: data.number },
        });

        if (existingBill) {
          const finalLegislatorId =
            data.legislator_id || existingBill.legislator_id;

          if (
            existingBill.legislator_id &&
            finalLegislatorId &&
            existingBill.legislator_id !== finalLegislatorId
          ) {
            affectedLegislatorIds.add(existingBill.legislator_id);
          }
          if (finalLegislatorId) {
            affectedLegislatorIds.add(finalLegislatorId);
          }

          await prisma.bill.update({
            where: { number: data.number },
            data: {
              chamber:
                data.chamber ||
                existingBill.chamber ||
                inferBillChamberFromNumber(data.number),
              title: data.title || existingBill.title,
              summary: data.summary || existingBill.summary,
              approval_status:
                data.approval_status || existingBill.approval_status,
              proposition_type:
                data.proposition_type || existingBill.proposition_type,
              proponent_type:
                data.proponent_type || existingBill.proponent_type,
              proponent_entity:
                data.proponent_entity ?? existingBill.proponent_entity,
              is_multiparty:
                typeof data.is_multiparty === "boolean"
                  ? data.is_multiparty
                  : existingBill.is_multiparty,
              approval_date: data.approval_date
                ? parseDateSafe(data.approval_date)
                : existingBill.approval_date,
              sponsor: data.sponsor || existingBill.sponsor,
              legislator_id: finalLegislatorId,
              committees: data.committees || existingBill.committees,
              document_url: data.document_url || existingBill.document_url,
              title_ai: data.title_ai || existingBill.title_ai,
              parliamentary_group_id: data.is_multiparty
                ? null
                : data.parliamentary_group_id ||
                  existingBill.parliamentary_group_id,
              legislative_session:
                data.legislative_session || existingBill.legislative_session,
              coauthors: data.coauthors || existingBill.coauthors,
              cosponsors: data.cosponsors || existingBill.cosponsors,
              updated_at: new Date(),
            },
          });
          results.updated++;
          if (
            data.approval_status &&
            data.approval_status !== existingBill.approval_status
          ) {
            updatedTargetBillIds.add(existingBill.id);
          }
        } else {
          const createdBill = await prisma.bill.create({
            data: {
              id: createId(),
              number: data.number,
              chamber: data.chamber || inferBillChamberFromNumber(data.number),
              title: data.title,
              summary: data.summary,
              submission_date: parseDateSafe(data.submission_date),
              approval_status: data.approval_status || "PRESENTADO",
              proposition_type: data.proposition_type || null,
              proponent_type: data.proponent_type || null,
              proponent_entity: data.proponent_entity || null,
              is_multiparty: Boolean(data.is_multiparty),
              approval_date: data.approval_date
                ? parseDateSafe(data.approval_date)
                : null,
              sponsor: data.sponsor,
              period: data.period,
              legislative_session: data.legislative_session,
              committees: data.committees,
              document_url: data.document_url,
              title_ai: data.title_ai,
              legislator_id: data.legislator_id || null,
              parliamentary_group_id: data.parliamentary_group_id,
              coauthors: data.coauthors,
              cosponsors: data.cosponsors,
            },
          });
          results.inserted++;
          if (data.legislator_id) {
            affectedLegislatorIds.add(data.legislator_id);
          }
          if (createdBill?.id) {
            updatedTargetBillIds.add(createdBill.id);
          }
        }

        if (Array.isArray(data.relations)) {
          for (const rel of data.relations) {
            if (
              rel &&
              typeof rel.source_number === "string" &&
              typeof rel.target_number === "string" &&
              VALID_RELATION_TYPES.has(rel.relation_type)
            ) {
              pendingRelations.push({
                source_number: rel.source_number.trim(),
                target_number: rel.target_number.trim(),
                relation_type: rel.relation_type,
              });
            }
          }
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Error desconocido";
        results.errors.push(
          `Error procesando proyecto ${data.number}: ${message}`,
        );
      }
    }

    // Persistir relaciones bicamerales (bill_relation) cuando ambos expedientes existen en BD
    if (pendingRelations.length > 0 && prisma.bill_relation) {
      try {
        const numbersNeeded = Array.from(
          new Set(
            pendingRelations.flatMap((r) => [r.source_number, r.target_number]),
          ),
        );
        const matchedBills = await prisma.bill.findMany({
          where: { number: { in: numbersNeeded } },
          select: { id: true, number: true, legislator_id: true },
        });
        const byNumber = new Map(matchedBills.map((b) => [b.number, b]));

        const relationsToCreate: {
          id: string;
          source_bill_id: string;
          target_bill_id: string;
          relation_type: billrelationtype;
        }[] = [];

        for (const rel of pendingRelations) {
          const source = byNumber.get(rel.source_number);
          const target = byNumber.get(rel.target_number);
          if (!source || !target || source.id === target.id) continue;

          relationsToCreate.push({
            id: createId(),
            source_bill_id: source.id,
            target_bill_id: target.id,
            relation_type: rel.relation_type,
          });
          if (source.legislator_id) {
            affectedLegislatorIds.add(source.legislator_id);
          }
        }

        if (relationsToCreate.length > 0) {
          const created = await prisma.bill_relation.createMany({
            data: relationsToCreate,
            skipDuplicates: true,
          });
          results.relations_linked = created?.count ?? relationsToCreate.length;
        }
      } catch (relErr) {
        console.error("Error vinculando relaciones bicamerales:", relErr);
      }
    }

    // Si un expediente destino (-S) cambió de estado o fue creado, propagar recálculo a autores de origen (-CD)
    if (updatedTargetBillIds.size > 0 && prisma.bill_relation?.findMany) {
      try {
        const incoming = await prisma.bill_relation.findMany({
          where: { target_bill_id: { in: Array.from(updatedTargetBillIds) } },
          select: {
            source_bill: {
              select: {
                legislator_id: true,
                incoming_relations: {
                  select: {
                    source_bill: { select: { legislator_id: true } },
                  },
                },
              },
            },
          },
        });
        for (const rel of incoming) {
          if (rel.source_bill?.legislator_id) {
            affectedLegislatorIds.add(rel.source_bill.legislator_id);
          }
          for (const nested of rel.source_bill?.incoming_relations ?? []) {
            if (nested.source_bill?.legislator_id) {
              affectedLegislatorIds.add(nested.source_bill.legislator_id);
            }
          }
        }
      } catch (propErr) {
        console.error(
          "Error resolviendo legisladores vinculados por bill_relation:",
          propErr,
        );
      }
    }

    // Recalcular métricas para los legisladores afectados (incluyendo propagación bicameral)
    for (const legislatorId of affectedLegislatorIds) {
      try {
        const bills = await prisma.bill.findMany({
          where: { legislator_id: legislatorId },
          select: {
            approval_status: true,
            outgoing_relations: {
              select: {
                relation_type: true,
                target_bill: {
                  select: {
                    approval_status: true,
                    outgoing_relations: {
                      select: {
                        relation_type: true,
                        target_bill: {
                          select: { approval_status: true },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        });

        const summary = computeBillMetricsSummary(bills);

        await prisma.legislatormetrics.upsert({
          where: { legislator_id: legislatorId },
          create: {
            legislator_id: legislatorId,
            total_bills: summary.total_bills,
            bills_presentado: summary.bills_presentado,
            bills_en_comision: summary.bills_en_comision,
            bills_aprobado: summary.bills_aprobado,
            bills_rechazado: summary.bills_rechazado,
            bills_retirado_por_autor: summary.bills_retirado_por_autor,
            bills_en_proceso: summary.bills_en_proceso,
            approval_rate: summary.approval_rate,
            total_sessions: 0,
            sessions_present: 0,
            sessions_absent: 0,
            sessions_justified: 0,
            sessions_license: 0,
            attendance_rate: null,
            total_party_changes: 0,
            is_defector: false,
            total_legal_records: 0,
            penal_records: 0,
            ethical_records: 0,
            civil_records: 0,
            administrative_records: 0,
            last_updated: new Date(),
          },
          update: {
            total_bills: summary.total_bills,
            bills_presentado: summary.bills_presentado,
            bills_en_comision: summary.bills_en_comision,
            bills_aprobado: summary.bills_aprobado,
            bills_rechazado: summary.bills_rechazado,
            bills_retirado_por_autor: summary.bills_retirado_por_autor,
            bills_en_proceso: summary.bills_en_proceso,
            approval_rate: summary.approval_rate,
            last_updated: new Date(),
          },
        });
      } catch (metricsErr) {
        console.error(
          `Error actualizando métricas para legislador ${legislatorId}:`,
          metricsErr,
        );
      }
    }

    return NextResponse.json({ success: true, results }, { status: 200 });
  } catch (error) {
    console.error("Error en webhook de bills:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}
