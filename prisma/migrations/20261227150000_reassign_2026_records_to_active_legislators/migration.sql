-- Reasigna de forma determinística e idempotente todos los registros del periodo 2026-2031
-- (bill, motion, information_request) que quedaron vinculados por error al legislator_id inactivo
-- de un periodo anterior (2021-2026) hacia el legislator_id activo del periodo 2026-2031
-- correspondiente al mismo person_id.

-- 1. Proyectos de ley (bill) 2026-2031
UPDATE "bill" AS b
SET "legislator_id" = new_l."id",
    "updated_at" = NOW()
FROM "legislator" AS old_l
JOIN "legislativeperiod" AS old_lp ON old_lp."id" = old_l."legislative_period_id"
JOIN "legislator" AS new_l ON new_l."person_id" = old_l."person_id"
JOIN "legislativeperiod" AS new_lp ON new_lp."id" = new_l."legislative_period_id"
WHERE b."legislator_id" = old_l."id"
  AND b."period" = '2026-2031'
  AND old_lp."name" NOT LIKE '%2026-2031%'
  AND new_lp."name" LIKE '%2026-2031%';

-- 2. Mociones (motion) 2026-2031
UPDATE "motion" AS m
SET "legislator_id" = new_l."id",
    "updated_at" = NOW()
FROM "legislator" AS old_l
JOIN "legislativeperiod" AS old_lp ON old_lp."id" = old_l."legislative_period_id"
JOIN "legislator" AS new_l ON new_l."person_id" = old_l."person_id"
JOIN "legislativeperiod" AS new_lp ON new_lp."id" = new_l."legislative_period_id"
WHERE m."legislator_id" = old_l."id"
  AND m."period" = '2026-2031'
  AND old_lp."name" NOT LIKE '%2026-2031%'
  AND new_lp."name" LIKE '%2026-2031%';

-- 3. Pedidos de información (information_request) 2026-2031
UPDATE "information_request" AS r
SET "legislator_id" = new_l."id",
    "updated_at" = NOW()
FROM "legislator" AS old_l
JOIN "legislativeperiod" AS old_lp ON old_lp."id" = old_l."legislative_period_id"
JOIN "legislator" AS new_l ON new_l."person_id" = old_l."person_id"
JOIN "legislativeperiod" AS new_lp ON new_lp."id" = new_l."legislative_period_id"
WHERE r."legislator_id" = old_l."id"
  AND r."period" = '2026-2031'
  AND old_lp."name" NOT LIKE '%2026-2031%'
  AND new_lp."name" LIKE '%2026-2031%';
