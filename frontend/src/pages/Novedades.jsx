
import { useEffect, useState } from 'react';

import {
  obtenerNovedades,
  crearNovedad,
  aprobarNovedad,
  rechazarNovedad,
} from '../services/novedades.service.js';

import { obtenerEmpleados } from '../services/empleados.service.js';

const TIPOS_NOVEDAD = {
  OPERATIVA: [
    { value: 'CAMBIO_TURNO', label: 'Cambio de turno' },
    { value: 'REPROGRAMACION', label: 'Reprogramación' },
    { value: 'COBERTURA_TURNO', label: 'Cobertura de turno' },
    { value: 'AUSENCIA_OPERATIVA', label: 'Ausencia operativa' },
    { value: 'LLEGADA_TARDE', label: 'Llegada tarde' },
    { value: 'RETIRO_ANTICIPADO', label: 'Retiro anticipado' },
    { value: 'CAMBIO_PUESTO', label: 'Cambio de puesto' },
  ],

  LABORAL: [
    { value: 'HORA_EXTRA', label: 'Hora extra diurna' },
    { value: 'HORA_EXTRA_NOCTURNA', label: 'Hora extra nocturna' },
    { value: 'HORA_EXTRA_DOMINICAL', label: 'Hora extra dominical diurna' },
    { value: 'HORA_EXTRA_DOMINICAL_NOCTURNA', label: 'Hora extra dominical nocturna' },
    { value: 'HORA_EXTRA_FESTIVA', label: 'Hora extra festiva diurna' },
    { value: 'HORA_EXTRA_FESTIVA_NOCTURNA', label: 'Hora extra festiva nocturna' },
    { value: 'RECARGO', label: 'Recargo nocturno' },
    { value: 'DOMINICAL', label: 'Recargo dominical' },
    { value: 'FESTIVO', label: 'Recargo festivo' },
    { value: 'INCAPACIDAD', label: 'Incapacidad' },
    { value: 'CALAMIDAD_FAMILIAR', label: 'Calamidad familiar' },
    { value: 'PERMISO', label: 'Permiso' },
    { value: 'AUSENCIA', label: 'Ausencia' },
    { value: 'BONIFICACION', label: 'Bonificación' },
    { value: 'DESCUENTO', label: 'Descuento' },
    { value: 'OTRA', label: 'Otra' },
  ],
};

const NOMBRES_TIPOS = {
  CAMBIO_TURNO: 'Cambio de turno',
  REPROGRAMACION: 'Reprogramación',
  COBERTURA_TURNO: 'Cobertura de turno',
  AUSENCIA_OPERATIVA: 'Ausencia operativa',
  LLEGADA_TARDE: 'Llegada tarde',
  RETIRO_ANTICIPADO: 'Retiro anticipado',
  CAMBIO_PUESTO: 'Cambio de puesto',
  CALAMIDAD_FAMILIAR: 'Calamidad familiar',

  HORA_EXTRA: 'Hora extra diurna',
  HORA_EXTRA_NOCTURNA: 'Hora extra nocturna',
  HORA_EXTRA_DOMINICAL: 'Hora extra dominical diurna',
  HORA_EXTRA_DOMINICAL_NOCTURNA: 'Hora extra dominical nocturna',
  HORA_EXTRA_FESTIVA: 'Hora extra festiva diurna',
  HORA_EXTRA_FESTIVA_NOCTURNA: 'Hora extra festiva nocturna',

  RECARGO: 'Recargo nocturno',
  DOMINICAL: 'Recargo dominical',
  FESTIVO: 'Recargo festivo',

  INCAPACIDAD: 'Incapacidad',
  PERMISO: 'Permiso',
  AUSENCIA: 'Ausencia',
  BONIFICACION: 'Bonificación',
  DESCUENTO: 'Descuento',
  OTRA: 'Otra',
};

const NOMBRES_CATEGORIAS = {
  OPERATIVA: 'Operativa',
  LABORAL: 'Laboral',
};

function formatearFecha(fecha) {
  if (!fecha) {
    return '-';
  }

  const fechaTexto = String(fecha).slice(0, 10);
  const [anio, mes, dia] = fechaTexto.split('-');

  return `${dia}/${mes}/${anio}`;
}

// Convierte una fecha a formato YYYY-MM-DD.
function obtenerFechaTexto(fecha) {
  if (!fecha) {
    return '';
  }

  return String(fecha).slice(0, 10);
}

// Calcula el último día de una incapacidad.
function calcularFechaFinIncapacidad(novedad) {
  const fechaTexto = obtenerFechaTexto(novedad.fecha);
  const cantidad = Number(novedad.cantidad);

  if (!fechaTexto || !Number.isInteger(cantidad) || cantidad <= 0) {
    return null;
  }

  const fecha = new Date(`${fechaTexto}T00:00:00.000Z`);

  if (Number.isNaN(fecha.getTime())) {
    return null;
  }

  fecha.setUTCDate(fecha.getUTCDate() + cantidad - 1);

  return fecha;
}

// Obtiene las incapacidades aprobadas que pueden ser antecedentes
// de una nueva prórroga.
function obtenerIncapacidadesAnteriores(
  novedades,
  empleadoId,
  fechaInicio
) {
  if (!empleadoId || !fechaInicio) {
    return [];
  }

  const inicio = new Date(`${fechaInicio}T00:00:00.000Z`);

  if (Number.isNaN(inicio.getTime())) {
    return [];
  }

  return novedades.filter((novedad) => {
    if (
      novedad.tipo !== 'INCAPACIDAD' ||
      novedad.estado !== 'APROBADA' ||
      novedad.empleadoId !== empleadoId
    ) {
      return false;
    }

    // No permitir utilizar una incapacidad que ya tenga
    // una prórroga pendiente o aprobada.
    const tieneProrrogaActiva = novedades.some(
      (otra) =>
        otra.esProrroga === true &&
        otra.incapacidadAnteriorId === novedad.id &&
        otra.estado !== 'RECHAZADA'
    );

    if (tieneProrrogaActiva) {
      return false;
    }

    const fechaFin = calcularFechaFinIncapacidad(novedad);

    if (!fechaFin) {
      return false;
    }

    const diferenciaDias = Math.round(
      (inicio.getTime() - fechaFin.getTime()) /
      (1000 * 60 * 60 * 24)
    );

    // La prórroga debe comenzar exactamente
    // al día siguiente de terminar la incapacidad anterior.
    return diferenciaDias === 1;
  });
}

function formatearEstado(estado) {
  switch (estado) {
    case 'PENDIENTE':
      return 'Pendiente';

    case 'APROBADA':
      return 'Aprobada';

    case 'RECHAZADA':
      return 'Rechazada';

    default:
      return estado || '-';
  }
}

function obtenerClaseEstado(estado) {
  switch (estado) {
    case 'APROBADA':
      return 'estado-aprobada';

    case 'RECHAZADA':
      return 'estado-rechazada';

    case 'PENDIENTE':
      return 'estado-pendiente';

    default:
      return '';
  }
}

function Novedades() {
  const [empleados, setEmpleados] = useState([]);
  const [novedades, setNovedades] = useState([]);

  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');

  // Filtros de la tabla.
  const [empleadoFiltro, setEmpleadoFiltro] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState('TODOS');

    const [formulario, setFormulario] = useState({
    empleadoId: '',
    categoria: '',
    tipo: '',
    fecha: '',
    cantidad: '',
    observacion: '',
    esSalarial: '',
    esProrroga: false,
    incapacidadAnteriorId: '',
  });

  useEffect(() => {
    cargarDatos();
  }, []);

  async function cargarDatos() {
    try {
      setCargando(true);
      setError('');

      const [datosEmpleados, datosNovedades] =
        await Promise.all([
          obtenerEmpleados(),
          obtenerNovedades(),
        ]);

      setEmpleados(
        Array.isArray(datosEmpleados)
          ? datosEmpleados
          : []
      );

      setNovedades(
        Array.isArray(datosNovedades)
          ? datosNovedades
          : []
      );
    } catch (error) {
      console.error(error);

      setError(
        error.message ||
        'No se pudieron cargar los datos'
      );
    } finally {
      setCargando(false);
    }
  }

  function manejarCambio(e) {
  const { name, value } = e.target;

  if (name === 'categoria') {
    setFormulario((anterior) => ({
      ...anterior,
      categoria: value,
      tipo: '',
      esSalarial: '',
      esProrroga: false,
      incapacidadAnteriorId: '',
    }));

    return;
  }

  if (name === 'empleadoId') {
    setFormulario((anterior) => ({
      ...anterior,
      empleadoId: value,
      esSalarial: '',
      esProrroga: false,
      incapacidadAnteriorId: '',
    }));

    return;
  }

  if (name === 'tipo') {
    setFormulario((anterior) => ({
      ...anterior,
      tipo: value,
      esSalarial: '',
      esProrroga: false,
      incapacidadAnteriorId: '',
    }));

    return;
  }

  setFormulario((anterior) => ({
    ...anterior,
    [name]: value,
  }));
}

  async function manejarSubmit(e) {
    e.preventDefault();

    setError('');
    setMensaje('');

    if (
      !formulario.empleadoId ||
      !formulario.categoria ||
      !formulario.tipo ||
      !formulario.fecha
    ) {
      setError(
        'Empleado, categoría, tipo y fecha son obligatorios.'
      );

      return;
    }

    if (formulario.tipo === 'INCAPACIDAD') {
      const cantidad = Number(formulario.cantidad);

      if (
        !Number.isInteger(cantidad) ||
        cantidad <= 0
      ) {
        setError(
          'La cantidad de días de incapacidad debe ser un número entero mayor que cero.'
        );

        return;
      }
    }

        if (
      formulario.tipo === 'BONIFICACION' ||
      formulario.tipo === 'DESCUENTO'
    ) {
      const valor = Number(formulario.cantidad);

      if (
        formulario.cantidad === '' ||
        !Number.isFinite(valor) ||
        valor <= 0
      ) {
        setError(
          'El valor de la bonificación o descuento debe ser mayor que cero.'
        );

        return;
      }

      if (!formulario.observacion.trim()) {
        setError(
          'Debes indicar el motivo de la bonificación o del descuento.'
        );

        return;
      }
    }

    if (
      formulario.tipo === 'BONIFICACION' &&
      formulario.esSalarial !== 'true' &&
      formulario.esSalarial !== 'false'
    ) {
      setError(
        'Debes indicar si la bonificación es salarial o no salarial.'
      );

      return;
    }

    if (
      formulario.tipo === 'INCAPACIDAD' &&
      formulario.esProrroga
    ) {
      const incapacidadValida =
        incapacidadesAnterioresDisponibles.some(
          (novedad) =>
            novedad.id === formulario.incapacidadAnteriorId
        );

      if (!incapacidadValida) {
        setError(
          'Selecciona una incapacidad anterior aprobada y válida para esta prórroga.'
        );

        return;
      }
    }

    try {
      setGuardando(true);

      const datos = {
        empleadoId: formulario.empleadoId,
        categoria: formulario.categoria,
        tipo: formulario.tipo,
        fecha: formulario.fecha,

        cantidad:
          formulario.cantidad === ''
            ? null
            : Number(formulario.cantidad),

                observacion:
                  formulario.observacion.trim() || null,

                esSalarial:
                  formulario.tipo === 'BONIFICACION'
                    ? formulario.esSalarial === 'true'
                    : null,

                esProrroga:
          formulario.tipo === 'INCAPACIDAD' &&
          formulario.esProrroga === true,

        incapacidadAnteriorId:
          formulario.tipo === 'INCAPACIDAD' &&
          formulario.esProrroga
            ? formulario.incapacidadAnteriorId
            : null,
      };

      await crearNovedad(datos);

      setMensaje(
        formulario.esProrroga
          ? 'La prórroga de incapacidad fue registrada correctamente.'
          : 'La novedad fue registrada correctamente.'
      );

      setEmpleadoFiltro(formulario.empleadoId);
      setFormulario({
        empleadoId: '',
        categoria: '',
        tipo: '',
        fecha: '',
        cantidad: '',
        observacion: '',
        esSalarial: '',
        esProrroga: false,
        incapacidadAnteriorId: '',
      });

      await cargarDatos();
    } catch (error) {
      console.error(error);

      setError(
        error.message ||
        'No se pudo registrar la novedad.'
      );
    } finally {
      setGuardando(false);
    }
  }

  async function manejarAprobar(id) {
    const novedad = novedades.find(
      (item) => item.id === id
    );

    if (!novedad) {
      setError('No se encontró la novedad.');
      return;
    }

    let remunerada;

    if (novedad.tipo === 'CALAMIDAD_FAMILIAR') {
      const decision = window.prompt(
        'APROBAR CALAMIDAD FAMILIAR\n\n' +
        'Escribe una de estas dos opciones:\n\n' +
        'REMUNERADA: se aprueba y los días se reconocen como pagados.\n\n' +
        'NO REMUNERADA: se aprueba, pero los días no se reconocen como pagados.\n\n' +
        'Escribe REMUNERADA o NO REMUNERADA:'
      );

      if (decision === null) {
        return;
      }

      const respuesta = decision.trim().toUpperCase();

      if (
        respuesta !== 'REMUNERADA' &&
        respuesta !== 'NO REMUNERADA'
      ) {
        setError(
          'Opción inválida. Escribe REMUNERADA o NO REMUNERADA.'
        );

        return;
      }

      remunerada = respuesta === 'REMUNERADA';
    } else {
      const confirmar = window.confirm(
        '¿Estás seguro de que deseas aprobar esta novedad?'
      );

      if (!confirmar) {
        return;
      }
    }

    try {
      setError('');
      setMensaje('');

      await aprobarNovedad(id, remunerada);

      setMensaje(
        novedad.tipo === 'CALAMIDAD_FAMILIAR'
          ? `Calamidad familiar aprobada como ${
              remunerada ? 'remunerada' : 'no remunerada'
            }.`
          : 'La novedad fue aprobada correctamente.'
      );

      await cargarDatos();
    } catch (error) {
      console.error(error);

      setError(
        error.message ||
        'No se pudo aprobar la novedad.'
      );
    }
  }

  async function manejarRechazar(id) {
    const confirmar = window.confirm(
      '¿Estás seguro de que deseas rechazar esta novedad?'
    );

    if (!confirmar) {
      return;
    }

    try {
      setError('');
      setMensaje('');

      await rechazarNovedad(id);

      setMensaje(
        'La novedad fue rechazada correctamente.'
      );

      await cargarDatos();
    } catch (error) {
      console.error(error);

      setError(
        error.message ||
        'No se pudo rechazar la novedad.'
      );
    }
  }

  const tiposDisponibles =
    formulario.categoria
      ? TIPOS_NOVEDAD[formulario.categoria] || []
      : [];

  const incapacidadesAnterioresDisponibles =
    obtenerIncapacidadesAnteriores(
      novedades,
      formulario.empleadoId,
      formulario.fecha
    );

  const empleadoSeleccionado = empleados.find(
    (empleado) =>
      empleado.id === empleadoFiltro
  );

  const novedadesFiltradas = novedades.filter(
    (novedad) => {
      const coincideEmpleado =
        !empleadoFiltro ||
        novedad.empleadoId === empleadoFiltro;

      const coincideEstado =
        estadoFiltro === 'TODOS' ||
        novedad.estado === estadoFiltro;

      return coincideEmpleado && coincideEstado;
    }
  );

  return (
    <div className="pagina-novedades">

      <div className="encabezado-pagina">
        <div>
          <h2>Novedades</h2>

          <p>
            Registro y gestión de novedades laborales y
            operativas
          </p>
        </div>
      </div>

      {error && (
        <div className="mensaje mensaje-error">
          {error}
        </div>
      )}

      {mensaje && (
        <div className="mensaje mensaje-exito">
          {mensaje}
        </div>
      )}

      {/* REGISTRAR NOVEDAD */}
      <div className="tarjeta">
        <h3>Registrar novedad</h3>

        <form onSubmit={manejarSubmit}>
          <div className="formulario-grid">

            <div className="campo">
              <label htmlFor="empleadoId">
                Empleado
              </label>

              <select
                id="empleadoId"
                name="empleadoId"
                value={formulario.empleadoId}
                onChange={manejarCambio}
                required
              >
                <option value="">
                  Selecciona un empleado
                </option>

                {empleados.map((empleado) => (
                  <option
                    key={empleado.id}
                    value={empleado.id}
                  >
                    {empleado.nombres}{' '}
                    {empleado.apellidos}
                    {' - '}
                    {empleado.documento}
                  </option>
                ))}
              </select>
            </div>

            <div className="campo">
              <label htmlFor="categoria">
                Categoría
              </label>

              <select
                id="categoria"
                name="categoria"
                value={formulario.categoria}
                onChange={manejarCambio}
                required
              >
                <option value="">
                  Selecciona una categoría
                </option>

                <option value="OPERATIVA">
                  Operativa
                </option>

                <option value="LABORAL">
                  Laboral
                </option>
              </select>
            </div>

            <div className="campo">
              <label htmlFor="tipo">
                Tipo de novedad
              </label>

              <select
                id="tipo"
                name="tipo"
                value={formulario.tipo}
                onChange={manejarCambio}
                disabled={!formulario.categoria}
                required
              >
                <option value="">
                  {formulario.categoria
                    ? 'Selecciona un tipo'
                    : 'Primero selecciona una categoría'}
                </option>

                {tiposDisponibles.map((tipo) => (
                  <option
                    key={tipo.value}
                    value={tipo.value}
                  >
                    {tipo.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="campo">
              <label htmlFor="fecha">
                Fecha
              </label>

              <input
                id="fecha"
                name="fecha"
                type="date"
                value={formulario.fecha}
                onChange={manejarCambio}
                required
              />
            </div>

            <div className="campo">
              <label htmlFor="cantidad">
                {formulario.tipo === 'BONIFICACION'
                  ? 'Valor de la bonificación'
                  : formulario.tipo === 'DESCUENTO'
                    ? 'Valor del descuento'
                    : 'Cantidad'}
              </label>

              <input
                id="cantidad"
                name="cantidad"
                type="number"
                min={
                  formulario.tipo === 'INCAPACIDAD'
                    ? '1'
                    : ['BONIFICACION', 'DESCUENTO'].includes(formulario.tipo)
                      ? '0.01'
                      : '0'
                }
                step={
                  formulario.tipo === 'INCAPACIDAD'
                    ? '1'
                    : '0.01'
                }
                value={formulario.cantidad}
                onChange={manejarCambio}
                placeholder={
                  ['BONIFICACION', 'DESCUENTO'].includes(formulario.tipo)
                    ? 'Ej: 150000'
                    : 'Ej: 4'
                }
                required={
                  formulario.tipo === 'INCAPACIDAD' ||
                  ['BONIFICACION', 'DESCUENTO'].includes(formulario.tipo)
                }
              />

              <small>
                {formulario.tipo === 'INCAPACIDAD'
                  ? 'Indica la cantidad de días completos de incapacidad.'
                  : ['BONIFICACION', 'DESCUENTO'].includes(formulario.tipo)
                    ? 'Indica el valor en pesos colombianos.'
                    : 'Horas, días o valor según el tipo de novedad.'}
              </small>
            </div>

            {formulario.tipo === 'BONIFICACION' && (
              <div className="campo">
                <label htmlFor="esSalarial">
                  Naturaleza de la bonificación
                </label>

                <select
                  id="esSalarial"
                  name="esSalarial"
                  value={formulario.esSalarial}
                  onChange={manejarCambio}
                  required
                >
                  <option value="">
                    Selecciona la naturaleza
                  </option>
                  <option value="true">Salarial</option>
                  <option value="false">No salarial</option>
                </select>

                <small>
                  Clasifica según la naturaleza real del pago. Los pagos no salariales tienen reglas legales para el IBC.
                </small>
              </div>
            )}

            {/* OPCIÓN DE PRÓRROGA */}
            {formulario.tipo === 'INCAPACIDAD' && (
              <div className="campo campo-completo">
                <label>
                  <input
                    type="checkbox"
                    checked={formulario.esProrroga}
                    onChange={(e) =>
                      setFormulario((anterior) => ({
                        ...anterior,
                        esProrroga: e.target.checked,
                        incapacidadAnteriorId: '',
                      }))
                    }
                  />

                  {' '}¿Esta incapacidad es una prórroga?
                </label>

                <small>
                  Marca esta opción únicamente cuando el certificado
                  médico indique que continúa una incapacidad anterior.
                </small>
              </div>
            )}

            {/* SELECTOR DE INCAPACIDAD ANTERIOR */}
            {formulario.tipo === 'INCAPACIDAD' &&
              formulario.esProrroga && (
                <div className="campo campo-completo">
                  <label htmlFor="incapacidadAnteriorId">
                    Incapacidad anterior aprobada
                  </label>

                  {!formulario.empleadoId ? (
                    <p>
                      Primero selecciona el empleado.
                    </p>
                  ) : !formulario.fecha ? (
                    <p>
                      Selecciona la fecha de inicio de la prórroga
                      para consultar las incapacidades anteriores válidas.
                    </p>
                  ) : incapacidadesAnterioresDisponibles.length === 0 ? (
                    <p>
                      No se encontraron incapacidades aprobadas
                      que cumplan las condiciones de fecha para este empleado.
                    </p>
                  ) : (
                    <select
                      id="incapacidadAnteriorId"
                      value={formulario.incapacidadAnteriorId}
                      onChange={(e) =>
                        setFormulario((anterior) => ({
                          ...anterior,
                          incapacidadAnteriorId: e.target.value,
                        }))
                      }
                      required
                    >
                      <option value="">
                        Selecciona la incapacidad anterior
                      </option>

                      {incapacidadesAnterioresDisponibles.map(
                        (incapacidad) => (
                          <option
                            key={incapacidad.id}
                            value={incapacidad.id}
                          >
                            Inicio: {formatearFecha(incapacidad.fecha)}
                            {' - '}
                            {incapacidad.cantidad} días
                          </option>
                        )
                      )}
                    </select>
                  )}

                  <small>
                    La incapacidad anterior debe estar aprobada,
                    pertenecer al mismo empleado y cumplir el intervalo
                    máximo de 30 días establecido.
                  </small>
                </div>
              )}

            <div className="campo campo-completo">
              <label htmlFor="observacion">
                {formulario.tipo === 'BONIFICACION'
                  ? 'Motivo de la bonificación'
                  : formulario.tipo === 'DESCUENTO'
                    ? 'Motivo del descuento'
                    : 'Observación'}
              </label>

              <textarea
                id="observacion"
                name="observacion"
                value={formulario.observacion}
                onChange={manejarCambio}
                placeholder={
                  formulario.tipo === 'BONIFICACION'
                    ? 'Describe el motivo de la bonificación'
                    : formulario.tipo === 'DESCUENTO'
                      ? 'Describe el motivo del descuento'
                      : 'Agrega una observación si es necesario'
                }
                rows="3"
                required={['BONIFICACION', 'DESCUENTO'].includes(formulario.tipo)}
              />
            </div>
          </div>

          <div className="acciones-formulario">
            <button
              type="submit"
              disabled={guardando}
            >
              {guardando
                ? 'Guardando...'
                : 'Registrar novedad'}
            </button>
          </div>
        </form>
      </div>

      {/* CONSULTAR NOVEDADES */}
      <div className="tarjeta">

        <div className="titulo-tabla">
          <div>
            <h3>Novedades registradas</h3>

            <p>
              Consulta las novedades de cada empleado.
            </p>
          </div>

          <button
            type="button"
            onClick={cargarDatos}
            disabled={cargando}
          >
            Actualizar
          </button>
        </div>

        {/* FILTROS */}
        <div className="formulario-grid">

          <div className="campo">
            <label htmlFor="empleadoFiltro">
              Empleado
            </label>

            <select
              id="empleadoFiltro"
              value={empleadoFiltro}
              onChange={(e) =>
                setEmpleadoFiltro(e.target.value)
              }
            >
              <option value="">
                Todos los empleados
              </option>

              {empleados.map((empleado) => (
                <option
                  key={empleado.id}
                  value={empleado.id}
                >
                  {empleado.nombres}{' '}
                  {empleado.apellidos}
                </option>
              ))}
            </select>
          </div>

          <div className="campo">
            <label htmlFor="estadoFiltro">
              Estado
            </label>

            <select
              id="estadoFiltro"
              value={estadoFiltro}
              onChange={(e) =>
                setEstadoFiltro(e.target.value)
              }
            >
              <option value="TODOS">
                Todos los estados
              </option>

              <option value="PENDIENTE">
                Pendientes
              </option>

              <option value="APROBADA">
                Aprobadas
              </option>

              <option value="RECHAZADA">
                Rechazadas
              </option>
            </select>
          </div>

        </div>

        {/* EMPLEADO SELECCIONADO */}
        {empleadoSeleccionado && (
          <div className="mensaje mensaje-info">
            Mostrando novedades de:{' '}
            <strong>
              {empleadoSeleccionado.nombres}{' '}
              {empleadoSeleccionado.apellidos}
            </strong>
          </div>
        )}

        {cargando ? (
          <p>Cargando novedades...</p>
        ) : novedadesFiltradas.length === 0 ? (
          <div className="sin-datos">
            <p>
              {empleadoFiltro
                ? 'Este empleado no tiene novedades con los filtros seleccionados.'
                : 'No hay novedades registradas.'}
            </p>
          </div>
        ) : (
          <div className="tabla-contenedor">
            <table>
              <thead>
                <tr>
                  <th>Empleado</th>
                  <th>Categoría</th>
                  <th>Tipo</th>
                  <th>Fecha</th>
                  <th>Valor / cantidad</th>
                  <th>Estado</th>
                  <th>Observación</th>
                  <th>Acciones</th>
                </tr>
              </thead>

              <tbody>
                {novedadesFiltradas.map((novedad) => (
                  <tr key={novedad.id}>

                    <td>
                      {novedad.empleado
                        ? `${novedad.empleado.nombres} ${novedad.empleado.apellidos}`
                        : 'Empleado no disponible'}
                    </td>

                    <td>
                      {NOMBRES_CATEGORIAS[novedad.categoria] ||
                        novedad.categoria}
                    </td>

                    <td>
                      {NOMBRES_TIPOS[novedad.tipo] ||
                        novedad.tipo}

                      {novedad.esProrroga === true && (
                        <small> (Prórroga)</small>
                      )}

                      {novedad.tipo === 'BONIFICACION' && (
                        <small>
                          {novedad.esSalarial === true
                            ? 'Salarial'
                            : novedad.esSalarial === false
                              ? 'No salarial'
                              : 'Sin clasificar'}
                        </small>
                      )}
                    </td>

                    <td>
                      {formatearFecha(novedad.fecha)}
                    </td>

                    <td>
                      {['BONIFICACION', 'DESCUENTO'].includes(novedad.tipo)
                        ? Number.isFinite(Number(novedad.cantidad))
                          ? new Intl.NumberFormat('es-CO', {
                              style: 'currency',
                              currency: 'COP',
                              maximumFractionDigits: 2,
                            }).format(Number(novedad.cantidad))
                          : '-'
                        : novedad.cantidad ?? '-'}
                    </td>

                    <td>
                      <span
                        className={`estado ${obtenerClaseEstado(
                          novedad.estado
                        )}`}
                      >
                        {novedad.tipo === 'CALAMIDAD_FAMILIAR' &&
                        novedad.estado === 'APROBADA'
                          ? novedad.remunerada === true
                            ? 'Aprobada - Remunerada'
                            : 'Aprobada - No remunerada'
                          : formatearEstado(novedad.estado)}
                      </span>
                    </td>

                    <td>
                      {novedad.observacion || '-'}
                    </td>

                    <td>
                      {novedad.estado === 'PENDIENTE' ? (
                        <div className="acciones-tabla">

                          <button
                            type="button"
                            onClick={() =>
                              manejarAprobar(novedad.id)
                            }
                          >
                            Aprobar
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              manejarRechazar(novedad.id)
                            }
                          >
                            Rechazar
                          </button>

                        </div>
                      ) : (
                        <span>-</span>
                      )}
                    </td>

                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      </div>
    </div>
  );
}

export default Novedades;
