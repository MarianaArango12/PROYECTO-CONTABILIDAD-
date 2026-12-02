import prisma from "../config/database.js";
import { PARAMETROS_LABORALES } from "../config/parametrosLaborales.js";

function diaUtc(valor, finDelDia) {
  const texto = valor instanceof Date ? valor.toISOString().slice(0, 10) : String(valor).slice(0, 10);
  return new Date(`${texto}T${finDelDia ? "23:59:59.999" : "00:00:00.000"}Z`);
}

function rangoDelPeriodo(desde, hasta) {
  return { gte: diaUtc(desde, false), lte: diaUtc(hasta, true) };
}

// CAMBIO 1: festivos con fecha completa (los que se pasan al lunes no se pueden escribir como mes-día).
// Verificar contra el calendario oficial y agregar los de 2027 cuando corresponda.
const FESTIVOS = [
  "2026-01-01", "2026-01-12", "2026-03-23", "2026-04-02", "2026-04-03",
  "2026-05-01", "2026-05-18", "2026-06-08", "2026-06-15", "2026-06-29",
  "2026-07-20", "2026-08-07", "2026-08-17", "2026-10-12", "2026-11-02",
  "2026-11-16", "2026-12-08", "2026-12-25",
];

function fechaUtc(valor) {
  const iso = String(valor).slice(0, 10);
  return new Date(`${iso}T00:00:00Z`);
}

function textoFecha(valor) {
  const fecha = valor instanceof Date ? valor : fechaUtc(valor);
  const año = fecha.getUTCFullYear();
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getUTCDate()).padStart(2, "0");
  return `${año}-${mes}-${dia}`;
}

export function esFestivo(valor) {
  return FESTIVOS.includes(textoFecha(valor));
}

export function esDomingo(valor) {
  return fechaUtc(valor).getUTCDay() === 0;
}

export function convertirHoraAMinutos(hora) {
  if (!hora) return null;

  const coincidencia = String(hora)
    .trim()
    .match(/^(\d{1,2}):(\d{2})$/);

  if (!coincidencia) return null;

  const horas = Number(coincidencia[1]);
  const minutos = Number(coincidencia[2]);

  if (
    !Number.isInteger(horas) ||
    !Number.isInteger(minutos) ||
    horas < 0 ||
    horas > 23 ||
    minutos < 0 ||
    minutos > 59
  ) {
    return null;
  }

  return horas * 60 + minutos;
}

export function calcularDuracionEntreHoras(entrada, salida) {
  const inicio = convertirHoraAMinutos(entrada);
  const finOriginal = convertirHoraAMinutos(salida);
  if (inicio === null || finOriginal === null) return 0;
  let fin = finOriginal;
  if (fin <= inicio) fin += 24 * 60;
  return (fin - inicio) / 60;
}

function esNocturna(minutos) {
  const hora = Math.floor(minutos / 60);
  return hora < 6 || hora >= 19;
}

export function obtenerSegmentosProgramacion(programacion) {
  const entrada =
    programacion.horaEntrada ??
    programacion.turno?.horaEntrada ??
    null;

  const salida =
    programacion.horaSalida ??
    programacion.turno?.horaSalida ??
    null;

  const inicio = convertirHoraAMinutos(entrada);
  const finOriginal = convertirHoraAMinutos(salida);

  if (inicio === null || finOriginal === null) return [];

  let fin = finOriginal;

  if (fin <= inicio) {
    fin += 24 * 60;
  }

  const fecha = textoFecha(programacion.fecha);
  const bloques = [];

  for (let minuto = inicio; minuto < fin;) {
    const dia = Math.floor(minuto / (24 * 60));
    const minutoDia = minuto % (24 * 60);
    const inicioDia = dia * 24 * 60;

    const fechaBloque = fechaUtc(fecha);
    fechaBloque.setUTCDate(
      fechaBloque.getUTCDate() + dia
    );

    const iso = textoFecha(fechaBloque);

    let corte = Math.min(
      fin,
      inicioDia + 24 * 60
    );

    if (minutoDia < 6 * 60) {
      corte = Math.min(
        corte,
        inicioDia + 6 * 60
      );
    } else if (minutoDia < 19 * 60) {
      corte = Math.min(
        corte,
        inicioDia + 19 * 60
      );
    }

    bloques.push({
      fecha: iso,
      horas: (corte - minuto) / 60,
      nocturna: esNocturna(minutoDia),
      domingo: esDomingo(iso),
      festivo: esFestivo(iso),
    });

    minuto = corte;
  }

  return bloques;
}

export function clasificarHorasPorJornada(segmentos) {
  return segmentos.reduce(
    (total, segmento) => {
      if (segmento.nocturna) total.nocturnas += segmento.horas;
      else total.diurnas += segmento.horas;
      return total;
    },
    { diurnas: 0, nocturnas: 0 },
  );
}

function aprobada(novedad) {
  return !novedad.estado || novedad.estado === "APROBADA";
}

export function tieneIncapacidad(fecha, novedades = [], fechasIncapacidad = []) {
  const dia = textoFecha(fecha);

  if (fechasIncapacidad.includes(dia)) {
    return true;
  }

  return novedades.some(
    (novedad) =>
      aprobada(novedad) &&
      novedad.tipo === "INCAPACIDAD" &&
      textoFecha(novedad.fecha) === dia
  );
}

export function tieneCalamidad(fecha, novedades = []) {
  const dia = textoFecha(fecha);

  return novedades.some((novedad) => {
    if (
      !aprobada(novedad) ||
      novedad.tipo !== "CALAMIDAD_FAMILIAR"
    ) {
      return false;
    }

    const cantidad = Number(novedad.cantidad ?? 1);

    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      return false;
    }

    const fechaInicial = fechaUtc(textoFecha(novedad.fecha));

    for (let i = 0; i < cantidad; i++) {
      const fechaCalamidad = new Date(fechaInicial);
      fechaCalamidad.setUTCDate(
        fechaCalamidad.getUTCDate() + i
      );

      if (textoFecha(fechaCalamidad) === dia) {
        return true;
      }
    }

    return false;
  });
}

export function calcularIncapacidades(
  novedades,
  salarioMensual,
  periodoInicio,
  periodoFin
) {
  const valorDia = salarioMensual / 30;

  if (
    !Number.isFinite(salarioMensual) ||
    salarioMensual <= 0 ||
    !periodoInicio ||
    !periodoFin
  ) {
    return { cantidadDias: 0, valorDia, valorTotal: 0, detalle: [] };
  }

  const inicio = textoFecha(periodoInicio);
  const fin = textoFecha(periodoFin);
  const fechasPorDia = new Map();
  const diasFinalesPorId = new Map();

  const incapacidades = novedades
    .filter(
      (novedad) =>
        aprobada(novedad) &&
        novedad.tipo === "INCAPACIDAD"
    )
    .sort(
      (a, b) =>
        textoFecha(a.fecha).localeCompare(textoFecha(b.fecha))
    );

  for (const novedad of incapacidades) {
    const cantidad = Number(novedad.cantidad ?? 1);

    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      continue;
    }

    let diaInicial = 1;

    // Una prórroga continúa el conteo de su incapacidad anterior.
    if (novedad.esProrroga) {
      const incapacidadAnteriorId = novedad.incapacidadAnteriorId;

      // No calcular una prórroga si no encontramos su antecedente aprobado.
      if (
        !incapacidadAnteriorId ||
        !diasFinalesPorId.has(incapacidadAnteriorId)
      ) {
        continue;
      }

      diaInicial =
        diasFinalesPorId.get(incapacidadAnteriorId) + 1;
    }

    const diaFinal = diaInicial + cantidad - 1;

    // Guardar el último día acumulado para posibles prórrogas posteriores.
    diasFinalesPorId.set(novedad.id, diaFinal);

    const fechaInicial = fechaUtc(textoFecha(novedad.fecha));

    for (let i = 0; i < cantidad; i++) {
      const fecha = new Date(fechaInicial);
      fecha.setUTCDate(fecha.getUTCDate() + i);

      const fechaTexto = textoFecha(fecha);

      if (fechaTexto < inicio || fechaTexto > fin) {
        continue;
      }

      if (!fechasPorDia.has(fechaTexto)) {
        fechasPorDia.set(fechaTexto, {
          fecha: fechaTexto,
          dia: diaInicial + i,
        });
      }
    }
  }

  const parametrosIncapacidad =
    PARAMETROS_LABORALES.incapacidad?.enfermedadGeneral ?? {};

  const dias1a90 = parametrosIncapacidad.dias1a90 ?? 2 / 3;
  const dias91a180 = parametrosIncapacidad.dias91a180 ?? 0.5;

  const detalle = [...fechasPorDia.values()]
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((item) => {
      const porcentaje =
        item.dia <= 90
          ? dias1a90
          : item.dia <= 180
            ? dias91a180
            : 0;

      return {
        fecha: item.fecha,
        dia: item.dia,
        porcentaje,
        valor: valorDia * porcentaje,
      };
    });

  return {
    cantidadDias: detalle.length,
    valorDia,
    valorTotal: detalle.reduce(
      (total, item) => total + item.valor,
      0
    ),
    detalle,
  };
}

export function calcularDescuentoCalamidad(
  novedades,
  salarioMensual,
  periodoInicio,
  periodoFin,
  fechasIncapacidad = []
) {
  const valorDia = Number(salarioMensual) / 30;

  if (
    !Number.isFinite(valorDia) ||
    valorDia <= 0 ||
    !periodoInicio ||
    !periodoFin
  ) {
    return {
      cantidadDias: 0,
      valorDia,
      valorTotal: 0,
      detalle: [],
    };
  }

  const inicio = textoFecha(periodoInicio);
  const fin = textoFecha(periodoFin);
  const fechas = new Map();

  const calamidades = novedades.filter(
    (novedad) =>
      aprobada(novedad) &&
      novedad.tipo === "CALAMIDAD_FAMILIAR" &&
      novedad.remunerada === false
  );

  for (const novedad of calamidades) {
    const cantidad = Number(novedad.cantidad ?? 1);

    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      continue;
    }

    const fechaInicial = fechaUtc(textoFecha(novedad.fecha));

    for (let i = 0; i < cantidad; i++) {
      const fecha = new Date(fechaInicial);
      fecha.setUTCDate(fecha.getUTCDate() + i);

      const dia = textoFecha(fecha);

      if (
        dia < inicio ||
        dia > fin ||
        fechasIncapacidad.includes(dia)
      ) {
        continue;
      }

      fechas.set(dia, {
        fecha: dia,
        valor: valorDia,
      });
    }
  }

  const detalle = [...fechas.values()].sort(
    (a, b) => a.fecha.localeCompare(b.fecha)
  );

  return {
    cantidadDias: detalle.length,
    valorDia,
    valorTotal: detalle.reduce(
      (total, item) => total + item.valor,
      0
    ),
    detalle,
  };
}

//Analizar las programaciones, cumplidas distribuye las horas por quincena 
//Y calcula horas ordinarias, extras, recargos y descansos remunerados

// Analizar las programaciones cumplidas, distribuye las horas por quincena
// y calcula horas ordinarias, extras, recargos y descansos remunerados.
export function analizarProgramaciones(
  programaciones,
  segundo = [],
  tercero,
  fechasIncapacidad = [],
  periodoInicio = null,
  periodoFin = null
) {
  const novedades = Array.isArray(tercero)
    ? tercero
    : Array.isArray(segundo)
      ? segundo
      : [];

  const inicioPeriodo = periodoInicio ? textoFecha(periodoInicio) : null;
  const finPeriodo = periodoFin ? textoFecha(periodoFin) : null;

    const fechaInicioDentroPeriodo = (fecha) => {
      const fechaTexto = textoFecha(fecha);

      if (inicioPeriodo && fechaTexto < inicioPeriodo) return false;
      if (finPeriodo && fechaTexto > finPeriodo) return false;

      return true;
  };

  const tope = PARAMETROS_LABORALES.horasOrdinariasQuincena ?? 91;
  const horasDescanso = PARAMETROS_LABORALES.horasDescanso ?? 7;

  let acumuladas = 0;
  let totalHorasTrabajadas = 0;
  let totalHorasNocturnas = 0;
  let totalHorasDomingo = 0;
  let totalHorasDescansoRemunerado = 0;
  let ordinarias = 0;
  let extraDiurnas = 0;
  let extraNocturnas = 0;
  let extraDiurnasFestivas = 0;
  let extraNocturnasFestivas = 0;
  let recargoNocturno = 0;
  let recargoFestivo = 0;
  let recargoNocturnoFestivo = 0;

  const detalle = [];

  for (const programacion of programaciones) {
    const fecha = textoFecha(programacion.fecha);
    // El turno completo pertenece al período de su fecha de inicio.
    if (!fechaInicioDentroPeriodo(fecha)) continue;

    if (programacion.tipoProgramacion === "DESCANSO") {

      totalHorasDescansoRemunerado += horasDescanso;

      detalle.push({
        fecha,
        tipoProgramacion: "DESCANSO",
        horasTrabajadas: 0,
        incapacidad: false,
      });

      continue;
    }

    let trabajadas = 0;
    let incapacidad = false;
    let calamidad = false;

    const segmentos = obtenerSegmentosProgramacion({
      ...programacion,
      fecha,
    });

    for (const bloque of segmentos) {
      const fechaBloque = bloque.fecha ?? fecha;


        const bloqueConIncapacidad = tieneIncapacidad(
        fechaBloque,
        novedades,
        fechasIncapacidad
      );

      const bloqueConCalamidad = tieneCalamidad(
        fechaBloque,
        novedades
      );

      if (bloqueConIncapacidad || bloqueConCalamidad) {
        incapacidad = incapacidad || bloqueConIncapacidad;
        calamidad = calamidad || bloqueConCalamidad;
        continue;
      }

      if (bloque.nocturna) {
        totalHorasNocturnas += bloque.horas;
      }

      if (bloque.domingo) {
        totalHorasDomingo += bloque.horas;
      }

      const descansoObligatorio = bloque.domingo || bloque.festivo;

      trabajadas += bloque.horas;

      const horasOrdinariasRestantes = Math.max(0, tope - acumuladas);
      const horasOrdinariasBloque = Math.min(
        bloque.horas,
        horasOrdinariasRestantes
      );
      const horasExtraBloque = bloque.horas - horasOrdinariasBloque;

      // Los recargos dominicales y festivos aplican desde la primera hora.
      // El recargo nocturno ordinario aplica después de completar las 91 horas.
      if (descansoObligatorio && bloque.nocturna) {
        recargoNocturnoFestivo += horasOrdinariasBloque;
      } else if (descansoObligatorio) {
        recargoFestivo += horasOrdinariasBloque;
      } else if (bloque.nocturna) {
        recargoNocturno += horasOrdinariasBloque;
      }

      if (horasOrdinariasBloque > 0) {
        ordinarias += horasOrdinariasBloque;
        acumuladas += horasOrdinariasBloque;
      }
      if (horasExtraBloque > 0) {
        if (descansoObligatorio && bloque.nocturna) {
          extraNocturnasFestivas += horasExtraBloque;
        } else if (descansoObligatorio) {
          extraDiurnasFestivas += horasExtraBloque;
        } else if (bloque.nocturna) {
          extraNocturnas += horasExtraBloque;
        } else {
          extraDiurnas += horasExtraBloque;
        }
      }
    }

    totalHorasTrabajadas += trabajadas;

    detalle.push({
      fecha,
      tipoProgramacion: "TRABAJO",
      horasTrabajadas: trabajadas,
      incapacidad,
      calamidad,
    });
  }

  return {
  totalHorasTrabajadas,
  totalHorasNocturnas,
  totalHorasDomingo,
  totalHorasDescansoRemunerado,
  horasOrdinarias: ordinarias,
  horasExtraDiurnas: extraDiurnas,
  horasExtraNocturnas: extraNocturnas,
  horasExtraDiurnasFestivas: extraDiurnasFestivas,
  horasExtraNocturnasFestivas: extraNocturnasFestivas,
  horasExtraTotales:
    extraDiurnas +
    extraNocturnas +
    extraDiurnasFestivas +
    extraNocturnasFestivas,
  recargoNocturno,
  recargoFestivo,
  recargoNocturnoFestivo,
  detalle,
};
}


export function calcularHorasExtra(analisis, valorHora) {
  const extra = PARAMETROS_LABORALES.horasExtra ?? {
    diurna: 0.25,
    nocturna: 0.75,
    festivaDiurna: 1,
    festivaNocturna: 1.5,
  };
  const horas = analisis.horasExtraTotales ?? 0;
  const valor =
    valorHora *
    ((analisis.horasExtraDiurnas ?? 0) * (1 + extra.diurna) +
      (analisis.horasExtraNocturnas ?? 0) * (1 + extra.nocturna) +
      (analisis.horasExtraDiurnasFestivas ?? 0) * (1 + (extra.festivaDiurna ?? extra.dominicalDiurna ?? 1)) +
      (analisis.horasExtraNocturnasFestivas ?? 0) * (1 + (extra.festivaNocturna ?? extra.dominicalNocturna ?? 1.5)));
  return { horas, valor: Math.round(valor) };
}

export function calcularRecargos(novedades, valorHora) {
  let totalHorasNocturnas = 0;
  let totalHorasDominicales = 0;
  let totalHorasFestivas = 0;

  for (const novedad of novedades) {
    if (!aprobada(novedad)) continue;
    const cantidad = Number(novedad.cantidad) || 0;
    if (novedad.tipo === "NOCTURNO") totalHorasNocturnas += cantidad;
    if (novedad.tipo === "DOMINICAL") totalHorasDominicales += cantidad;
    if (novedad.tipo === "FESTIVO") totalHorasFestivas += cantidad;
  }

  const valorNocturno = totalHorasNocturnas * valorHora * PARAMETROS_LABORALES.recargos.nocturno;
  const valorDominical = totalHorasDominicales * valorHora * PARAMETROS_LABORALES.recargos.dominical;
  const valorFestivo = totalHorasFestivas * valorHora * PARAMETROS_LABORALES.recargos.festivo;
  const valorTotal = valorNocturno + valorDominical + valorFestivo;

  return {
    totalHorasNocturnas,
    totalHorasDominicales,
    totalHorasFestivas,
    valorHoraOrdinaria: valorHora,
    valorNocturno,
    valorDominical,
    valorFestivo,
    valorTotal,
  };
}

export async function obtenerNovedadesAprobadas(empleadoId, periodoInicio, periodoFin) {
  return prisma.novedad.findMany({
    where: {
      empleadoId,
      estado: "APROBADA",
      fecha: rangoDelPeriodo(periodoInicio, periodoFin),
    },
    orderBy: { fecha: "asc" },
  });
}

export async function obtenerHistorialIncapacidades(
  empleadoId,
  periodoFin
) {
  return prisma.novedad.findMany({
    where: {
      empleadoId,
      estado: "APROBADA",
      tipo: "INCAPACIDAD",
      fecha: {
        lte: diaUtc(periodoFin, true),
      },
    },
    orderBy: {
      fecha: "asc",
    },
  });
}

export async function obtenerHistorialCalamidades(
  empleadoId,
  periodoFin
) {

  const resultados = await prisma.novedad.findMany({
    where: {
      empleadoId,
      estado: "APROBADA",
      tipo: "CALAMIDAD_FAMILIAR",
      fecha: {
        lte: diaUtc(periodoFin, true),
      },
    },
    orderBy: {
      fecha: "asc",
    },
  });

  return resultados;
}

//Consulta las programacones cumplidas del empleado 
//incluyendo el dia anterior para identificar turnos que cruzan la quincena 
export async function obtenerProgramacionesCumplidas(
  empleadoId,
  periodoInicio,
  periodoFin
) {
  const inicioConsulta = new Date(
    diaUtc(periodoInicio, false).getTime() - 86400000
  );

  return prisma.programacion.findMany({
    where: {
      empleadoId,
      fecha: {
        gte: inicioConsulta,
        lte: diaUtc(periodoFin, true),
      },
      OR: [
        { estado: "CUMPLIDO", tipoProgramacion: "TRABAJO" },
        { estado: "CUMPLIDO", tipoProgramacion: "DESCANSO" },
      ],
    },
    include: {
      turno: {
        select: {
          id: true,
          nombre: true,
          horaEntrada: true,
          horaSalida: true,
          horasProgramadas: true,
          jornada: true,
          tipo: true,
          activo: true,
        },
      },
    },
    orderBy: { fecha: "asc" },
  });
}
