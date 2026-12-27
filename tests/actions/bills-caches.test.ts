import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

interface MockLegislatorRow {
  id: string;
  active: boolean;
  chamber: "SENADO" | "DIPUTADOS" | "CONGRESO";
  start_date: Date;
  periodName: string;
  person: { fullname: string; name: string; lastname: string };
  parliamentarymembership: {
    parliamentary_group_id: string;
    end_date: Date | null;
  }[];
}

let mockLegislators: MockLegislatorRow[] = [];

vi.mock("@/lib/prisma", () => {
  const prismaMock = {
    legislator: {
      findMany: vi.fn(
        async (args?: {
          where?: {
            active?: boolean;
            chamber?: string;
            legislativeperiod?: { name?: { contains?: string } };
          };
          orderBy?: unknown;
        }) => {
          let rows = [...mockLegislators];
          if (args?.where?.active !== undefined) {
            rows = rows.filter((l) => l.active === args.where!.active);
          }
          if (args?.where?.chamber) {
            rows = rows.filter((l) => l.chamber === args.where!.chamber);
          }
          if (args?.where?.legislativeperiod?.name?.contains) {
            const needle =
              args.where.legislativeperiod.name.contains.toLowerCase();
            rows = rows.filter((l) =>
              l.periodName.toLowerCase().includes(needle),
            );
          }
          // Simular orderBy: [{ active: "asc" }, { start_date: "asc" }]
          rows.sort((a, b) => {
            if (a.active !== b.active) return a.active ? 1 : -1;
            return a.start_date.getTime() - b.start_date.getTime();
          });
          return rows;
        },
      ),
    },
    parliamentarygroup: {
      findMany: vi.fn(async () => [{ id: "pg_fp", name: "FUERZA POPULAR" }]),
    },
  };
  return { prisma: prismaMock, default: prismaMock };
});

import { GET } from "@/app/api/webhooks/bills/caches/route";

describe("Bills/Motions/Requests Caches Gateway - Period & Chamber Isolation", () => {
  const SECRET = "test_caches_secret";

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.API_SECRET_KEY = SECRET;
    // Simular legisladora reelecta: ficha activa 2026-2031 y ficha inactiva 2021-2026
    mockLegislators = [
      {
        id: "leg_2026_active",
        active: true,
        chamber: "DIPUTADOS",
        start_date: new Date("2026-07-27"),
        periodName: "Periodo 2026-2031",
        person: {
          fullname: "ROSANGELLA ANDREA BARBARAN REYES",
          name: "ROSANGELLA ANDREA",
          lastname: "BARBARAN REYES",
        },
        parliamentarymembership: [
          { parliamentary_group_id: "pg_fp", end_date: null },
        ],
      },
      {
        id: "leg_2021_inactive",
        active: false,
        chamber: "CONGRESO",
        start_date: new Date("2021-07-27"),
        periodName: "Periodo 2021-2026",
        person: {
          fullname: "ROSANGELLA ANDREA BARBARAN REYES",
          name: "ROSANGELLA ANDREA",
          lastname: "BARBARAN REYES",
        },
        parliamentarymembership: [
          {
            parliamentary_group_id: "pg_fp",
            end_date: new Date("2026-07-26"),
          },
        ],
      },
      {
        id: "leg_2026_senator",
        active: true,
        chamber: "SENADO",
        start_date: new Date("2026-07-27"),
        periodName: "Periodo 2026-2031",
        person: {
          fullname: "CARMEN PATRICIA JUAREZ GALLEGOS",
          name: "CARMEN PATRICIA",
          lastname: "JUAREZ GALLEGOS",
        },
        parliamentarymembership: [
          { parliamentary_group_id: "pg_fp", end_date: null },
        ],
      },
    ];
  });

  it("INVARIANTE 1: Con ?period=2026-2031 retorna únicamente el legislator_id activo 2026-2031 para reelectos", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/webhooks/bills/caches?period=2026-2031",
      { headers: { Authorization: `Bearer ${SECRET}` } },
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.legislators["rosangella andrea barbaran reyes"]).toBe(
      "leg_2026_active",
    );
    expect(body.legislators["barbaran reyes rosangella andrea"]).toBe(
      "leg_2026_active",
    );
    expect(body.legislators["carmen patricia juarez gallegos"]).toBe(
      "leg_2026_senator",
    );
  });

  it("INVARIANTE 2: Con ?period=2026-2031&chamber=SENADO aísla estrictamente a senadores", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/webhooks/bills/caches?period=2026-2031&chamber=SENADO",
      { headers: { Authorization: `Bearer ${SECRET}` } },
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.legislators["carmen patricia juarez gallegos"]).toBe(
      "leg_2026_senator",
    );
    expect(
      body.legislators["rosangella andrea barbaran reyes"],
    ).toBeUndefined();
  });

  it("INVARIANTE 3: Sin ?period= hace fallback seguro a legisladores activos (nunca 2021-2026)", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/webhooks/bills/caches",
      { headers: { Authorization: `Bearer ${SECRET}` } },
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.legislators["rosangella andrea barbaran reyes"]).toBe(
      "leg_2026_active",
    );
  });
});
