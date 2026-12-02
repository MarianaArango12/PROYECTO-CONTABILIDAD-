
import { Router } from 'express';

import {
  crearEmpleado,
  listarEmpleados,
  obtenerEmpleado,
  actualizarEmpleado,
  cambiarEstadoEmpleado
} from '../controllers/empleado.controller.js';

import {
  listarAsignacionesObraEmpleado,
  crearAsignacionObraEmpleado,
  cerrarAsignacionObraEmpleado
} from '../controllers/asignacionObra.controller.js';

import {
  listarConfiguracionesRotacion,
  guardarConfiguracionRotacion,
} from '../controllers/configuracionRotacion.controller.js';

import { verificarToken } from '../middlewares/auth.middleware.js';
import { verificarRol } from '../middlewares/role.middleware.js';

const router = Router();

// CONSULTAR CONFIGURACIÓN E HISTORIAL DE ROTACIÓN
router.get(
  '/:empleadoId/configuraciones-rotacion',
  verificarToken,
  verificarRol('Administrador', 'Gestión Humana', 'Programador'),
  listarConfiguracionesRotacion
);

// GUARDAR NUEVA CONFIGURACIÓN DE ROTACIÓN
router.post(
  '/:empleadoId/configuraciones-rotacion',
  verificarToken,
  verificarRol('Administrador', 'Gestión Humana'),
  guardarConfiguracionRotacion
);

// CREAR EMPLEADO
router.post(
  '/',
  verificarToken,
  verificarRol('Administrador', 'Gestión Humana'),
  crearEmpleado
);

// LISTAR EMPLEADOS
router.get(
  '/',
  verificarToken,
  verificarRol(
    'Administrador',
    'Gestión Humana',
    'Nómina',
    'Programador'
  ),
  listarEmpleados
);

// CONSULTAR HISTORIAL DE ASIGNACIONES DE OBRA
router.get(
  '/:id/asignaciones-obra',
  verificarToken,
  verificarRol(
    'Administrador',
    'Gestión Humana',
    'Nómina',
    'Programador'
  ),
  listarAsignacionesObraEmpleado
);

// CREAR ASIGNACIÓN DE OBRA O CAMBIAR DE OBRA
router.post(
  '/:id/asignaciones-obra',
  verificarToken,
  verificarRol('Administrador', 'Gestión Humana'),
  crearAsignacionObraEmpleado
);

// CERRAR ASIGNACIÓN DE OBRA
router.patch(
  '/:id/asignaciones-obra/:asignacionId/cerrar',
  verificarToken,
  verificarRol('Administrador', 'Gestión Humana'),
  cerrarAsignacionObraEmpleado
);

// OBTENER EMPLEADO
router.get(
  '/:id',
  verificarToken,
  verificarRol(
    'Administrador',
    'Gestión Humana',
    'Nómina',
    'Programador'
  ),
  obtenerEmpleado
);

// ACTUALIZAR EMPLEADO
router.put(
  '/:id',
  verificarToken,
  verificarRol('Administrador', 'Gestión Humana'),
  actualizarEmpleado
);

// RETIRAR EMPLEADO
router.patch(
  '/:id/estado',
  verificarToken,
  verificarRol('Administrador', 'Gestión Humana'),
  cambiarEstadoEmpleado
);

export default router;
