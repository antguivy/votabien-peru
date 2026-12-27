import { describe, expect, it } from "vitest";
import { formatFechaJsonable } from "@/lib/utils/date";

describe("formatFechaJsonable", () => {
  it("preserves exact UTC calendar date for Prisma @db.Date instances without UTC-5 shift", () => {
    expect(formatFechaJsonable(new Date("2026-11-17T00:00:00.000Z"))).toBe(
      "17 nov 2026",
    );
    expect(formatFechaJsonable(new Date("2026-08-19T00:00:00.000Z"))).toBe(
      "19 ago 2026",
    );
    expect(formatFechaJsonable(new Date("2026-07-27T00:00:00.000Z"))).toBe(
      "27 jul 2026",
    );
  });

  it("handles plain YYYY-MM-DD and full ISO strings identically in UTC", () => {
    expect(formatFechaJsonable("2026-11-17")).toBe("17 nov 2026");
    expect(formatFechaJsonable("2026-11-17T00:00:00.000Z")).toBe("17 nov 2026");
    expect(formatFechaJsonable("2026-08-19")).toBe("19 ago 2026");
  });

  it("supports partial dates and invalid/null fallbacks", () => {
    expect(formatFechaJsonable("2021-07-00")).toBe("jul 2021");
    expect(formatFechaJsonable("2021-00-00")).toBe("2021");
    expect(formatFechaJsonable(null)).toBe("Fecha no disponible");
    expect(formatFechaJsonable(undefined)).toBe("Fecha no disponible");
    expect(formatFechaJsonable(new Date("invalid"))).toBe(
      "Fecha no disponible",
    );
  });
});
