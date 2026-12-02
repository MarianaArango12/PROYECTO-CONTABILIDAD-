
import prisma from '../config/database.js';

const ESTADO_ACTIVA = 'ACTIVA';
const ESTADO_FINALIZADA = 'FINALIZADA';

function convertirFecha(fecha) {
  if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return null;
  }

  const resultado = new Date(`${fecha}T00:00:00.000Z`);

  if (
    Number.isNaN(resultado.getTime()) ||
    resultado.toISOString().slice(0, 10) !== fecha
  ) {
    return null;
  }

  return resultado;
}

function diaAnterior(fecha) {
  const resultado = new Date(fecha);
  resultado.setUTCDate(resultado.getUTCDate() - 1);
  return resultado;
}

// GET /empleados/:id/asignaciones-obra
export async function listarAsignacionesObraEmpleado(req, res) {
  try {
    const { id } = req.params;
    const empresaId = req.usuario.empresaId;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada.',
      });
    }

    const empleado = await prisma.empleado.findFirst({
      where: {
        id,
        empresaId,
      },
      select: {
        id: true,
      },
    });

    if (!empleado) {
      return res.status(404).json({
        error: 'Empleado no encontrado.',
      });
    }

    const asignaciones = await prisma.asignacionObra.findMany({
      where: {
        empleadoId: id,
      },
      include: {
        obra: {
          select: {
            id: true,
            nombre: true,
            fechaInicio: true,
            fechaFin: true,
            activo: true,
          },
        },
      },
      orderBy: {
        fechaInicio: 'desc',
      },
    });

    return res.json(asignaciones);
  } catch (error) {
    console.error('Error al consultar asignaciones de obra:', error);

    return res.status(500).json({
      error: 'No fue posible consultar el historial de asignaciones.',
    });
  }
}

// POST /empleados/:id/asignaciones-obra
export async function crearAsignacionObraEmpleado(req, res) {
  try {
    const { id } = req.params;
    const empresaId = req.usuario.empresaId;

    const {
      obraId,
      fechaInicio,
      fechaFin,
      observacion,
    } = req.body;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada.',
      });
    }

    if (!obraId || !fechaInicio) {
      return res.status(400).json({
        error: 'La obra y la fecha de inicio son obligatorias.',
      });
    }

    const inicio = convertirFecha(fechaInicio);
    let fin = fechaFin ? convertirFecha(fechaFin) : null;

    if (!inicio || (fechaFin && !fin)) {
      return res.status(400).json({
        error: 'Las fechas deben tener el formato AAAA-MM-DD y ser válidas.',
      });
    }

    if (fin && fin < inicio) {
      return res.status(400).json({
        error: 'La fecha de finalización no puede ser anterior al inicio.',
      });
    }

    const resultado = await prisma.$transaction(async (tx) => {
      const empleado = await tx.empleado.findFirst({
        where: {
          id,
          empresaId,
        },
      });

      if (!empleado) {
        throw new Error('EMPLEADO_NO_ENCONTRADO');
      }

      if (!empleado.activo || empleado.fechaSalida) {
        throw new Error('EMPLEADO_RETIRADO');
      }

      if (inicio < empleado.fechaIngreso) {
        throw new Error('FECHA_ANTERIOR_INGRESO');
      }

      if (empleado.fechaSalida && (!fin || fin > empleado.fechaSalida)) {
        throw new Error('FECHA_POSTERIOR_RETIRO');
      }

      const obra = await tx.obra.findFirst({
        where: {
          id: obraId,
          empresaId,
        },
      });

      if (!obra) {
        throw new Error('OBRA_NO_ENCONTRADA');
      }

      if (!obra.activo) {
        throw new Error('OBRA_INACTIVA');
      }

      if (inicio < obra.fechaInicio) {
        throw new Error('FECHA_ANTERIOR_OBRA');
      }

      if (obra.fechaFin) {
        if (inicio > obra.fechaFin) {
          throw new Error('OBRA_FINALIZADA');
        }

        if (fin && fin > obra.fechaFin) {
          throw new Error('FECHA_POSTERIOR_OBRA');
        }

        if (!fin) {
          fin = obra.fechaFin;
        }
      }

      const asignaciones = await tx.asignacionObra.findMany({
        where: {
          empleadoId: id,
        },
        orderBy: {
          fechaInicio: 'asc',
        },
      });

      const asignacionesSuperpuestas = asignaciones.filter((asignacion) => {
        const terminaAntes =
          asignacion.fechaFin && asignacion.fechaFin < inicio;

        const nuevaTerminaAntes =
          fin && asignacion.fechaInicio > fin;

        return !terminaAntes && !nuevaTerminaAntes;
      });

      const asignacionesAnterioresActivas = [];

      for (const asignacion of asignacionesSuperpuestas) {
        if (
          asignacion.estado === ESTADO_ACTIVA &&
          asignacion.fechaInicio < inicio
        ) {
          asignacionesAnterioresActivas.push(asignacion);
        } else {
          throw new Error('ASIGNACION_SUPERPUESTA');
        }
      }

      if (asignacionesAnterioresActivas.length > 1) {
        throw new Error('VARIAS_ASIGNACIONES_ACTIVAS');
      }

      // La asignación anterior termina el día anterior
      // al inicio de la nueva asignación.
      const fechaCierreAnterior = diaAnterior(inicio);

      for (const asignacion of asignacionesAnterioresActivas) {
        await tx.asignacionObra.update({
          where: {
            id: asignacion.id,
          },
          data: {
            fechaFin: fechaCierreAnterior,
            estado: ESTADO_FINALIZADA,
          },
        });
      }

      return tx.asignacionObra.create({
        data: {
          empleadoId: id,
          obraId,
          fechaInicio: inicio,
          fechaFin: fin,
          estado: ESTADO_ACTIVA,
          observacion: observacion?.trim() || null,
        },
        include: {
          obra: {
            select: {
              id: true,
              nombre: true,
            },
          },
        },
      });
    });

    return res.status(201).json({
      mensaje: 'Asignación de obra registrada correctamente.',
      asignacion: resultado,
    });
  } catch (error) {
    const errores = {
      EMPLEADO_NO_ENCONTRADO: [
        404,
        'Empleado no encontrado.',
      ],
      EMPLEADO_RETIRADO: [
        400,
        'No se puede asignar una obra a un empleado retirado.',
      ],
      FECHA_ANTERIOR_INGRESO: [
        400,
        'La asignación no puede iniciar antes del ingreso del empleado.',
      ],
      FECHA_POSTERIOR_RETIRO: [
        400,
        'La asignación no puede terminar después del retiro del empleado.',
      ],
      OBRA_NO_ENCONTRADA: [
        404,
        'La obra no existe o no pertenece a esta empresa.',
      ],
      OBRA_INACTIVA: [
        400,
        'No se puede asignar un empleado a una obra inactiva.',
      ],
      FECHA_ANTERIOR_OBRA: [
        400,
        'La asignación no puede iniciar antes de la fecha de inicio de la obra.',
      ],
      OBRA_FINALIZADA: [
        400,
        'La fecha de inicio no puede ser posterior a la finalización de la obra.',
      ],
      FECHA_POSTERIOR_OBRA: [
        400,
        'La asignación no puede terminar después de la fecha de finalización de la obra.',
      ],
      ASIGNACION_SUPERPUESTA: [
        400,
        'Las fechas se cruzan con otra asignación del empleado.',
      ],
      VARIAS_ASIGNACIONES_ACTIVAS: [
        400,
        'El empleado tiene varias asignaciones activas. Se debe revisar su historial.',
      ],
    };

    const detalle = errores[error.message];

    if (detalle) {
      return res.status(detalle[0]).json({
        error: detalle[1],
      });
    }

    console.error('Error al crear asignación de obra:', error);

    return res.status(500).json({
      error: 'No fue posible registrar la asignación.',
    });
  }
}

// PATCH /empleados/:id/asignaciones-obra/:asignacionId/cerrar
export async function cerrarAsignacionObraEmpleado(req, res) {
  try {
    const { id, asignacionId } = req.params;
    const empresaId = req.usuario.empresaId;
    const { fechaFin } = req.body;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada.',
      });
    }

    const fin = convertirFecha(fechaFin);

    if (!fin) {
      return res.status(400).json({
        error: 'Debes indicar una fecha de finalización válida (AAAA-MM-DD).',
      });
    }

    const resultado = await prisma.$transaction(async (tx) => {
      const asignacion = await tx.asignacionObra.findFirst({
        where: {
          id: asignacionId,
          empleadoId: id,
          empleado: {
            empresaId,
          },
        },
        include: {
          empleado: {
            select: {
              fechaSalida: true,
            },
          },
        },
      });

      if (!asignacion) {
        throw new Error('ASIGNACION_NO_ENCONTRADA');
      }

      if (asignacion.estado !== ESTADO_ACTIVA) {
        throw new Error('ASIGNACION_NO_ACTIVA');
      }

      if (fin < asignacion.fechaInicio) {
        throw new Error('FECHA_CIERRE_INVALIDA');
      }

      if (asignacion.fechaFin && fin > asignacion.fechaFin) {
        throw new Error('FECHA_POSTERIOR_FIN_ASIGNACION');
      }

      if (asignacion.empleado.fechaSalida && fin > asignacion.empleado.fechaSalida) {
        throw new Error('FECHA_POSTERIOR_RETIRO');
      }

      return tx.asignacionObra.update({
        where: {
          id: asignacionId,
        },
        data: {
          fechaFin: fin,
          estado: ESTADO_FINALIZADA,
        },
        include: {
          obra: {
            select: {
              id: true,
              nombre: true,
            },
          },
        },
      });
    });

    return res.json({
      mensaje: 'Asignación de obra cerrada correctamente.',
      asignacion: resultado,
    });
  } catch (error) {
    const errores = {
      ASIGNACION_NO_ENCONTRADA: [
        404,
        'No se encontró la asignación del empleado.',
      ],
      ASIGNACION_NO_ACTIVA: [
        400,
        'La asignación ya está cerrada o no está activa.',
      ],
      FECHA_CIERRE_INVALIDA: [
        400,
        'La fecha de cierre no puede ser anterior al inicio de la asignación.',
      ],
      FECHA_POSTERIOR_FIN_ASIGNACION: [
        400,
        'La fecha de cierre no puede superar la fecha de finalización registrada.',
      ],
      FECHA_POSTERIOR_RETIRO: [
        400,
        'La fecha de cierre no puede ser posterior al retiro del empleado.',
      ],
    };

    const detalle = errores[error.message];

    if (detalle) {
      return res.status(detalle[0]).json({
        error: detalle[1],
      });
    }

    console.error('Error al cerrar asignación de obra:', error);

    return res.status(500).json({
      error: 'No fue posible cerrar la asignación.',
    });
  }
}
