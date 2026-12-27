-- 1. Evolución de enums bicamerales (idempotente)
ALTER TYPE "billapprovalstatus" ADD VALUE IF NOT EXISTS 'REMITIDO_AL_SENADO';

DO $$ BEGIN
  CREATE TYPE "billpropositiontype" AS ENUM (
    'LEY',
    'RESOLUCION_LEGISLATIVA',
    'REFORMA_CONSTITUCIONAL',
    'OTRO'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "billproponenttype" AS ENUM (
    'PARLAMENTARIO',
    'CAMARA_REVISORA',
    'PODER_EJECUTIVO',
    'PODER_JUDICIAL',
    'ORGANISMO_AUTONOMO',
    'COLEGIO_PROFESIONAL',
    'GOBIERNO_SUBNACIONAL',
    'INICIATIVA_CIUDADANA',
    'ACTUALIZACION',
    'OTRO'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "billrelationtype" AS ENUM (
    'REMITIDO_A_SENADO',
    'ACUMULADO_EN',
    'ACTUALIZACION_DE'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2. Evolución de tabla bill (todas nullable o con default seguro para cero downtime)
ALTER TABLE "bill" ALTER COLUMN "legislator_id" DROP NOT NULL;
ALTER TABLE "bill" ADD COLUMN IF NOT EXISTS "chamber" "chambertype";
ALTER TABLE "bill" ADD COLUMN IF NOT EXISTS "proposition_type" "billpropositiontype";
ALTER TABLE "bill" ADD COLUMN IF NOT EXISTS "proponent_type" "billproponenttype";
ALTER TABLE "bill" ADD COLUMN IF NOT EXISTS "proponent_entity" VARCHAR(200);
ALTER TABLE "bill" ADD COLUMN IF NOT EXISTS "is_multiparty" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "ix_bill_chamber" ON "bill"("chamber");
CREATE INDEX IF NOT EXISTS "ix_bill_proponent_type" ON "bill"("proponent_type");

-- 3. Tabla puente M:N bill_relation para trazabilidad bicameral (N:1 acumulaciones y actualizaciones)
CREATE TABLE IF NOT EXISTS "bill_relation" (
  "id" VARCHAR NOT NULL,
  "source_bill_id" VARCHAR NOT NULL,
  "target_bill_id" VARCHAR NOT NULL,
  "relation_type" "billrelationtype" NOT NULL,
  "notes" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "bill_relation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "bill_relation_source_bill_id_target_bill_id_relation_type_key"
  ON "bill_relation"("source_bill_id", "target_bill_id", "relation_type");
CREATE INDEX IF NOT EXISTS "bill_relation_source_bill_id_idx" ON "bill_relation"("source_bill_id");
CREATE INDEX IF NOT EXISTS "bill_relation_target_bill_id_idx" ON "bill_relation"("target_bill_id");
CREATE INDEX IF NOT EXISTS "bill_relation_relation_type_idx" ON "bill_relation"("relation_type");

DO $$ BEGIN
  ALTER TABLE "bill_relation"
    ADD CONSTRAINT "bill_relation_source_bill_id_fkey"
    FOREIGN KEY ("source_bill_id") REFERENCES "bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "bill_relation"
    ADD CONSTRAINT "bill_relation_target_bill_id_fkey"
    FOREIGN KEY ("target_bill_id") REFERENCES "bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 4. Capacidades declarativas por cámara y vigencia temporal en legislativeperiod
ALTER TABLE "legislativeperiod" ADD COLUMN IF NOT EXISTS "chamber_capabilities" JSONB;

-- 5. Backfill determinístico de bill.chamber
UPDATE "bill"
SET "chamber" = CASE
  WHEN UPPER(TRIM("number")) LIKE '%-CD'
    OR UPPER(TRIM("number")) LIKE '%-CD-%'
    OR UPPER(TRIM("number")) LIKE '%/CD%' THEN 'DIPUTADOS'::"chambertype"
  WHEN UPPER(TRIM("number")) LIKE '%-S'
    OR UPPER(TRIM("number")) LIKE '%-S-%'
    OR UPPER(TRIM("number")) LIKE '%-CS'
    OR UPPER(TRIM("number")) LIKE '%/CS%' THEN 'SENADO'::"chambertype"
  ELSE 'CONGRESO'::"chambertype"
END
WHERE "chamber" IS NULL;

-- 6. Backfill determinístico de bill.proposition_type
UPDATE "bill"
SET "proposition_type" = CASE
  WHEN UPPER(COALESCE("title", '')) LIKE '%REFORMA CONSTITUCIONAL%' THEN 'REFORMA_CONSTITUCIONAL'::"billpropositiontype"
  WHEN UPPER(COALESCE("title", '')) LIKE '%RESOLUCION LEGISLATIVA%'
    OR UPPER(COALESCE("title", '')) LIKE '%RESOLUCIÓN LEGISLATIVA%' THEN 'RESOLUCION_LEGISLATIVA'::"billpropositiontype"
  ELSE 'LEY'::"billpropositiontype"
END
WHERE "proposition_type" IS NULL;

-- 7. Backfill determinístico de bill.proponent_type
UPDATE "bill"
SET "proponent_type" = CASE
  WHEN "chamber" = 'SENADO'::"chambertype"
    AND UPPER(COALESCE("sponsor", '')) LIKE '%DIPUTADOS%' THEN 'CAMARA_REVISORA'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%ACTUALIZACI%'
    OR UPPER(COALESCE("title", '')) LIKE '%(ACTUALIZACI%' THEN 'ACTUALIZACION'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%PODER EJECUTIVO%' THEN 'PODER_EJECUTIVO'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%PODER JUDICIAL%' THEN 'PODER_JUDICIAL'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%COLEGIO%' THEN 'COLEGIO_PROFESIONAL'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%AUTONOMA%'
    OR UPPER(COALESCE("sponsor", '')) LIKE '%AUTÓNOMA%' THEN 'ORGANISMO_AUTONOMO'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%GOBIERNO%'
    OR UPPER(COALESCE("sponsor", '')) LIKE '%MUNICIPALIDAD%' THEN 'GOBIERNO_SUBNACIONAL'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%CIUDADAN%' THEN 'INICIATIVA_CIUDADANA'::"billproponenttype"
  WHEN "legislator_id" IS NOT NULL THEN 'PARLAMENTARIO'::"billproponenttype"
  WHEN UPPER(COALESCE("sponsor", '')) LIKE '%SENADO%'
    OR UPPER(COALESCE("sponsor", '')) LIKE '%DIPUTADOS%'
    OR UPPER(COALESCE("sponsor", '')) LIKE '%CONGRESO%' THEN 'PARLAMENTARIO'::"billproponenttype"
  ELSE 'OTRO'::"billproponenttype"
END
WHERE "proponent_type" IS NULL;

-- 8. Backfill de capacidades constitucionales versionadas por periodo
UPDATE "legislativeperiod"
SET "chamber_capabilities" = '{
  "SENADO": [
    {
      "effective_from": "2026-07-27",
      "ordinary_bill_initiative": false,
      "legislative_role": "REVISORA",
      "production_label": "Resoluciones Legislativas",
      "production_short_label": "RL",
      "contextual_note": "Bajo la reforma bicameral vigente (Ley 31988), el Senado actúa como cámara revisora de leyes remitidas por Diputados y presenta principalmente Resoluciones Legislativas."
    }
  ],
  "DIPUTADOS": [
    {
      "effective_from": "2026-07-27",
      "ordinary_bill_initiative": true,
      "legislative_role": "INICIADORA",
      "production_label": "Proyectos de Ley",
      "production_short_label": "PL",
      "contextual_note": null
    }
  ]
}'::jsonb
WHERE "chamber_capabilities" IS NULL
  AND "name" LIKE '%2026-2031%';

UPDATE "legislativeperiod"
SET "chamber_capabilities" = '{
  "CONGRESO": [
    {
      "effective_from": "2021-07-27",
      "ordinary_bill_initiative": true,
      "legislative_role": "UNICAMERAL",
      "production_label": "Proyectos de Ley",
      "production_short_label": "PL",
      "contextual_note": null
    }
  ]
}'::jsonb
WHERE "chamber_capabilities" IS NULL
  AND "name" LIKE '%2021-2026%';
