-- CreateEnum
CREATE TYPE "TipoEventoHistorialNomina" AS ENUM ('CREACION', 'RECALCULO', 'APROBACION', 'PAGO', 'ANULACION');

-- CreateTable
CREATE TABLE "HistorialNomina" (
    "id" TEXT NOT NULL,
    "tipo" "TipoEventoHistorialNomina" NOT NULL,
    "estadoAnterior" "EstadoNomina",
    "estadoNuevo" "EstadoNomina",
    "datosAnteriores" JSONB,
    "datosNuevos" JSONB,
    "motivo" TEXT,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nominaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,

    CONSTRAINT "HistorialNomina_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HistorialNomina_nominaId_fecha_idx" ON "HistorialNomina"("nominaId", "fecha");

-- CreateIndex
CREATE INDEX "HistorialNomina_usuarioId_fecha_idx" ON "HistorialNomina"("usuarioId", "fecha");

-- AddForeignKey
ALTER TABLE "HistorialNomina" ADD CONSTRAINT "HistorialNomina_nominaId_fkey" FOREIGN KEY ("nominaId") REFERENCES "Nomina"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistorialNomina" ADD CONSTRAINT "HistorialNomina_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

