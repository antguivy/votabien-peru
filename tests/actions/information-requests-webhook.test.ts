import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

interface MockInfoRequest {
  id: string;
  number: string;
  chamber: string;
  period: string;
  summary: string;
  target_entity: string;
  legislator_id: string | null;
  document_code?: string | null;
  document_date?: Date | null;
  legislative_year?: string | null;
  legislative_session?: string | null;
  origin?: string | null;
  target_position?: string | null;
  target_person?: string | null;
  reception_date?: Date | null;
  due_date?: Date | null;
  coauthors_raw?: string | null;
  document_url?: string | null;
}

let dbRequests: Map<string, MockInfoRequest>;
let counter = 0;

const recalcMock = vi.fn(async () => ({
  success: true as const,
  count: 1,
  period: "2026-2031",
}));

vi.mock("@/lib/services/legislator-metrics", () => ({
  executeBatchRecalculateLegislatorMetrics: (...args: unknown[]) =>
    recalcMock(...(args as [])),
}));

vi.mock("@/lib/prisma", () => {
  const prismaMock = {
    information_request: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { number_chamber: { number: string; chamber: string } };
        }) => {
          const key = `${where.number_chamber.chamber}:${where.number_chamber.number}`;
          const row = dbRequests.get(key);
          return row ? { ...row } : null;
        },
      ),
      findMany: vi.fn(
        async (args?: { where?: { period?: string; chamber?: string } }) => {
          let list = Array.from(dbRequests.values());
          if (args?.where?.period) {
            list = list.filter((r) => r.period === args.where!.period);
          }
          if (args?.where?.chamber) {
            list = list.filter((r) => r.chamber === args.where!.chamber);
          }
          return list;
        },
      ),
      create: vi.fn(async ({ data }: { data: Omit<MockInfoRequest, "id"> }) => {
        const key = `${data.chamber}:${data.number}`;
        const created: MockInfoRequest = {
          id: `req_${++counter}`,
          ...data,
        };
        dbRequests.set(key, created);
        return created;
      }),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { number_chamber: { number: string; chamber: string } };
          data: Partial<MockInfoRequest>;
        }) => {
          const key = `${where.number_chamber.chamber}:${where.number_chamber.number}`;
          const existing = dbRequests.get(key);
          if (!existing) throw new Error(`Not found: ${key}`);
          const updated = { ...existing, ...data };
          dbRequests.set(key, updated);
          return updated;
        },
      ),
    },
  };
  return { prisma: prismaMock, default: prismaMock };
});

import { POST } from "@/app/api/webhooks/information-requests/route";

describe("Information Requests Webhook - Bicameral Composite Uniqueness", () => {
  const SECRET = "test_info_req_secret";

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.API_SECRET_KEY = SECRET;
    dbRequests = new Map();
    counter = 0;
  });

  it("permite coexistir 00001/2026 de DIPUTADOS y 00001/2026 de SENADO sin sobrescribirse", async () => {
    const reqDip = new NextRequest(
      "http://localhost:3000/api/webhooks/information-requests",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${SECRET}` },
        body: JSON.stringify([
          {
            number: "00001/2026",
            chamber: "DIPUTADOS",
            period: "2026-2031",
            summary: "Pedido de Diputado",
            target_entity: "Ministerio de Salud",
            legislator_id: "leg_dip_1",
          },
        ]),
      },
    );
    const resDip = await POST(reqDip);
    expect(resDip.status).toBe(200);
    const bodyDip = await resDip.json();
    expect(bodyDip.results.inserted).toBe(1);
    expect(bodyDip.results.updated).toBe(0);

    const reqSen = new NextRequest(
      "http://localhost:3000/api/webhooks/information-requests",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${SECRET}` },
        body: JSON.stringify([
          {
            number: "00001/2026",
            chamber: "SENADO",
            period: "2026-2031",
            summary: "Pedido de Senador",
            target_entity: "Ministerio de Educación",
            legislator_id: "leg_sen_1",
          },
        ]),
      },
    );
    const resSen = await POST(reqSen);
    expect(resSen.status).toBe(200);
    const bodySen = await resSen.json();
    expect(bodySen.results.inserted).toBe(1);
    expect(bodySen.results.updated).toBe(0);

    // Ambos registros coexisten intactos
    expect(dbRequests.size).toBe(2);
    expect(dbRequests.get("DIPUTADOS:00001/2026")?.legislator_id).toBe(
      "leg_dip_1",
    );
    expect(dbRequests.get("SENADO:00001/2026")?.legislator_id).toBe(
      "leg_sen_1",
    );
  });
});
