
import prisma from '../config/database.js';

/**
 * Generación MASIVA de programaciones por ciclo.
 *
 * Una sola llamada crea la quincena/mes de muchos empleados.
 * - ciclo: lista de turnoId (uuid) o 'DESC'. Ej: 4x2 => [T,T,T,T,'DESC','DESC']
 *          También acepta el formato del controller actual: [{tipo:'TRABAJO',turnoId},{tipo:'DESCANSO'}]
 * - posicionInicial (1..n): posición del ciclo que cae en `fechaAncla`.
 * - fechaAncla: permite continuar el ciclo entre quincenas sin recalcular. Por defecto = desde.
 * - escalonar: si true y el empleado no trae posicionInicial, reparte las posiciones
 *              para que no descansen todos el mismo día.
 * - vistaPrevia: calcula todo pero NO guarda.
 * - reemplazar: reemplaza las programaciones PROGRAMADO del rango que no estén
 *               protegidas por novedades aprobadas.
 */

const DIA_MS = 86_400_000;
const MAX_DIAS = 62;
const MAX_EMPLEADOS = 1000;
const TROZO = 2000;
const ESTADOS = ['PROGRAMADO', 'CUMPLIDO', 'CAMBIO', 'AUSENCIA', 'CANCELADO'];

const NOVEDADES_QUE_AUSENTAN = [
  'INCAPACIDAD',
  'AUSENCIA',
  'PERMISO',
  'AUSENCIA_OPERATIVA',
];

export class ErrorValidacion extends Error {}

const aUTC = (iso) => new Date(`${iso}T00:00:00.000Z`);
const aISO = (d) => d.toISOString().slice(0, 10);
const esISO = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(aUTC(s).getTime());
const diasEntre = (a, b) => Math.round((aUTC(b) - aUTC(a)) / DIA_MS);
const mod = (n, m) => ((n % m) + m) % m;

function crearCicloConfiguracion(configuracion) {
  if (configuracion.modalidad === 'PERSONALIZADA') {
    return (configuracion.pasos ?? []).map((paso) =>
      paso.esDescanso
        ? { descanso: true }
        : { turnoId: paso.turnoId }
    );
  }

  const ciclo = [];

  if (configuracion.modalidad === 'FIJA') {
    for (let i = 0; i < configuracion.diasTrabajo; i++) {
      ciclo.push({ turnoId: configuracion.turnoFijoId });
    }

    for (let i = 0; i < configuracion.diasDescanso; i++) {
      ciclo.push({ descanso: true });
    }

    return ciclo;
  }

  if (configuracion.modalidad === 'ALTERNADA') {
    for (let i = 0; i < configuracion.diasTrabajo; i++) {
      ciclo.push({ turnoId: configuracion.turnoDiaId });
    }

    for (let i = 0; i < configuracion.diasDescanso; i++) {
      ciclo.push({ descanso: true });
    }

    for (let i = 0; i < configuracion.diasTrabajo; i++) {
      ciclo.push({ turnoId: configuracion.turnoNocheId });
    }

    for (let i = 0; i < configuracion.diasDescanso; i++) {
      ciclo.push({ descanso: true });
    }

    return ciclo;
  }

  return [];
}

function obtenerPosicionInicial(configuracion) {
  const trabajo = configuracion.diasTrabajo;
  const descanso = configuracion.diasDescanso;

  if (configuracion.modalidad === 'PERSONALIZADA') {
    return 0;
  }

  if (configuracion.modalidad === 'FIJA') {
    return configuracion.inicioRotacion === 'DESCANSO'
      ? trabajo
      : 0;
  }

  if (configuracion.modalidad === 'ALTERNADA') {
    if (configuracion.inicioRotacion === 'DIA') {
      return 0;
    }

    if (configuracion.inicioRotacion === 'NOCHE') {
      return trabajo + descanso;
    }

    if (configuracion.inicioRotacion === 'DESCANSO') {
      return configuracion.bloquePosteriorDescanso === 'DIA'
        ? (2 * trabajo) + descanso
        : trabajo;
    }
  }

  return 0;
}

function normalizarCiclo(ciclo) {
  if (!Array.isArray(ciclo) || ciclo.length === 0) return null;

  const salida = [];

  for (const item of ciclo) {
    if (item === 'DESC' || item === 'DESCANSO' || item?.tipo === 'DESCANSO') {
      salida.push({ descanso: true });
    } else {
      const turnoId = typeof item === 'string' ? item : item?.turnoId;

      if (!turnoId) return null;

      salida.push({ turnoId });
    }
  }

  return salida;
}

async function obtenerTurnoDescanso() {
  return prisma.turno.findFirst({
    where: {
      nombre: { equals: 'Descanso', mode: 'insensitive' },
    },
  });
}

export async function generarMasivo({
  desde,
  hasta,
  asignaciones,
  empresaId,
  ciclo: cicloBase,
  estado = 'PROGRAMADO',
  reemplazar = false,
  vistaPrevia = false,
  escalonar = false,
}) {
  // ---------- validaciones generales ----------
  if (!empresaId) {
  throw new ErrorValidacion(
    'No se pudo identificar la empresa del usuario'
    );
  }

  if (!esISO(desde) || !esISO(hasta)) {
    throw new ErrorValidacion('desde y hasta deben tener formato AAAA-MM-DD');
  }

  const dias = diasEntre(desde, hasta) + 1;

  if (dias < 1 || dias > MAX_DIAS) {
    throw new ErrorValidacion(`El rango debe ser de 1 a ${MAX_DIAS} días`);
  }

  if (!Array.isArray(asignaciones) || asignaciones.length === 0) {
    throw new ErrorValidacion('Debe enviar al menos un empleado en asignaciones');
  }

  if (asignaciones.length > MAX_EMPLEADOS) {
    throw new ErrorValidacion(`Máximo ${MAX_EMPLEADOS} empleados por solicitud`);
  }

  if (!ESTADOS.includes(estado)) {
    throw new ErrorValidacion('Estado de programación no válido');
  }

  const inicio = aUTC(desde);
  const fin = new Date(aUTC(hasta).getTime() + DIA_MS - 1);

  // ---------- carga de datos (pocas consultas, no una por día) ----------
  const ids = [...new Set(asignaciones.map((a) => a.empleadoId).filter(Boolean))];

  const baseNorm = cicloBase ? normalizarCiclo(cicloBase) : null;

  const ciclos = asignaciones.map((a) =>
    a.ciclo ? normalizarCiclo(a.ciclo) : baseNorm
  );

  const turnoIds = new Set();

  ciclos.forEach((c) =>
    c?.forEach((x) => x.turnoId && turnoIds.add(x.turnoId))
  );

  
     const [
    empleados,
    turnos,
    asignacionesObra,
    existentes,
    novedades,
    nominasCerradas,
    configuracionesRotacion,
  ] = await Promise.all([
    prisma.empleado.findMany({
      where: {
        id: { in: ids },
        empresaId,
      },
      select: {
        id: true,
        nombres: true,
        apellidos: true,
        documento: true,
        activo: true,
      },
    }),

    prisma.turno.findMany({
      where: { id: { in: [...turnoIds] } },
    }),

    prisma.asignacionObra.findMany({
      where: {
        empleadoId: { in: ids },
        fechaInicio: { lte: fin },
        OR: [
          { fechaFin: null },
          { fechaFin: { gte: inicio } },
        ],
        obra: {
          empresaId,
        },
      },
      select: {
        empleadoId: true,
        obraId: true,
        fechaInicio: true,
        fechaFin: true,
        estado: true,
      },
      orderBy: {
        fechaInicio: 'asc',
      },
    }),

    prisma.programacion.findMany({
      where: {
        empleadoId: { in: ids },
        fecha: { gte: inicio, lte: fin },
      },
      select: {
        id: true,
        empleadoId: true,
        fecha: true,
        estado: true,
        obraId: true,
      },
    }),

    prisma.novedad.findMany({
      where: {
        empleadoId: { in: ids },
        estado: 'APROBADA',
        tipo: { in: NOVEDADES_QUE_AUSENTAN },
        fecha: { gte: inicio, lte: fin },
      },
      select: {
        empleadoId: true,
        fecha: true,
      },
    }),

    prisma.nomina.findMany({
      where: {
        empleadoId: { in: ids },
        estado: { in: ['CALCULADA', 'APROBADA', 'PAGADA'] },
        periodoInicio: { lte: fin },
        periodoFin: { gte: inicio },
      },
      select: {
        empleadoId: true,
        periodoInicio: true,
        periodoFin: true,
      },
    }),

    prisma.configuracionRotacion.findMany({
      where: {
        empleadoId: { in: ids },
        fechaInicio: { lte: fin },
        OR: [
          { fechaFin: null },
          { fechaFin: { gte: inicio } },
        ],
      },
      include: {
        turnoFijo: true,
        turnoDia: true,
        turnoNoche: true,
        pasos: {
          include: {
            turno: true,
          },
          orderBy: {
            posicion: 'asc',
          },
        },
      },
      orderBy: {
        fechaInicio: 'asc',
      },
    }),
  ]);
  const empPorId = new Map(empleados.map((e) => [e.id, e]));
  const turnoPorId = new Map(turnos.map((t) => [t.id, t]));

  // Incorporar los turnos asociados a las rotaciones guardadas.
  for (const configuracion of configuracionesRotacion) {
    const turnosConfiguracion = [
      configuracion.turnoFijo,
      configuracion.turnoDia,
      configuracion.turnoNoche,
      ...(configuracion.pasos ?? []).map((paso) => paso.turno),
    ];

    for (const turno of turnosConfiguracion) {
      if (turno) {
        turnoPorId.set(turno.id, turno);
      }
    }
  }

  // Historial de configuraciones de rotación por empleado.
  const configuracionesPorEmpleado = new Map();

  for (const configuracion of configuracionesRotacion) {
    const lista =
      configuracionesPorEmpleado.get(configuracion.empleadoId) ?? [];

    lista.push(configuracion);

    configuracionesPorEmpleado.set(
      configuracion.empleadoId,
      lista
    );
  }

  // Obtiene la configuración vigente para una fecha específica.
  const obtenerConfiguracionRotacionVigente = (
    empleadoId,
    fecha
  ) => {
    const historial =
      configuracionesPorEmpleado.get(empleadoId) ?? [];

    const vigentes = historial.filter((configuracion) => {
      const fechaInicio = new Date(configuracion.fechaInicio);
      const fechaFin = configuracion.fechaFin
        ? new Date(configuracion.fechaFin)
        : null;

      return (
        fechaInicio <= fecha &&
        (!fechaFin || fechaFin >= fecha)
      );
    });

    // Si hay configuraciones superpuestas, no elegir una al azar.
    if (vigentes.length !== 1) {
      return null;
    }

    return vigentes[0];
  };

  const asignacionesObraPorEmpleado = new Map();

  for (const asignacion of asignacionesObra) {
    const lista =
      asignacionesObraPorEmpleado.get(asignacion.empleadoId) ?? [];

    lista.push(asignacion);

    asignacionesObraPorEmpleado.set(
      asignacion.empleadoId,
      lista
    );
  }

    const obtenerObraIdVigente = (empleadoId, fecha) => {
    const historial =
      asignacionesObraPorEmpleado.get(empleadoId) ?? [];

    const vigentes = historial.filter((asignacion) => {
      const inicioAsignacion = new Date(asignacion.fechaInicio);
      const finAsignacion = asignacion.fechaFin
        ? new Date(asignacion.fechaFin)
        : null;

      return (
        inicioAsignacion <= fecha &&
        (!finAsignacion || finAsignacion >= fecha)
      );
    });

    // Si hay más de una asignación vigente, no elegir una al azar.
    if (vigentes.length !== 1) {
      return null;
    }

    return vigentes[0].obraId;
  };

  // Fechas en las que existe una novedad aprobada que impide
  // generar una programación de trabajo o de descanso.
  const conNovedad = new Set(
    novedades.map((n) => `${n.empleadoId}|${aISO(n.fecha)}`)
  );

  
  // Fechas protegidas por nóminas CALCULÑADA, APROBADA o PAGADA 
  const conNominaCerrada = new Set();

  for (const nomina of nominasCerradas) {
    const fechaInicio = new Date(nomina.periodoInicio);
    fechaInicio.setUTCHours(0, 0, 0, 0);

    const fechaFin = new Date(nomina.periodoFin);
    fechaFin.setUTCHours(0, 0, 0, 0);

    for (
      let tiempo = fechaInicio.getTime();
      tiempo <= fechaFin.getTime();
      tiempo += DIA_MS
    ) {
      conNominaCerrada.add(
        `${nomina.empleadoId}|${aISO(new Date(tiempo))}`
      );
    }
  }

  // Una fecha está protegida si tiene novedad aprobada
  // o pertenece a una nómina cerrada.
  const fechasProtegidas = new Set([
    ...conNovedad,
    ...conNominaCerrada,
  ]);


  // Las programaciones existentes se conservan cuando:
  // - no se solicitó reemplazar;
  // - su estado no es PROGRAMADO;
  // - o la fecha está protegida por una novedad aprobada
  //   o por una nómina CALCULADA, APROBADA o PAGADA 
    const ocupado = new Set(
    existentes
      .filter((e) => {
        const clave = `${e.empleadoId}|${aISO(e.fecha)}`;

        const obraVigente = obtenerObraIdVigente(
          e.empleadoId,
          aUTC(aISO(e.fecha))
        );

        return (
          !reemplazar ||
          e.estado !== 'PROGRAMADO' ||
          fechasProtegidas.has(clave) ||
          !e.obraId ||
          !obraVigente
        );
      })
      .map((e) => `${e.empleadoId}|${aISO(e.fecha)}`)
  );

  // Solo reemplazar programaciones PROGRAMADO que tengan
  // una asignación de obra vigente para esa fecha.
  const programacionesAReemplazar = reemplazar
    ? existentes
        .filter((e) => {
          const clave = `${e.empleadoId}|${aISO(e.fecha)}`;

          const obraVigente = obtenerObraIdVigente(
            e.empleadoId,
            aUTC(aISO(e.fecha))
          );

          return (
            e.estado === 'PROGRAMADO' &&
            !fechasProtegidas.has(clave) &&
            Boolean(e.obraId) &&
            Boolean(obraVigente)
          );
        })
        .map((e) => e.id)
    : [];

  const necesitaDescanso =
  ciclos.some((c) => c?.some((x) => x.descanso)) ||
  configuracionesRotacion.some(
    (configuracion) =>
      configuracion.diasDescanso > 0 ||
      configuracion.pasos?.some((paso) => paso.esDescanso)
  );

  const turnoDescanso = necesitaDescanso
    ? await obtenerTurnoDescanso()
    : null;

  if (necesitaDescanso && !turnoDescanso && !vistaPrevia) {
    throw new ErrorValidacion(
      'No existe un turno llamado "Descanso". Debe registrarlo antes de generar programaciones con días de descanso.'
    );
  }

  // ---------- construcción ----------
  const filas = [];
  const detalleVistaPrevia = [];
  const resumen = [];
  const errores = [];
  const vistos = new Set();

  let omitidas = 0;

  asignaciones.forEach((a, idx) => {
    const falla = (error) =>
      errores.push({
        empleadoId: a.empleadoId ?? null,
        error,
      });

    const emp = empPorId.get(a.empleadoId);
    const cicloManual = ciclos[idx];
    const historialRotacion =
      configuracionesPorEmpleado.get(a.empleadoId) ?? [];

    if (!a.empleadoId || !emp) {
      return falla('Empleado no encontrado');
    }

    if (vistos.has(a.empleadoId)) {
      return falla('Empleado repetido en la solicitud');
    }

    vistos.add(a.empleadoId);

    if (!emp.activo) {
      return falla('Empleado inactivo');
    }

    if (
  !cicloManual?.length &&
  !historialRotacion.length
) {
  return falla('No tiene ciclo manual ni configuración de rotación');
}

if (
  cicloManual?.some(
    (x) => x.turnoId && !turnoPorId.get(x.turnoId)?.activo
  )
) {
  return falla('Turno inexistente o inactivo');
}

const ciclosConfigurados = historialRotacion.map((configuracion) => ({
  configuracion,
  ciclo: crearCicloConfiguracion(configuracion),
}));

if (
  ciclosConfigurados.some(({ ciclo }) => !ciclo.length)
) {
  return falla('Configuración de rotación vacía o inválida');
}

if (
  ciclosConfigurados.some(({ ciclo }) =>
    ciclo.some(
      (x) => x.turnoId && !turnoPorId.get(x.turnoId)?.activo
    )
  )
) {
  return falla('Turno de rotación inexistente o inactivo');
}

const ancla = a.fechaAncla ?? desde;

if (cicloManual?.length && !esISO(ancla)) {
  return falla('fechaAncla inválida');
}

const pos = cicloManual?.length
  ? Number.isInteger(a.posicionInicial)
    ? a.posicionInicial
    : escalonar
      ? (idx % cicloManual.length) + 1
      : 1
  : 0;

const base = cicloManual?.length
  ? diasEntre(ancla, desde) + pos - 1
  : 0;

    
    const r = {
      empleadoId: emp.id,
      empleado: `${emp.apellidos} ${emp.nombres}`.trim(),
      documento: emp.documento,
      diasTrabajo: 0,
      diasDescanso: 0,
      horas: 0,
      omitidas: 0,
      conNovedad: 0,
      conNominaCerrada: 0,
      sinAsignacion: 0,
    };


    for (let i = 0; i < dias; i++) {
      const fecha = new Date(inicio.getTime() + i * DIA_MS);
      const clave = `${emp.id}|${aISO(fecha)}`;

      
      // Las novedades aprobadas protegen la fecha.
      if (conNovedad.has(clave)) {
        r.conNovedad++;
        r.omitidas++;
        omitidas++;
        continue;
      }

      // Las nóminas cerradas también protegen la fecha.
      if (conNominaCerrada.has(clave)) {
        r.conNominaCerrada =
          (r.conNominaCerrada ?? 0) + 1;
        r.omitidas++;
        omitidas++;
        continue;
      }


      // Respeta programaciones existentes que no se pueden reemplazar.
      if (ocupado.has(clave)) {
        r.omitidas++;
        omitidas++;
        continue;
      }

      // La obra se determina según la asignación vigente en esta fecha.
      const obraIdDia = obtenerObraIdVigente(emp.id, fecha);

      if (!obraIdDia) {
        r.sinAsignacion++;
        r.omitidas++;
        omitidas++;
        continue;
      }

      const configuracionesVigentes = historialRotacion.filter(
        (configuracion) => {
          const fechaInicioConfig = aUTC(aISO(configuracion.fechaInicio));
          const fechaFinConfig = configuracion.fechaFin
            ? aUTC(aISO(configuracion.fechaFin))
            : null;

          return (
            fechaInicioConfig <= fecha &&
            (!fechaFinConfig || fechaFinConfig >= fecha)
          );
        }
      );

      if (configuracionesVigentes.length > 1) {
        falla(`Hay configuraciones de rotación superpuestas para ${aISO(fecha)}`);
        r.omitidas++;
        omitidas++;
        continue;
      }

      let item;

      if (configuracionesVigentes.length === 1) {
        const configuracion = configuracionesVigentes[0];
        const cicloConfigurado = crearCicloConfiguracion(configuracion);
        const diasDesdeConfiguracion = diasEntre(
          aISO(configuracion.fechaInicio),
          aISO(fecha)
        );
        const posicion = obtenerPosicionInicial(configuracion);

        item = cicloConfigurado[
          mod(diasDesdeConfiguracion + posicion, cicloConfigurado.length)
        ];
      } else if (cicloManual?.length) {
        item = cicloManual[mod(base + i, cicloManual.length)];
      } else {
        falla(`No hay configuración de rotación vigente para ${aISO(fecha)}`);
        r.omitidas++;
        omitidas++;
        continue;
      }

      if (item.descanso) {
        r.diasDescanso++;

        filas.push({
          empleadoId: emp.id,
          turnoId: turnoDescanso?.id ?? null,
          obraId: obraIdDia,
          fecha,
          tipoProgramacion: 'DESCANSO',
          horaEntrada: null,
          horaSalida: null,
          horasProgramadas: 0,
          estado: 'PROGRAMADO',
        });

        detalleVistaPrevia.push({
          empleadoId: emp.id,
          fecha: aISO(fecha),
          tipoProgramacion: 'DESCANSO',
          turno: 'Descanso',
          horaEntrada: null,
          horaSalida: null,
          horasProgramadas: 0,
        });
      } else {
        const t = turnoPorId.get(item.turnoId);

        r.diasTrabajo++;
        r.horas += Number(t.horasProgramadas ?? 0);

        filas.push({
          empleadoId: emp.id,
          turnoId: t.id,
          obraId: obraIdDia,
          fecha,
          tipoProgramacion: 'TRABAJO',
          horaEntrada: t.horaEntrada,
          horaSalida: t.horaSalida,
          horasProgramadas: t.horasProgramadas ?? 0,
          estado,
        });

        detalleVistaPrevia.push({
          empleadoId: emp.id,
          fecha: aISO(fecha),
          tipoProgramacion: 'TRABAJO',
          turno: t.nombre,
          horaEntrada: t.horaEntrada,
          horaSalida: t.horaSalida,
          horasProgramadas: t.horasProgramadas ?? 0,
        });
      }
    }

    resumen.push(r);
  });

  
    const totales = {
      empleados: resumen.length,
      filas: filas.length,
      omitidas,
      aReemplazar: programacionesAReemplazar.length,
      conNovedadAprobada: resumen.reduce(
        (s, r) => s + r.conNovedad,
        0
      ),
      conNominaCerrada: resumen.reduce(
        (s, r) => s + r.conNominaCerrada,
        0
      ),
      sinAsignacion: resumen.reduce(
        (s, r) => s + r.sinAsignacion,
        0
      ),
      errores: errores.length,
    };


  if (vistaPrevia) {
  return {
    vistaPrevia: true,
    totales,
    resumen,
    detalle: detalleVistaPrevia,
    errores,
  };
}

  // ---------- guardado en bloque, atómico ----------
  const operaciones = [];

  // Eliminar únicamente los registros seleccionados para reemplazo.
  // No borrar fechas protegidas ni estados distintos de PROGRAMADO.
  if (reemplazar && programacionesAReemplazar.length > 0) {
    operaciones.push(
      prisma.programacion.deleteMany({
        where: {
          id: { in: programacionesAReemplazar },
        },
      })
    );
  }

  for (let i = 0; i < filas.length; i += TROZO) {
    operaciones.push(
      prisma.programacion.createMany({
        data: filas.slice(i, i + TROZO),
        skipDuplicates: true,
      })
    );
  }

  const resultados = operaciones.length
    ? await prisma.$transaction(operaciones)
    : [];

  const cantidadOperacionesBorrado =
    reemplazar && programacionesAReemplazar.length > 0 ? 1 : 0;

  const creadas = resultados
    .slice(cantidadOperacionesBorrado)
    .reduce((s, x) => s + x.count, 0);

  return {
    vistaPrevia: false,
    totales: {
      ...totales,
      creadas,
    },
    resumen,
    errores,
  };
}

export async function generarMasivoHandler(req, res) {
  try {
    const resultado = await generarMasivo({
      ...(req.body ?? {}),
      empresaId: req.usuario?.empresaId,
    });
    return res
      .status(resultado.vistaPrevia ? 200 : 201)
      .json(resultado);
  } catch (error) {
    if (error instanceof ErrorValidacion) {
      return res.status(400).json({ error: error.message });
    }

    console.error('ERROR EN GENERACIÓN MASIVA:', error);

    return res.status(500).json({
      error: 'Error al generar las programaciones',
    });
  }
}
