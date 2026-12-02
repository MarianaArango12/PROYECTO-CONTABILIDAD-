
import prisma from '../config/database.js';

const MODALIDADES = ['FIJA', 'ALTERNADA', 'PERSONALIZADA'];
const INICIOS = ['TRABAJO', 'DIA', 'NOCHE', 'DESCANSO'];
const BLOQUES = ['DIA', 'NOCHE'];

const esFechaISO = (valor) =>
  typeof valor === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(valor) &&
  !Number.isNaN(new Date(`${valor}T00:00:00.000Z`).getTime()) &&
  new Date(`${valor}T00:00:00.000Z`).toISOString().slice(0, 10) === valor;

const aFechaUTC = (valor) =>
  new Date(`${valor}T00:00:00.000Z`);

const fechaHoyLocal = () => {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
};

function responderError(res, error) {
  if (error.esValidacion) {
    return res.status(400).json({ error: error.message });
  }

  console.error('ERROR EN CONFIGURACIÓN DE ROTACIÓN:', error);
  return res.status(500).json({
    error: 'Error al procesar la configuración de rotación',
  });
}

function errorValidacion(mensaje) {
  const error = new Error(mensaje);
  error.esValidacion = true;
  return error;
}

export async function listarConfiguracionesRotacion(req, res) {
  try {
    const { empleadoId } = req.params;
    const empresaId = req.usuario?.empresaId;

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada',
      });
    }

    const empleado = await prisma.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      select: {
        id: true,
        nombres: true,
        apellidos: true,
        documento: true,
      },
    });

    if (!empleado) {
      return res.status(404).json({
        error: 'Empleado no encontrado en la empresa del usuario',
      });
    }

    const historial = await prisma.configuracionRotacion.findMany({
      where: { empleadoId },
      include: {
        turnoFijo: true,
        turnoDia: true,
        turnoNoche: true,
        pasos: {
          include: { turno: true },
          orderBy: { posicion: 'asc' },
        },
      },
      orderBy: { fechaInicio: 'desc' },
    });

    const hoy = aFechaUTC(fechaHoyLocal());

    const vigente = historial.find((configuracion) => {
      const inicio = new Date(configuracion.fechaInicio);
      const fin = configuracion.fechaFin
        ? new Date(configuracion.fechaFin)
        : null;

      return inicio <= hoy && (!fin || fin >= hoy);
    }) ?? null;

    return res.json({ empleado, vigente, historial });
  } catch (error) {
    return responderError(res, error);
  }
}

export async function guardarConfiguracionRotacion(req, res) {
  try {
    const { empleadoId } = req.params;
    const empresaId = req.usuario?.empresaId;

    const {
      modalidad,
      diasTrabajo,
      diasDescanso,
      inicioRotacion,
      bloquePosteriorDescanso = null,
      fechaInicio,
      turnoFijoId = null,
      turnoDiaId = null,
      turnoNocheId = null,
      pasos = [],
    } = req.body ?? {};

    if (!empresaId) {
      return res.status(403).json({
        error: 'El usuario no tiene una empresa asociada',
      });
    }

    const empleado = await prisma.empleado.findFirst({
      where: { id: empleadoId, empresaId, activo: true },
      select: { id: true },
    });

    if (!empleado) {
      return res.status(404).json({
        error: 'Empleado no encontrado o inactivo',
      });
    }

    if (!MODALIDADES.includes(modalidad)) {
      throw errorValidacion('La modalidad debe ser FIJA, ALTERNADA o PERSONALIZADA');
    }

    if (!esFechaISO(fechaInicio)) {
      throw errorValidacion('La fecha de inicio debe tener formato AAAA-MM-DD');
    }

    if (fechaInicio < fechaHoyLocal()) {
      throw errorValidacion('La configuración debe iniciar hoy o en una fecha futura');
    }

    let trabajo = diasTrabajo;
    let descanso = diasDescanso;
    let inicio = inicioRotacion;
    let bloque = bloquePosteriorDescanso;
    let pasosGuardar = [];

    if (modalidad === 'PERSONALIZADA') {
      if (!Array.isArray(pasos) || pasos.length === 0) {
        throw errorValidacion('Debes agregar los pasos de la rotación personalizada');
      }

      if (pasos.length > 62) {
        throw errorValidacion('La secuencia no puede superar 62 pasos');
      }

      if (turnoFijoId || turnoDiaId || turnoNocheId) {
        throw errorValidacion('La modalidad personalizada utiliza los turnos definidos en sus pasos');
      }

      if (pasos.some((p) =>
       !p ||
       typeof p !== 'object' ||
       Array.isArray(p) ||
       typeof p.esDescanso !== 'boolean' ||
       (p.esDescanso && p.turnoId) ||
       (!p.esDescanso && !p.turnoId)
     )) {
        throw errorValidacion('Cada paso debe ser un descanso o tener un turno seleccionado');
      }

      const ids = [...new Set(
        pasos.filter((p) => !p.esDescanso).map((p) => p.turnoId)
      )];

      if (ids.length === 0) {
        throw errorValidacion('La secuencia debe contener al menos un turno de trabajo');
      }

      const turnos = await prisma.turno.findMany({
        where: { id: { in: ids } },
      });

      if (turnos.length !== ids.length) {
        throw errorValidacion('Uno o más turnos de la secuencia no existen');
      }

      for (const turno of turnos) {
        if (!turno.activo) {
          throw errorValidacion(`El turno ${turno.nombre} está inactivo`);
        }

        if (
          turno.nombre.toLowerCase() === 'descanso' ||
          Number(turno.horasProgramadas ?? 0) <= 0
        ) {
          throw errorValidacion(`El turno ${turno.nombre} no es válido para trabajar`);
        }
      }

      trabajo = pasos.filter((p) => !p.esDescanso).length;
      descanso = pasos.filter((p) => p.esDescanso).length;
      inicio = null;
      bloque = null;

      pasosGuardar = pasos.map((p, i) => ({
        posicion: i + 1,
        esDescanso: p.esDescanso,
        turnoId: p.esDescanso ? null : p.turnoId,
      }));
    } else {
      if (!Number.isInteger(trabajo) || trabajo <= 0) {
        throw errorValidacion('Los días de trabajo deben ser un entero mayor que cero');
      }

      if (!Number.isInteger(descanso) || descanso < 0) {
        throw errorValidacion('Los días de descanso deben ser un entero igual o mayor que cero');
      }

      if (!INICIOS.includes(inicio)) {
        throw errorValidacion('El inicio de rotación no es válido');
      }

      if (modalidad === 'FIJA') {
        if (inicio !== 'TRABAJO' && inicio !== 'DESCANSO') {
          throw errorValidacion('En modalidad fija, el inicio debe ser TRABAJO o DESCANSO');
        }
      if (inicio === 'DESCANSO' && descanso === 0) {
        throw errorValidacion('No puedes iniciar en descanso si la rotación no tiene días de descanso');
        }


        if (!turnoFijoId || turnoDiaId || turnoNocheId) {
          throw errorValidacion('La modalidad fija requiere un turno fijo');
        }

        if (bloque !== null) {
          throw errorValidacion('El bloque posterior solo se utiliza en modalidad alternada');
        }
      }

      if (modalidad === 'ALTERNADA') {
        if (!turnoDiaId || !turnoNocheId || turnoFijoId) {
          throw errorValidacion('La modalidad alternada requiere un turno de día y uno de noche');
        }

        if (turnoDiaId === turnoNocheId) {
          throw errorValidacion('El turno de día y el de noche deben ser diferentes');
        }

        if (!['DIA', 'NOCHE', 'DESCANSO'].includes(inicio)) {
          throw errorValidacion('El inicio alternado debe ser DIA, NOCHE o DESCANSO');
        }

        if (inicio === 'DESCANSO' && !BLOQUES.includes(bloque)) {
          throw errorValidacion('Debes indicar si después del descanso inicia el bloque de día o de noche');
        }
        
        if (inicio === 'DESCANSO' && descanso === 0) {
          throw errorValidacion('No puedes iniciar en descanso si la rotación no tiene días de descanso');
        }

        if (inicio !== 'DESCANSO' && bloque !== null) {
          throw errorValidacion('El bloque posterior solo se indica cuando inicia en descanso');
        }
      }

      const ids = [turnoFijoId, turnoDiaId, turnoNocheId].filter(Boolean);
      const turnos = await prisma.turno.findMany({
        where: { id: { in: ids } },
      });

      if (turnos.length !== ids.length) {
        throw errorValidacion('Uno o más turnos seleccionados no existen');
      }

      for (const turno of turnos) {
        if (!turno.activo) {
          throw errorValidacion(`El turno ${turno.nombre} está inactivo`);
        }

        if (
          turno.nombre.toLowerCase() === 'descanso' ||
          Number(turno.horasProgramadas ?? 0) <= 0
        ) {
          throw errorValidacion(`El turno ${turno.nombre} no es un turno de trabajo válido`);
        }
      }

      if (modalidad === 'ALTERNADA') {
        if (turnos.find((t) => t.id === turnoDiaId)?.tipo !== 'DIA') {
          throw errorValidacion('El turno seleccionado para el día debe ser de tipo DIA');
        }

        if (turnos.find((t) => t.id === turnoNocheId)?.tipo !== 'NOCHE') {
          throw errorValidacion('El turno seleccionado para la noche debe ser de tipo NOCHE');
        }
      }
    }

    const nuevaFechaInicio = aFechaUTC(fechaInicio);
    const diaAnterior = new Date(nuevaFechaInicio.getTime() - 86_400_000);

    const nuevaConfiguracion = await prisma.$transaction(async (tx) => {
      const configuraciones = await tx.configuracionRotacion.findMany({
        where: { empleadoId },
        orderBy: { fechaInicio: 'asc' },
      });

      if (configuraciones.some((c) =>
        new Date(c.fechaInicio).getTime() === nuevaFechaInicio.getTime()
      )) {
        throw errorValidacion('Ya existe una configuración con esa fecha de inicio. Selecciona otra fecha.');
      }

      const anterior = configuraciones.filter((c) =>
        new Date(c.fechaInicio) < nuevaFechaInicio &&
        (!c.fechaFin || new Date(c.fechaFin) >= nuevaFechaInicio)
      );

      if (anterior.length > 1) {
        throw errorValidacion('Hay configuraciones anteriores con fechas superpuestas. Revisa el historial.');
      }

      const posterior = configuraciones.find((c) =>
        new Date(c.fechaInicio) > nuevaFechaInicio
      );

      if (anterior.length === 1) {
        await tx.configuracionRotacion.update({
          where: { id: anterior[0].id },
          data: { fechaFin: diaAnterior },
        });
      }

      const fechaFin = posterior
        ? new Date(new Date(posterior.fechaInicio).getTime() - 86_400_000)
        : null;

      return tx.configuracionRotacion.create({
        data: {
          modalidad,
          diasTrabajo: trabajo,
          diasDescanso: descanso,
          inicioRotacion: inicio,
          bloquePosteriorDescanso: bloque,
          fechaInicio: nuevaFechaInicio,
          fechaFin,
          empleadoId,
          turnoFijoId: modalidad === 'FIJA' ? turnoFijoId : null,
          turnoDiaId: modalidad === 'ALTERNADA' ? turnoDiaId : null,
          turnoNocheId: modalidad === 'ALTERNADA' ? turnoNocheId : null,
          ...(modalidad === 'PERSONALIZADA' && {
            pasos: { create: pasosGuardar },
          }),
        },
        include: {
          turnoFijo: true,
          turnoDia: true,
          turnoNoche: true,
          pasos: {
            include: { turno: true },
            orderBy: { posicion: 'asc' },
          },
        },
      });
    });

    return res.status(201).json({
      mensaje: 'Configuración de rotación guardada correctamente',
      configuracion: nuevaConfiguracion,
    });
  } catch (error) {
    return responderError(res, error);
  }
}
