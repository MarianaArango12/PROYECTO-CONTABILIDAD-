
const API_URL = 'http://localhost:3000/api';

function obtenerHeaders() {
  const token = localStorage.getItem('token');

  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function procesarRespuesta(respuesta, mensajeError) {
  const datos = await respuesta.json();

  if (!respuesta.ok) {
    throw new Error(
      datos?.error ||
      datos?.message ||
      mensajeError
    );
  }

  return datos;
}

export async function obtenerConfiguracionesRotacion(empleadoId) {
  const respuesta = await fetch(
    `${API_URL}/empleados/${empleadoId}/configuraciones-rotacion`,
    {
      method: 'GET',
      headers: obtenerHeaders(),
    }
  );

  return await procesarRespuesta(
    respuesta,
    'No se pudieron consultar las configuraciones de rotación'
  );
}

export async function guardarConfiguracionRotacion(
  empleadoId,
  datosConfiguracion
) {
  const respuesta = await fetch(
    `${API_URL}/empleados/${empleadoId}/configuraciones-rotacion`,
    {
      method: 'POST',
      headers: obtenerHeaders(),
      body: JSON.stringify(datosConfiguracion),
    }
  );

  return await procesarRespuesta(
    respuesta,
    'No se pudo guardar la configuración de rotación'
  );
}
