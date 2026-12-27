import { describe, it, expect } from "vitest";
import {
  computeBillMetricsSummary,
  resolveEffectiveBillApprovalStatus,
} from "@/lib/services/bill-metrics-helper";

describe("bill-metrics-helper - Bicameral Credit Propagation", () => {
  it("mantiene REMITIDO_AL_SENADO en en_proceso mientras el expediente -S no haya sido aprobado ni publicado", () => {
    const bills = [
      {
        approval_status: "REMITIDO_AL_SENADO",
        outgoing_relations: [
          {
            relation_type: "REMITIDO_A_SENADO",
            target_bill: { approval_status: "EN_COMISION" },
          },
        ],
      },
    ];

    expect(resolveEffectiveBillApprovalStatus(bills[0])).toBe(
      "REMITIDO_AL_SENADO",
    );
    const summary = computeBillMetricsSummary(bills);
    expect(summary.total_bills).toBe(1);
    expect(summary.bills_aprobado).toBe(0);
    expect(summary.bills_en_proceso).toBe(1);
    expect(summary.bills_remitido_al_senado).toBe(1);
    expect(summary.approval_rate).toBe(0);
  });

  it("propaga crédito de PUBLICADO desde un -S hacia el -CD origen remitido", () => {
    const bills = [
      {
        approval_status: "REMITIDO_AL_SENADO",
        outgoing_relations: [
          {
            relation_type: "REMITIDO_A_SENADO",
            target_bill: { approval_status: "PUBLICADO" },
          },
        ],
      },
      {
        approval_status: "EN_COMISION",
        outgoing_relations: [],
      },
    ];

    expect(resolveEffectiveBillApprovalStatus(bills[0])).toBe("PUBLICADO");
    const summary = computeBillMetricsSummary(bills);
    expect(summary.total_bills).toBe(2);
    expect(summary.bills_aprobado).toBe(1);
    expect(summary.bills_en_proceso).toBe(1);
    expect(summary.approval_rate).toBe(50);
  });

  it("propaga crédito en 2 saltos para proyectos acumulados (-CD -> -CD -> -S PUBLICADO)", () => {
    const accumulatedBill = {
      approval_status: "REMITIDO_AL_SENADO",
      outgoing_relations: [
        {
          relation_type: "ACUMULADO_EN",
          target_bill: {
            approval_status: "REMITIDO_AL_SENADO",
            outgoing_relations: [
              {
                relation_type: "REMITIDO_A_SENADO",
                target_bill: { approval_status: "PUBLICADO" },
              },
            ],
          },
        },
      ],
    };

    expect(resolveEffectiveBillApprovalStatus(accumulatedBill)).toBe(
      "PUBLICADO",
    );
    const summary = computeBillMetricsSummary([accumulatedBill]);
    expect(summary.bills_aprobado).toBe(1);
    expect(summary.approval_rate).toBe(100);
  });
});
