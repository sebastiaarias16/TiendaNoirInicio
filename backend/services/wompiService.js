const crypto = require('crypto');
const axios = require('axios');

/**
 * NOIR — Official Wompi Payment Gateway Integration Service
 * Compliant with Wompi API v1 specifications:
 * - Integrity signature generation (SHA256)
 * - Webhook event checksum verification
 * - Server-side direct transaction lookup
 * - Sandbox and Production environment separation
 */

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

function getWompiConfig() {
  const explicitEnv = (process.env.WOMPI_ENVIRONMENT || '').trim().toLowerCase();
  const isProd = explicitEnv
    ? explicitEnv === 'production'
    : process.env.NODE_ENV === 'production';
  return {
    isProd,
    publicKey: (process.env.WOMPI_PUBLIC_KEY || '').trim(),
    privateKey: (process.env.WOMPI_PRIVATE_KEY || '').trim(),
    integritySecret: (process.env.WOMPI_INTEGRITY_SECRET || '').trim(),
    eventsSecret: (process.env.WOMPI_EVENTS_SECRET || '').trim(),
    apiBaseUrl:
      process.env.WOMPI_API_BASE_URL ||
      (isProd ? 'https://production.wompi.co/v1' : 'https://sandbox.wompi.co/v1'),
    checkoutBaseUrl:
      process.env.WOMPI_CHECKOUT_BASE_URL || 'https://checkout.wompi.co',
  };
}

/**
 * Validates that minimum Wompi checkout credentials are present before mutating an order.
 */
function validateWompiCheckoutCredentials(config = getWompiConfig()) {
  if (!config.publicKey || !config.integritySecret) {
    return {
      valid: false,
      error: 'Configuración de integridad de pasarela Wompi no disponible en el servidor.',
    };
  }
  return { valid: true };
}

/**
 * Generates the official Wompi integrity signature for Web / Widget Checkout:
 * SHA256(reference + amountInCents + currency + integritySecret)
 */
function generateIntegritySignature(reference, amountInCents, currency = 'COP') {
  const config = getWompiConfig();
  if (!config.integritySecret) {
    console.warn('⚠️ WOMPI_INTEGRITY_SECRET no está configurado en .env. La firma no podrá ser validada.');
    return '';
  }

  const rawString = `${reference}${amountInCents}${currency}${config.integritySecret}`;
  return crypto.createHash('sha256').update(rawString, 'utf8').digest('hex');
}

/**
 * Safely resolves nested properties using dot notation (e.g. 'transaction.id' in data)
 */
function getNestedValue(obj, path) {
  return path.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), obj);
}

/**
 * Verifies the authenticity of incoming Wompi webhooks using the checksum property:
 * Concatenates all values indicated in signature.properties + timestamp + eventsSecret
 * and compares SHA256 hex hash against signature.checksum.
 */
function verifyWebhookChecksum(eventBody) {
  const config = getWompiConfig();

  if (!eventBody || !eventBody.signature || !eventBody.data) {
    return { valid: false, error: 'Estructura del evento inválida' };
  }

  // If no secret configured: strictly reject in production, allow bypass only in sandbox/dev
  if (!config.eventsSecret) {
    if (config.isProd) {
      console.error('🚨 Configuración crítica: WOMPI_EVENTS_SECRET no configurado en producción. Webhook rechazado.');
      return { valid: false, error: 'WOMPI_EVENTS_SECRET requerido en producción' };
    }
    console.warn('⚠️ WOMPI_EVENTS_SECRET no configurado. Verificación estricta omitida en sandbox.');
    return { valid: true, unverifiedSecret: true };
  }

  const { properties, checksum } = eventBody.signature;
  const timestamp = eventBody.timestamp;

  if (!Array.isArray(properties) || !checksum || !timestamp) {
    return { valid: false, error: 'Propiedades de firma ausentes en el webhook' };
  }

  let concatenated = '';
  for (const propPath of properties) {
    const val = getNestedValue(eventBody.data, propPath);
    if (val === undefined || val === null) {
      return { valid: false, error: `Propiedad no encontrada en datos: ${propPath}` };
    }
    concatenated += String(val);
  }

  concatenated += String(timestamp);
  concatenated += config.eventsSecret;

  const rawChecksum = typeof checksum === 'string' ? checksum.trim() : '';
  if (!SHA256_HEX_REGEX.test(rawChecksum)) {
    return { valid: false, error: 'Formato de checksum inválido en el webhook' };
  }

  const calculatedChecksum = crypto
    .createHash('sha256')
    .update(concatenated, 'utf8')
    .digest('hex');

  const calculatedBuf = Buffer.from(calculatedChecksum, 'hex');
  const expectedBuf = Buffer.from(rawChecksum.toLowerCase(), 'hex');

  const isValid =
    calculatedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(calculatedBuf, expectedBuf);

  return {
    valid: isValid,
    ...(isValid ? {} : { error: 'Checksum de autenticidad del webhook no coincide' }),
  };
}

/**
 * Directly queries the authoritative transaction status from Wompi's backend
 * using the private key.
 */
async function fetchTransactionFromWompi(transactionId) {
  const config = getWompiConfig();
  if (!config.privateKey) {
    console.warn('⚠️ WOMPI_PRIVATE_KEY no configurado para consulta directa a Wompi.');
    return null;
  }

  try {
    const url = `${config.apiBaseUrl}/transactions/${transactionId}`;
    const response = await axios.get(url, {
      headers: {
        Authorization: `Bearer ${config.privateKey}`,
        'Content-Type': 'application/json',
      },
      timeout: 10000,
    });

    if (response.data && response.data.data) {
      return response.data.data;
    }
    return null;
  } catch (error) {
    console.error('❌ Error consultando transacción en Wompi API:', error.response?.data || error.message);
    return null;
  }
}

/**
 * Builds the official Wompi Web Checkout hosted URL as a direct fallback
 */
function buildWebCheckoutUrl({
  publicKey,
  reference,
  amountInCents,
  currency = 'COP',
  integritySignature,
  redirectUrl,
}) {
  const config = getWompiConfig();
  const pub = publicKey || config.publicKey;
  const params = new URLSearchParams({
    'public-key': pub,
    currency,
    'amount-in-cents': String(amountInCents),
    reference,
  });

  if (integritySignature) {
    params.append('signature:integrity', integritySignature);
  }
  if (redirectUrl) {
    params.append('redirect-url', redirectUrl);
  }

  return `${config.checkoutBaseUrl}/p/?${params.toString()}`;
}

module.exports = {
  getWompiConfig,
  validateWompiCheckoutCredentials,
  generateIntegritySignature,
  verifyWebhookChecksum,
  fetchTransactionFromWompi,
  buildWebCheckoutUrl,
};
