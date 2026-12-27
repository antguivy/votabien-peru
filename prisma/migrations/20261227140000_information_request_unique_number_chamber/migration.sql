-- Permite coexistir pedidos de información con la misma numeración (ej. 00001/2026)
-- entre la Cámara de Diputados y el Senado sin sobrescribirse entre cámaras.
DROP INDEX IF EXISTS "information_request_number_key";

CREATE UNIQUE INDEX IF NOT EXISTS "information_request_number_chamber_key"
  ON "information_request"("number", "chamber");
