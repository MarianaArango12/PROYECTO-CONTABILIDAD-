-- CreateEnum
CREATE TYPE "ModalidadRotacion" AS ENUM ('FIJA', 'ALTERNADA', 'PERSONALIZADA');

-- CreateEnum
CREATE TYPE "InicioRotacion" AS ENUM ('TRABAJO', 'DIA', 'NOCHE', 'DESCANSO');

-- CreateEnum
CREATE TYPE "BloquePosteriorDescanso" AS ENUM ('DIA', 'NOCHE');

-- CreateTable
CREATE TABLE "ConfiguracionRotacion" (
    "id" TEXT NOT NULL,
    "modalidad" "ModalidadRotacion" NOT NULL,
    "diasTrabajo" INTEGER NOT NULL,
    "diasDescanso" INTEGER NOT NULL,
    "inicioRotacion" "InicioRotacion",
    "bloquePosteriorDescanso" "BloquePosteriorDescanso",
    "fechaInicio" TIMESTAMP(3) NOT NULL,
    "fechaFin" TIMESTAMP(3),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,
    "empleadoId" TEXT NOT NULL,
    "turnoFijoId" TEXT,
    "turnoDiaId" TEXT,
    "turnoNocheId" TEXT,

    CONSTRAINT "ConfiguracionRotacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasoRotacion" (
    "id" TEXT NOT NULL,
    "posicion" INTEGER NOT NULL,
    "esDescanso" BOOLEAN NOT NULL DEFAULT false,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "configuracionRotacionId" TEXT NOT NULL,
    "turnoId" TEXT,

    CONSTRAINT "PasoRotacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConfiguracionRotacion_empleadoId_fechaInicio_fechaFin_idx" ON "ConfiguracionRotacion"("empleadoId", "fechaInicio", "fechaFin");

-- CreateIndex
CREATE INDEX "PasoRotacion_turnoId_idx" ON "PasoRotacion"("turnoId");

-- CreateIndex
CREATE UNIQUE INDEX "PasoRotacion_configuracionRotacionId_posicion_key" ON "PasoRotacion"("configuracionRotacionId", "posicion");

-- AddForeignKey
ALTER TABLE "ConfiguracionRotacion" ADD CONSTRAINT "ConfiguracionRotacion_empleadoId_fkey" FOREIGN KEY ("empleadoId") REFERENCES "Empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfiguracionRotacion" ADD CONSTRAINT "ConfiguracionRotacion_turnoFijoId_fkey" FOREIGN KEY ("turnoFijoId") REFERENCES "Turno"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfiguracionRotacion" ADD CONSTRAINT "ConfiguracionRotacion_turnoDiaId_fkey" FOREIGN KEY ("turnoDiaId") REFERENCES "Turno"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfiguracionRotacion" ADD CONSTRAINT "ConfiguracionRotacion_turnoNocheId_fkey" FOREIGN KEY ("turnoNocheId") REFERENCES "Turno"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasoRotacion" ADD CONSTRAINT "PasoRotacion_configuracionRotacionId_fkey" FOREIGN KEY ("configuracionRotacionId") REFERENCES "ConfiguracionRotacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasoRotacion" ADD CONSTRAINT "PasoRotacion_turnoId_fkey" FOREIGN KEY ("turnoId") REFERENCES "Turno"("id") ON DELETE SET NULL ON UPDATE CASCADE;

