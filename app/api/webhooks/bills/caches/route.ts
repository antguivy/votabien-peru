import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import type { Prisma, chambertype } from "@/prisma/generated/client";

const VALID_CHAMBERS = new Set<chambertype>([
  "SENADO",
  "DIPUTADOS",
  "CONGRESO",
]);

function normalizeAggressive(name: string): string {
  if (!name) return "";
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[,.-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * GET /api/webhooks/bills/caches?period=2026-2031&chamber=SENADO
 * Devuelve diccionarios de legisladores y bancadas aislados por periodo (y opcionalmente cámara).
 * Invariante: un legislador reelecto NUNCA puede mapear a su ficha inactiva de un periodo anterior.
 */
export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get("Authorization");
    const secretKey = process.env.API_SECRET_KEY;

    if (!secretKey || authHeader !== `Bearer ${secretKey}`) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period")?.trim() || null;
    const rawChamber =
      searchParams.get("chamber")?.trim().toUpperCase() || null;
    const chamber =
      rawChamber && VALID_CHAMBERS.has(rawChamber as chambertype)
        ? (rawChamber as chambertype)
        : null;

    const legislatorWhere: Prisma.legislatorWhereInput = {};
    if (period) {
      legislatorWhere.legislativeperiod = {
        name: { contains: period, mode: "insensitive" },
      };
    } else {
      // Fallback seguro si un cliente antiguo no pasa ?period=: priorizar periodo activo
      legislatorWhere.active = true;
    }
    if (chamber) {
      legislatorWhere.chamber = chamber;
    }

    const legislators = await prisma.legislator.findMany({
      where: legislatorWhere,
      // Orden ascendente: en caso de coexistir más de una ficha, la activa y más reciente gana al final
      orderBy: [{ active: "asc" }, { start_date: "asc" }],
      include: {
        person: {
          select: {
            fullname: true,
            name: true,
            lastname: true,
          },
        },
        parliamentarymembership: {
          orderBy: [{ end_date: "desc" }, { start_date: "desc" }],
          select: { parliamentary_group_id: true, end_date: true },
        },
      },
    });

    const legislatorsMap: Record<string, string> = {};
    const legislatorGroupsMap: Record<string, string> = {};
    for (const leg of legislators) {
      const currentMembership =
        leg.parliamentarymembership?.find((m) => m.end_date === null) ??
        leg.parliamentarymembership?.[0];
      if (currentMembership?.parliamentary_group_id) {
        legislatorGroupsMap[leg.id] = currentMembership.parliamentary_group_id;
      }
      if (leg.person?.fullname) {
        legislatorsMap[normalizeAggressive(leg.person.fullname)] = leg.id;
      }
      if (leg.person?.lastname && leg.person?.name) {
        const alt1 = `${leg.person.lastname} ${leg.person.name}`.trim();
        legislatorsMap[normalizeAggressive(alt1)] = leg.id;

        const alt2 = `${leg.person.name} ${leg.person.lastname}`.trim();
        legislatorsMap[normalizeAggressive(alt2)] = leg.id;
      }
    }

    const parliamentaryGroups = await prisma.parliamentarygroup.findMany({
      orderBy: [{ active: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    });

    const pgMap: Record<string, string> = {};
    for (const pg of parliamentaryGroups) {
      if (pg.name) {
        pgMap[pg.id] = normalizeAggressive(pg.name);
      }
    }

    return NextResponse.json({
      success: true,
      period,
      chamber,
      legislators: legislatorsMap,
      parliamentary_groups: pgMap,
      legislator_groups: legislatorGroupsMap,
    });
  } catch (error) {
    console.error("Error en GET bills caches:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}
