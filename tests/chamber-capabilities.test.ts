import { describe, it, expect } from "vitest";
import { resolveChamberCapabilities } from "@/lib/chamber-capabilities";

describe("resolveChamberCapabilities - Bicameral Rules & Future Constitutional Changes", () => {
  const versionedCapabilities = {
    SENADO: [
      {
        effective_from: "2026-07-27",
        ordinary_bill_initiative: false,
        legislative_role: "REVISORA",
        production_label: "Resoluciones Legislativas",
        production_short_label: "RL",
        contextual_note: "Rol revisor bajo Ley 31988.",
      },
      {
        effective_from: "2028-03-01",
        ordinary_bill_initiative: true,
        legislative_role: "MIXTA",
        production_label: "Proposiciones Legislativas",
        production_short_label: "PL",
        contextual_note:
          "Reforma 2028 otorgó iniciativa legislativa al Senado.",
      },
    ],
    DIPUTADOS: [
      {
        effective_from: "2026-07-27",
        ordinary_bill_initiative: true,
        legislative_role: "INICIADORA",
        production_label: "Proyectos de Ley",
        production_short_label: "PL",
        contextual_note: null,
      },
    ],
  };

  it("resuelve rol REVISORA para el Senado en 2026 antes de una reforma futura", () => {
    const cap = resolveChamberCapabilities(
      "SENADO",
      versionedCapabilities,
      new Date("2026-12-26T00:00:00Z"),
    );
    expect(cap.ordinary_bill_initiative).toBe(false);
    expect(cap.legislative_role).toBe("REVISORA");
    expect(cap.production_short_label).toBe("RL");
  });

  it("escala automáticamente a MIXTA con iniciativa legislativa a partir del 2028-03-01 sin cambios de código", () => {
    const cap = resolveChamberCapabilities(
      "SENADO",
      versionedCapabilities,
      new Date("2028-03-01T00:00:00Z"),
    );
    expect(cap.ordinary_bill_initiative).toBe(true);
    expect(cap.legislative_role).toBe("MIXTA");
    expect(cap.production_short_label).toBe("PL");
  });

  it("resuelve rol INICIADORA para Diputados y fallback seguro cuando el JSON es nulo", () => {
    const dip = resolveChamberCapabilities(
      "DIPUTADOS",
      versionedCapabilities,
      new Date("2026-12-26T00:00:00Z"),
    );
    expect(dip.ordinary_bill_initiative).toBe(true);
    expect(dip.legislative_role).toBe("INICIADORA");

    const fallback = resolveChamberCapabilities("SENADO", null);
    expect(fallback.ordinary_bill_initiative).toBe(false);
    expect(fallback.legislative_role).toBe("REVISORA");
  });
});
