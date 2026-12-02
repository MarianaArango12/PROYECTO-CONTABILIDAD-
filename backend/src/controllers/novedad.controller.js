import prisma from '../config/database.js';


// =====================
// CREAR NOVEDAD
// =====================


export async function crearNovedad(req, res) {
  try {
    const {
      empleadoId,
      categoria,
      tipo,
      fecha,
      cantidad,
      observacion,
      esSalarial,
      esProrroga = false,
      incapacidadAnteriorId
    } = req.body;

    const empresaId = req.usuario.empresaId;

    if (!empleadoId || !categoria || !tipo || !fecha) {
      return res.status(400).json({
        error: 'empleadoId, categoria, tipo y fecha son obligatorios'
      });
    }

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada'
      });
    }

    const fechaTexto = String(fecha).slice(0, 10);
    const fechaNueva = new Date(`${fechaTexto}T00:00:00.000Z`);

    if (
      Number.isNaN(fechaNueva.getTime()) ||
      fechaNueva.toISOString().slice(0, 10) !== fechaTexto
    ) {
      return res.status(400).json({
        error: 'La fecha de la novedad no es válida'
      });
    }

    if (tipo === 'INCAPACIDAD') {
      const dias = Number(cantidad);

      if (
        cantidad === null ||
        cantidad === undefined ||
        cantidad === '' ||
        !Number.isInteger(dias) ||
        dias <= 0
      ) {
        return res.status(400).json({
          error: 'La incapacidad debe tener una cantidad de días enteros mayor que cero'
        });
      }
    }

    if (
      tipo === 'BONIFICACION' &&
      typeof esSalarial !== 'boolean'
    ) {
      return res.status(400).json({
        error: 'Debes indicar si la bonificación es salarial o no salarial'
      });
    }

    if (esProrroga && tipo !== 'INCAPACIDAD') {
      return res.status(400).json({
        error: 'Solamente una incapacidad puede registrarse como prórroga'
      });
    }

    if (esProrroga && !incapacidadAnteriorId) {
      return res.status(400).json({
        error: 'Debes seleccionar la incapacidad anterior para registrar la prórroga'
      });
    }

    const empleado = await prisma.empleado.findFirst({
      where: {
        id: empleadoId,
        empresaId
      }
    });

    if (!empleado) {
      return res.status(404).json({
        error: 'Empleado no encontrado'
      });
    }

    let incapacidadAnteriorIdValidada = null;

    if (esProrroga) {
      const anterior = await prisma.novedad.findFirst({
        where: {
          id: incapacidadAnteriorId,
          empleadoId,
          tipo: 'INCAPACIDAD',
          estado: 'APROBADA',
          empleado: {
            empresaId
          }
        }
      });

      if (!anterior) {
        return res.status(400).json({
          error: 'La incapacidad anterior no existe, no está aprobada o no pertenece al empleado'
        });
      }

            const prorrogaExistente = await prisma.novedad.findFirst({
        where: {
          incapacidadAnteriorId: anterior.id,
          esProrroga: true,
          estado: {
            not: 'RECHAZADA'
          }
        }
      });

      if (prorrogaExistente) {
        return res.status(400).json({
          error: 'Esta incapacidad ya tiene una prórroga registrada. No se puede duplicar.'
        });
      }

      const diasAnteriores = Number(anterior.cantidad);

      if (
        !Number.isInteger(diasAnteriores) ||
        diasAnteriores <= 0
      ) {
        return res.status(400).json({
          error: 'La incapacidad anterior tiene una cantidad de días inválida'
        });
      }

      const fechaAnterior = new Date(anterior.fecha);
      const fechaFinAnterior = new Date(fechaAnterior);
      fechaFinAnterior.setUTCDate(
        fechaFinAnterior.getUTCDate() + diasAnteriores - 1
      );

      const diferenciaDias = Math.round(
        (fechaNueva.getTime() - fechaFinAnterior.getTime()) /
        86400000
      );

      if (diferenciaDias <= 0) {
        return res.status(400).json({
          error: 'La prórroga debe comenzar después de la fecha final de la incapacidad anterior'
        });
      }

  	if (diferenciaDias !== 1) {
          return res.status(400).json({
            error: 'La prórroga debe comenzar exactamente al día siguiente de terminar la incapacidad anterior. Si existe una interrupción, debe registrarse como una incapacidad nueva.'
          });
         }
      incapacidadAnteriorIdValidada = anterior.id;
    }

    const novedad = await prisma.novedad.create({
      data: {
        empleadoId,
        categoria,
        tipo,
        fecha: fechaNueva,
        cantidad: cantidad ?? null,
        esSalarial:
          tipo === 'BONIFICACION'
            ? esSalarial
            : null,
        observacion: observacion ?? null,
        esProrroga: esProrroga === true,
        incapacidadAnteriorId: incapacidadAnteriorIdValidada,
        estado: 'PENDIENTE',
        creadoPorId: req.usuario.id
      },
      include: {
        empleado: true,
        creadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        },
        incapacidadAnterior: {
          select: {
            id: true,
            fecha: true,
            cantidad: true
          }
        }
      }
    });

    return res.status(201).json(novedad);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: 'Error al crear la novedad'
    });
  }
}



// ============================================================
// LISTAR NOVEDADES
// ============================================================

export async function listarNovedades(req, res) {
  try {
    const empresaId = req.usuario.empresaId;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada'
      });
    }

    const novedades = await prisma.novedad.findMany({
      where: {
        empleado: {
          empresaId
        }
      },
      include: {
        empleado: true,
        creadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        },
        revisadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        }
      },
      orderBy: {
        creadoEn: 'desc'
      }
    });

    return res.json(novedades);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: 'Error al listar las novedades'
    });
  }
}


// ============================================================
// OBTENER NOVEDAD
// ============================================================

export async function obtenerNovedad(req, res) {
  try {
    const { id } = req.params;
    const empresaId = req.usuario.empresaId;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada'
      });
    }

    const novedad = await prisma.novedad.findFirst({
      where: {
        id,
        empleado: {
          empresaId
        }
      },
      include: {
        empleado: true,
        creadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        },
        revisadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        }
      }
    });

    if (!novedad) {
      return res.status(404).json({
        error: 'Novedad no encontrada'
      });
    }

    return res.json(novedad);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      error: 'Error al obtener la novedad'
    });
  }
}


// ============================================================
// APROBAR NOVEDAD
// ============================================================


export async function aprobarNovedad(req, res) {
  try {
    const { id } = req.params;
    const { remunerada } = req.body;
    const empresaId = req.usuario.empresaId;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada'
      });
    }

    const novedad = await prisma.novedad.findFirst({
      where: {
        id,
        empleado: {
          empresaId
        }
      }
    });

    if (!novedad) {
      return res.status(404).json({
        error: 'Novedad no encontrada'
      });
    }

    if (novedad.estado !== 'PENDIENTE') {
      return res.status(400).json({
        error: 'La novedad ya fue revisada'
      });
    }

// Validar que la incapacidad anterior siga aprobada.
if (novedad.esProrroga === true) {
  const incapacidadAnterior = await prisma.novedad.findFirst({
    where: {
      id: novedad.incapacidadAnteriorId,
      empleadoId: novedad.empleadoId,
      tipo: 'INCAPACIDAD',
      estado: 'APROBADA',
      empleado: {
        empresaId
      }
    }
  });

  if (!incapacidadAnterior) {
    return res.status(400).json({
      error: 'No se puede aprobar la prórroga porque la incapacidad anterior no existe o ya no está aprobada.'
    });
  }
}


    // La calamidad familiar requiere decidir si es remunerada.
    if (
      novedad.tipo === 'CALAMIDAD_FAMILIAR' &&
      typeof remunerada !== 'boolean'
    ) {
      return res.status(400).json({
        error: 'Debes indicar si la calamidad familiar es remunerada o no'
      });
    }

    const novedadActualizada = await prisma.novedad.update({
      where: {
        id
      },
      data: {
        estado: 'APROBADA',
        remunerada:
          novedad.tipo === 'CALAMIDAD_FAMILIAR'
            ? remunerada
            : null,
        revisadoPorId: req.usuario.id,
        revisadoEn: new Date()
      },
      include: {
        empleado: true,
        creadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        },
        revisadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        }
      }
    });

    return res.json(novedadActualizada);

  } catch (error) {
    console.error(error);

    if (error.code === 'P2025') {
      return res.status(404).json({
        error: 'Novedad no encontrada'
      });
    }

    return res.status(500).json({
      error: 'Error al aprobar la novedad'
    });
  }
}


// ============================================================
// RECHAZAR NOVEDAD
// ============================================================

export async function rechazarNovedad(req, res) {
  try {
    const { id } = req.params;
    const empresaId = req.usuario.empresaId;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada'
      });
    }

    const novedad = await prisma.novedad.findFirst({
      where: {
        id,
        empleado: {
          empresaId
        }
      }
    });

    if (!novedad) {
      return res.status(404).json({
        error: 'Novedad no encontrada'
      });
    }

    if (novedad.estado !== 'PENDIENTE') {
      return res.status(400).json({
        error: 'La novedad ya fue revisada'
      });
    }

    const novedadActualizada = await prisma.novedad.update({
      where: {
        id
      },
      data: {
        estado: 'RECHAZADA',
        revisadoPorId: req.usuario.id,
        revisadoEn: new Date()
      },
      include: {
        empleado: true,
        creadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        },
        revisadoPor: {
          select: {
            id: true,
            nombre: true,
            email: true
          }
        }
      }
    });

    return res.json(novedadActualizada);

  } catch (error) {
    console.error(error);

    if (error.code === 'P2025') {
      return res.status(404).json({
        error: 'Novedad no encontrada'
      });
    }

    return res.status(500).json({
      error: 'Error al rechazar la novedad'
    });
  }
}

