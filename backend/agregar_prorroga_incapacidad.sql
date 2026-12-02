BEGIN;

ALTER TABLE "Novedad" ADD COLUMN "esProrroga" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Novedad" ADD COLUMN "incapacidadAnteriorId" TEXT;

ALTER TABLE "Novedad" ADD CONSTRAINT "Novedad_incapacidadAnteriorId_fkey"
FOREIGN KEY ("incapacidadAnteriorId")
REFERENCES "Novedad"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

CREATE INDEX "Novedad_incapacidadAnteriorId_idx"
ON "Novedad"("incapacidadAnteriorId");

COMMIT;