import { ChamberType } from "@/interfaces/politics";

export type LegislativeRole =
  | "INICIADORA"
  | "REVISORA"
  | "MIXTA"
  | "UNICAMERAL";

export interface ChamberCapabilityRule {
  effective_from: string;
  ordinary_bill_initiative: boolean;
  legislative_role: LegislativeRole;
  production_label: string;
  production_short_label: string;
  contextual_note: string | null;
}

export type ChamberCapabilitiesMap = Partial<
  Record<ChamberType, ChamberCapabilityRule[]>
>;

const DEFAULT_CAPABILITIES: Record<ChamberType, ChamberCapabilityRule> = {
  SENADO: {
    effective_from: "2026-07-27",
    ordinary_bill_initiative: false,
    legislative_role: "REVISORA",
    production_label: "Resoluciones Legislativas",
    production_short_label: "RL",
    contextual_note:
      "Bajo la reforma bicameral vigente (Ley 31988), el Senado actúa como cámara revisora de leyes remitidas por Diputados y presenta principalmente Resoluciones Legislativas.",
  },
  DIPUTADOS: {
    effective_from: "2026-07-27",
    ordinary_bill_initiative: true,
    legislative_role: "INICIADORA",
    production_label: "Proyectos de Ley",
    production_short_label: "PL",
    contextual_note: null,
  },
  CONGRESO: {
    effective_from: "2021-07-27",
    ordinary_bill_initiative: true,
    legislative_role: "UNICAMERAL",
    production_label: "Proyectos de Ley",
    production_short_label: "PL",
    contextual_note: null,
  },
};

function isValidRule(value: unknown): value is ChamberCapabilityRule {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.effective_from === "string" &&
    typeof candidate.ordinary_bill_initiative === "boolean" &&
    typeof candidate.legislative_role === "string" &&
    typeof candidate.production_label === "string" &&
    typeof candidate.production_short_label === "string"
  );
}

/**
 * Resuelve las facultades legislativas vigentes de una cámara para un periodo dado.
 * Permite adaptarse sin cambios de código si el Congreso modifica las atribuciones
 * del Senado o Diputados en una fecha futura (ej. reforma constitucional en 2028).
 */
export function resolveChamberCapabilities(
  chamber: ChamberType,
  rawCapabilities?: unknown,
  referenceDate: Date = new Date(),
): ChamberCapabilityRule {
  const fallback =
    DEFAULT_CAPABILITIES[chamber] ?? DEFAULT_CAPABILITIES.CONGRESO;

  if (!rawCapabilities || typeof rawCapabilities !== "object") {
    return fallback;
  }

  const map = rawCapabilities as Record<string, unknown>;
  const entries = map[chamber];
  if (!Array.isArray(entries) || entries.length === 0) {
    return fallback;
  }

  const validRules = entries.filter(isValidRule);
  if (validRules.length === 0) {
    return fallback;
  }

  const refIso = referenceDate.toISOString().slice(0, 10);
  const sorted = [...validRules].sort((a, b) =>
    a.effective_from.localeCompare(b.effective_from),
  );

  // Seleccionar la regla más reciente cuya vigencia ya haya iniciado
  const applicable = sorted.filter((rule) => rule.effective_from <= refIso);
  if (applicable.length > 0) {
    return applicable[applicable.length - 1];
  }

  return sorted[0];
}
