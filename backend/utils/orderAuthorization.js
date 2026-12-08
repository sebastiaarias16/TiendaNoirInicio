const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

const URL_TOKEN_FORBIDDEN_MESSAGE =
  'Transmisión de credenciales en URL estrictamente prohibida. Utilice la cabecera X-Guest-Token.';

function hasUrlTokenParam(req) {
  return Boolean(req && req.query && Object.prototype.hasOwnProperty.call(req.query, 'token'));
}

async function extractAuthContext(req) {
  const authHeader =
    (typeof req.header === 'function' ? req.header('Authorization') : null) ||
    (req.headers && req.headers.authorization) ||
    '';

  if (!authHeader || typeof authHeader !== 'string' || !authHeader.trim()) {
    return {
      hasAuthHeader: false,
      authenticated: false,
      userId: null,
      isAdmin: false,
    };
  }

  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return {
      hasAuthHeader: true,
      authenticated: false,
      userId: null,
      isAdmin: false,
      error: 'Formato de cabecera Authorization inválido. Use Bearer <token>.',
    };
  }

  if (!process.env.JWT_SECRET) {
    return {
      hasAuthHeader: true,
      authenticated: false,
      userId: null,
      isAdmin: false,
      error: 'Configuración de autenticación no disponible en servidor.',
    };
  }

  try {
    const decoded = jwt.verify(parts[1], process.env.JWT_SECRET);
    const decodedUserId = decoded && (decoded.userId || decoded.id);
    if (!decodedUserId) {
      return {
        hasAuthHeader: true,
        authenticated: false,
        userId: null,
        isAdmin: false,
        error: 'Token de sesión inválido.',
      };
    }

    const dbUser = await User.findById(decodedUserId);
    if (!dbUser) {
      return {
        hasAuthHeader: true,
        authenticated: false,
        userId: null,
        isAdmin: false,
        error: 'Usuario asociado al token no encontrado.',
      };
    }

    return {
      hasAuthHeader: true,
      authenticated: true,
      userId: String(dbUser._id),
      isAdmin: dbUser.role === 'admin',
    };
  } catch (_) {
    return {
      hasAuthHeader: true,
      authenticated: false,
      userId: null,
      isAdmin: false,
      error: 'Token de sesión inválido o expirado.',
    };
  }
}

function verifyGuestTokenForOrder(req, order) {
  const headerToken = req.headers && req.headers['x-guest-token'];

  if (!headerToken || typeof headerToken !== 'string' || !headerToken.trim()) {
    return {
      ok: false,
      status: 401,
      error: 'Credencial de invitado requerida para consultar esta orden (cabecera X-Guest-Token).',
    };
  }

  const targetHash = order && order.guestTokenHash;
  if (!targetHash || typeof targetHash !== 'string' || !SHA256_HEX_REGEX.test(targetHash)) {
    return {
      ok: false,
      status: 403,
      error: 'Orden de invitado sin credencial registrada o inválida.',
    };
  }

  const incomingToken = headerToken.trim();
  const incomingHash = crypto.createHash('sha256').update(incomingToken).digest('hex');

  const incomingBuf = Buffer.from(incomingHash, 'hex');
  const targetBuf = Buffer.from(targetHash.trim().toLowerCase(), 'hex');

  if (incomingBuf.length !== targetBuf.length || !crypto.timingSafeEqual(incomingBuf, targetBuf)) {
    return {
      ok: false,
      status: 403,
      error: 'Credencial de invitado inválida.',
    };
  }

  return { ok: true, mode: 'guest' };
}

/**
 * Valida acceso a una orden individual (para /api/orders/:id, /api/payments/:orderId y /api/invoice/...).
 * - Rechaza cualquier parámetro ?token= en URL con HTTP 400.
 * - Permite acceso a administradores autenticados (JWT + role === 'admin' en BD).
 * - Para órdenes de invitado (isGuest: true): exige X-Guest-Token válido contra guestTokenHash.
 * - Para órdenes de usuario registrado (isGuest: false): exige JWT válido y coincidencia de userId.
 */
async function authorizeOrderAccess(req, order) {
  if (hasUrlTokenParam(req)) {
    return {
      ok: false,
      status: 400,
      error: URL_TOKEN_FORBIDDEN_MESSAGE,
    };
  }

  const auth = await extractAuthContext(req);
  if (auth.authenticated && auth.isAdmin) {
    return { ok: true, mode: 'admin', userId: auth.userId };
  }

  if (order.isGuest) {
    return verifyGuestTokenForOrder(req, order);
  }

  if (!auth.authenticated) {
    return {
      ok: false,
      status: 401,
      error: auth.hasAuthHeader
        ? auth.error
        : 'Autenticación requerida para consultar esta orden.',
    };
  }

  if (!order.userId || String(order.userId) !== String(auth.userId)) {
    return {
      ok: false,
      status: 403,
      error: 'No tienes autorización para consultar una orden perteneciente a otro usuario.',
    };
  }

  return { ok: true, mode: 'owner', userId: auth.userId };
}

/**
 * Valida acceso al listado de órdenes de un usuario (/api/orders/user/:userId).
 * - Exige JWT válido.
 * - Solo el propietario del userId o un administrador puede consultar el historial.
 */
async function authorizeUserOrdersAccess(req, targetUserId) {
  if (hasUrlTokenParam(req)) {
    return {
      ok: false,
      status: 400,
      error: URL_TOKEN_FORBIDDEN_MESSAGE,
    };
  }

  const auth = await extractAuthContext(req);
  if (!auth.authenticated) {
    return {
      ok: false,
      status: 401,
      error: auth.hasAuthHeader
        ? auth.error
        : 'Autenticación requerida para consultar el historial de órdenes.',
    };
  }

  if (!auth.isAdmin && String(auth.userId) !== String(targetUserId)) {
    return {
      ok: false,
      status: 403,
      error: 'No tienes autorización para consultar las órdenes de otro usuario.',
    };
  }

  return { ok: true, mode: auth.isAdmin ? 'admin' : 'owner', userId: auth.userId };
}

module.exports = {
  URL_TOKEN_FORBIDDEN_MESSAGE,
  hasUrlTokenParam,
  extractAuthContext,
  verifyGuestTokenForOrder,
  authorizeOrderAccess,
  authorizeUserOrdersAccess,
};
