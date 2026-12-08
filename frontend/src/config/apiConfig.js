/**
 * NOIR E-commerce — Centralized API & Backend Configuration
 *
 * Core Architecture:
 * - Reads REACT_APP_BACKEND_URL from environment.
 * - Normalizes URLs (trims whitespace, eliminates duplicate slashes, removes trailing slashes).
 * - Prevents duplicate '/api' segment in endpoints.
 * - Disallows silent fallback to localhost in production.
 * - In production, throws an explicit configuration error if REACT_APP_BACKEND_URL is missing or invalid.
 * - In development, allows localhost ONLY via explicit configuration:
 *     - REACT_APP_BACKEND_URL explicitly set (e.g. REACT_APP_BACKEND_URL=http://localhost:3000), OR
 *     - REACT_APP_ENABLE_LOCAL_FALLBACK='true'
 * - In test environment, provides safe deterministic defaults or allows overrides.
 * - Distinguishes between frontend public assets (/Img/, /assets/) and backend static assets (/uploads/).
 * - Provides validateApiConfig() for early healthcheck before rendering.
 * - Fully compatible with React Scripts 5.0.1 (Webpack 5) and React 19.
 * - Never contains secrets or credentials.
 */

let configOverride = null;

/**
 * Normalizes any backend base URL by trimming whitespace, removing trailing slashes,
 * and stripping a trailing '/api' segment so that base URLs and API endpoints are cleanly separated.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeBackendUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let url = rawUrl.trim();
  // Strip trailing slashes
  url = url.replace(/\/+$/, '');
  // If a URL was inadvertently configured ending in /api, strip it for the base root
  if (url.endsWith('/api')) {
    url = url.slice(0, -4).replace(/\/+$/, '');
  }
  return url;
}

/**
 * Checks whether a given URL points to a local host address (localhost, 127.0.0.1, 0.0.0.0).
 *
 * @param {string} url
 * @returns {boolean}
 */
export function isLocalhost(url) {
  if (!url || typeof url !== 'string') return false;
  return /^(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/.*)?$/i.test(url.trim());
}

/**
 * Validates the current API configuration state across production, development, and test.
 * Used for early healthcheck prior to mounting the React application.
 *
 * @returns {{ valid: boolean, error: string|null, details: string|null, url: string|null }}
 */
export function validateApiConfig() {
  if (configOverride !== null) {
    return {
      valid: true,
      error: null,
      details: null,
      url: normalizeBackendUrl(configOverride),
    };
  }

  const envNodeEnv = process.env.NODE_ENV || 'development';
  const rawBackendUrl = process.env.REACT_APP_BACKEND_URL;
  const allowLocalFallback = process.env.REACT_APP_ENABLE_LOCAL_FALLBACK === 'true';

  // 1. Production rules (strictly secure)
  if (envNodeEnv === 'production') {
    if (!rawBackendUrl || !rawBackendUrl.trim()) {
      return {
        valid: false,
        error: 'Configuración de conexión ausente en producción',
        details:
          'La variable REACT_APP_BACKEND_URL no está configurada en el entorno de producción. ' +
          'El fallback silencioso a localhost está estrictamente bloqueado por seguridad.',
        url: null,
      };
    }

    const normalized = normalizeBackendUrl(rawBackendUrl);

    if (isLocalhost(normalized)) {
      return {
        valid: false,
        error: 'Configuración insegura detectada',
        details:
          'Se detectó una dirección localhost (127.0.0.1 / localhost) en el entorno de producción. ' +
          'No se permite configurar URLs de localhost en producción por motivos de seguridad.',
        url: null,
      };
    }

    return { valid: true, error: null, details: null, url: normalized };
  }

  // 2. Test environment rules (safe fallback for automated suites unless explicitly overridden)
  if (envNodeEnv === 'test') {
    if (rawBackendUrl && rawBackendUrl.trim()) {
      return { valid: true, error: null, details: null, url: normalizeBackendUrl(rawBackendUrl) };
    }
    return { valid: true, error: null, details: null, url: 'http://localhost:3000' };
  }

  // 3. Development environment rules
  if (rawBackendUrl && rawBackendUrl.trim()) {
    return { valid: true, error: null, details: null, url: normalizeBackendUrl(rawBackendUrl) };
  }

  if (allowLocalFallback) {
    return { valid: true, error: null, details: null, url: 'http://localhost:3000' };
  }

  return {
    valid: false,
    error: 'Configuración requerida en desarrollo',
    details:
      'REACT_APP_BACKEND_URL no está configurada en desarrollo. ' +
      'Para desarrollo local, defina REACT_APP_BACKEND_URL en su archivo .env o active explícitamente REACT_APP_ENABLE_LOCAL_FALLBACK=true.',
    url: null,
  };
}

/**
 * Resolves the active backend root URL based on current environment and configuration rules.
 *
 * @returns {string} Normalized base backend URL without trailing slash.
 * @throws {Error} If configuration is missing or insecure.
 */
export function getBackendUrl() {
  const check = validateApiConfig();
  if (!check.valid) {
    throw new Error(`[NOIR Config Error] ${check.error}: ${check.details}`);
  }
  return check.url;
}

/**
 * Returns the base API URL (e.g. 'https://noir-backend.onrender.com/api').
 *
 * @returns {string}
 */
export function getApiBaseUrl() {
  const backend = getBackendUrl();
  return `${backend}/api`;
}

/**
 * Builds an API endpoint URL safely.
 * - Prevents double '/api/api' segments even if path already includes '/api'.
 * - Normalizes leading slashes.
 * - If path is already a full URL, returns it directly.
 *
 * @param {string} endpointPath
 * @returns {string}
 */
export function buildApiUrl(endpointPath = '') {
  if (typeof endpointPath === 'string' && (endpointPath.startsWith('http://') || endpointPath.startsWith('https://'))) {
    return endpointPath;
  }

  const apiBase = getApiBaseUrl();
  let cleanPath = (endpointPath || '').toString().trim();

  // Strip leading slashes
  cleanPath = cleanPath.replace(/^\/+/, '');

  // Normalize /api prefix if caller included it
  if (cleanPath === 'api') {
    cleanPath = '';
  } else if (cleanPath.startsWith('api/')) {
    cleanPath = cleanPath.slice(4).replace(/^\/+/, '');
  }

  return cleanPath ? `${apiBase}/${cleanPath}` : apiBase;
}

/**
 * Builds a public asset URL (e.g. for uploads, marketing images, or public folder).
 *
 * Routing Rules:
 * - Empty/invalid: returns empty string ''.
 * - External URLs (http/https): preserved intact as-is.
 * - Frontend public folder routes (/Img/..., /assets/...): preserved as local frontend routes.
 * - Backend static routes (/uploads/..., uploads/..., productos/...): resolved against backend root.
 *
 * @param {string} assetPath
 * @returns {string}
 */
export function buildAssetUrl(assetPath = '') {
  if (!assetPath || typeof assetPath !== 'string') return '';

  const trimmed = assetPath.trim();

  // 1. External absolute URLs
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  // 2. Frontend public assets (served locally by frontend public/ folder)
  if (/^(\/)?(Img|assets)\//i.test(trimmed)) {
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  }

  // 3. Backend static assets (uploads, products, marketing)
  const backend = getBackendUrl();
  let cleanPath = trimmed.replace(/^\/+/, '');

  if (cleanPath.startsWith('productos/')) {
    cleanPath = `uploads/${cleanPath}`;
  }

  return `${backend}/${cleanPath}`;
}

/**
 * Helper to override backend URL during automated tests.
 *
 * @param {string|null} override
 */
export function setApiConfigOverride(override) {
  configOverride = override;
}

/**
 * Resets any active test override.
 */
export function resetApiConfigOverride() {
  configOverride = null;
}

// Backwards-compatible constants evaluated on read
export const BACKEND_URL = {
  toString: () => getBackendUrl(),
};

export const API_URL = {
  toString: () => getBackendUrl(),
};

const apiConfig = {
  getBackendUrl,
  getApiBaseUrl,
  buildApiUrl,
  buildAssetUrl,
  normalizeBackendUrl,
  isLocalhost,
  validateApiConfig,
  setApiConfigOverride,
  resetApiConfigOverride,
  BACKEND_URL,
  API_URL,
};

export default apiConfig;
