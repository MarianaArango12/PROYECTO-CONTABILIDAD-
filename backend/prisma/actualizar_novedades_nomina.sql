ALTER TABLE "Novedad"
ADD COLUMN "esSalarial" BOOLEAN,
ADD COLUMN "nominaId" TEXT;

CREATE INDEX "Novedad_nominaId_idx"
ON "Novedad"("nominaId");

ALTER TABLE "Novedad"
ADD CONSTRAINT "Novedad_nominaId_fkey"
FOREIGN KEY ("nominaId")
REFERENCES "Nomina"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
