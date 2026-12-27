"use client";

import { useState } from "react";
import { BillBasic } from "@/interfaces/bill";
import { ChamberCapabilityRule } from "@/lib/chamber-capabilities";
import ProyectoItem from "../proyect-item";
import BillsDialog from "../bills-dialog";
import { FileText, ArrowUpRight, History, Info } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ProyectosSectionProps {
  proyectos: BillBasic[];
  approvedBills?: BillBasic[];
  capabilities?: ChamberCapabilityRule;
}

function isBillPromulgatedOrApproved(bill: BillBasic): boolean {
  if (
    bill.approval_status === "APROBADO" ||
    bill.approval_status === "PUBLICADO" ||
    bill.approval_status === "AUTOGRAFA"
  ) {
    return true;
  }
  return Boolean(
    bill.bicameral_links?.some(
      (l) =>
        (l.relation_type === "REMITIDO_A_SENADO" ||
          l.relation_type === "ACUMULADO_EN") &&
        (l.target_bill.approval_status === "PUBLICADO" ||
          l.target_bill.approval_status === "AUTOGRAFA" ||
          l.target_bill.approval_status === "APROBADO"),
    ),
  );
}

export function ProyectosSection({
  proyectos,
  approvedBills = [],
  capabilities,
}: ProyectosSectionProps) {
  const [dialogMode, setDialogMode] = useState<"current" | "previous" | null>(
    null,
  );

  const hasOrdinaryInitiative = capabilities?.ordinary_bill_initiative ?? true;
  const sectionTitle = hasOrdinaryInitiative
    ? "Producción Legislativa"
    : capabilities?.production_label || "Resoluciones Legislativas";
  const unitLabel = hasOrdinaryInitiative ? "Proyectos" : "Resoluciones";

  const previewBills = proyectos.slice(0, 4);
  const currentPeriodPromulgated = proyectos.filter(
    isBillPromulgatedOrApproved,
  ).length;
  const remittedToSenateCount = proyectos.filter(
    (p) =>
      p.approval_status === "REMITIDO_AL_SENADO" &&
      !isBillPromulgatedOrApproved(p),
  ).length;
  const previousPreviewBills = approvedBills.slice(0, 3);

  return (
    <section id="sec-proyectos" className="py-10 scroll-mt-28">
      <header className="flex items-baseline justify-between gap-4 flex-wrap mb-6">
        <div className="flex items-baseline gap-2.5">
          <span className="text-xs font-mono font-bold text-brand">02</span>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
            {sectionTitle}
          </h2>
        </div>
        <span className="text-[11px] font-mono text-muted-foreground uppercase tracking-wider">
          {proyectos.length} {unitLabel}
          {hasOrdinaryInitiative
            ? ` · ${currentPeriodPromulgated} Promulgados`
            : currentPeriodPromulgated > 0
              ? ` · ${currentPeriodPromulgated} Aprobadas`
              : ""}
          {remittedToSenateCount > 0
            ? ` · ${remittedToSenateCount} en Senado`
            : ""}
        </span>
      </header>

      <p className="text-sm text-muted-foreground leading-relaxed mb-4 max-w-3xl">
        {hasOrdinaryInitiative
          ? "Iniciativas legislativas presentadas durante el periodo constitucional actual, clasificadas por estado de tramitación y autoría."
          : "Proposiciones y resoluciones legislativas presentadas como autor principal durante el periodo constitucional actual."}
      </p>

      {capabilities?.contextual_note && (
        <div className="mb-6 p-3.5 rounded-xl border border-border/70 bg-muted/30 flex items-start gap-2.5 text-xs text-muted-foreground leading-relaxed">
          <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          <p>{capabilities.contextual_note}</p>
        </div>
      )}

      {proyectos.length === 0 ? (
        <div className="p-8 rounded-2xl border border-border/60 bg-muted/20 text-center flex flex-col items-center gap-2">
          <FileText className="w-8 h-8 text-muted-foreground/50" />
          <p className="text-sm font-bold text-foreground">
            {hasOrdinaryInitiative
              ? "Sin proyectos de ley registrados"
              : "Sin resoluciones legislativas registradas"}
          </p>
          <p className="text-xs text-muted-foreground max-w-md">
            {hasOrdinaryInitiative
              ? "No se han indexado proyectos de ley asociados a este legislador en el periodo actual."
              : "No se han indexado resoluciones legislativas como autor principal en el periodo actual."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            {previewBills.map((proyecto) => (
              <ProyectoItem key={proyecto.id} proyecto={proyecto} />
            ))}
          </div>

          {proyectos.length > 4 && (
            <div className="pt-2 text-center">
              <Button
                variant="outline"
                onClick={() => setDialogMode("current")}
                className="font-mono text-xs font-bold gap-1.5 shadow-2xs"
              >
                <span>
                  Ver{" "}
                  {hasOrdinaryInitiative
                    ? `los ${proyectos.length} proyectos completos`
                    : `las ${proyectos.length} resoluciones completas`}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}

      {approvedBills.length > 0 && (
        <div className="mt-8 pt-6 border-t border-border/60 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-muted-foreground" />
              <h3 className="text-sm font-bold text-foreground">
                Leyes promulgadas en periodo anterior
              </h3>
            </div>
            <span className="text-[11px] font-mono text-muted-foreground uppercase tracking-wider">
              {approvedBills.length}{" "}
              {approvedBills.length === 1 ? "Ley" : "Leyes"}
            </span>
          </div>

          <div className="space-y-3">
            {previousPreviewBills.map((proyecto) => (
              <ProyectoItem key={proyecto.id} proyecto={proyecto} />
            ))}
          </div>

          {approvedBills.length > 3 && (
            <div className="pt-1 text-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDialogMode("previous")}
                className="font-mono text-xs font-bold gap-1.5 shadow-2xs"
              >
                <span>
                  Ver las {approvedBills.length} leyes del periodo anterior
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Modal interactivo de proyectos */}
      <BillsDialog
        proyectos={dialogMode === "previous" ? approvedBills : proyectos}
        title={
          dialogMode === "previous"
            ? "Leyes promulgadas en periodo anterior"
            : hasOrdinaryInitiative
              ? "Explorador de Proyectos"
              : "Explorador de Resoluciones"
        }
        isOpen={dialogMode !== null}
        onClose={() => setDialogMode(null)}
      />
    </section>
  );
}
