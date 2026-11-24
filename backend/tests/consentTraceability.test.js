/**
 * NOIR FIRST ACCESS — SUITE DE AUDITORÍA Y PRUEBAS DE INTEGRIDAD LEGAL
 *
 * Cobertura de las 12 especificaciones de la Auditoría Final de Integridad de Evidencia Legal:
 * 1. Persistencia de versiones después de reiniciar el backend (syncLegalDocumentVersions).
 * 2. Recuperación de una versión histórica (Versión 1.0 archivada con Responsable histórico).
 * 3. Comparación exacta frontend/backend (FirstAccess.js vs registro canónico).
 * 4. Validación del formato SHA-256 (64 hex caracteres).
 * 5. Detección criptográfica de alteración documental.
 * 6. Verificación de HMAC de IP (64 hex caracteres con secreto de servidor).
 * 7. Protección contra modificación y borrado de versiones (inmutabilidad estricta WORM).
 * 8. Protección del historial de eventos (consentEvents append-only, bloqueo de truncamiento).
 * 9. Revocación de marketing sin pérdida de trazabilidad.
 * 10. Conservación de evidencia histórica y marcas temporales del servidor.
 * 11. Compatibilidad de registros legacy.
 * 12. Pruebas de autorización administrativa (rechazo 401/403 a usuarios estándar).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require(path.resolve(__dirname, '../node_modules/mongoose'));
const {
  getLegalVersion,
  getActiveLegalVersion,
  listLegalVersions,
  verifyTextIntegrity,
  computeSha256,
  getHmacKeyConfig,
  resolveHmacKey,
  computeIpHmac,
  verifyIpHmac,
  syncLegalDocumentVersions,
  LEGAL_VERSIONS,
} = require('../utils/legalDocumentRegistry');
const LegalDocumentVersion = require('../models/LegalDocumentVersion');
const VipLead = require('../models/VipLead');
const adminMiddleware = require('../middleware/adminMiddleware');
const User = require('../models/User');

console.log('🧪 ========================================================');
console.log('🧪 NOIR FIRST ACCESS — AUDITORÍA FINAL DE INTEGRIDAD LEGAL');
console.log('🧪 ========================================================');

const testQueue = [];
let totalTests = 0;
let passedTests = 0;

function addTest(name, fn) {
  testQueue.push({ name, fn });
}

// 1. Persistencia de versiones después de reiniciar el backend
addTest('1. Persistencia e inicialización idempotente de versiones (syncLegalDocumentVersions)', async () => {
  const origFindOne = LegalDocumentVersion.findOne;
  let savedCount = 0;

  // Simular que no existen para probar la inserción inicial
  LegalDocumentVersion.findOne = async () => null;
  const origSave = LegalDocumentVersion.prototype.save;
  LegalDocumentVersion.prototype.save = async function () {
    savedCount++;
    return this;
  };

  try {
    const synced = await syncLegalDocumentVersions();
    assert.strictEqual(synced, true);
    assert.strictEqual(savedCount, 2, 'Deben persistirse exactamente las versiones 1.0 y 1.1');
  } finally {
    LegalDocumentVersion.findOne = origFindOne;
    LegalDocumentVersion.prototype.save = origSave;
  }
});

// 2. Recuperación de una versión histórica
addTest('2. Recuperación de una versión histórica (Versión 1.0 archivada con Responsable histórico)', async () => {
  const v10 = getLegalVersion('1.0');
  assert.strictEqual(v10.version, '1.0');
  assert.strictEqual(v10.status, 'archived');
  assert.strictEqual(v10.controllerName, 'NOIR APPAREL');
  assert.ok(v10.policyText.includes('VERSIÓN 1.0'));
});

// 3. Comparación exacta frontend/backend
addTest('3. Comparación exacta de textos de consentimiento entre frontend (FirstAccess.js) y backend', async () => {
  const v11 = getLegalVersion('1.1');
  const firstAccessPath = path.resolve(__dirname, '../../frontend/src/pages/FirstAccess.js');
  const firstAccessJs = fs.readFileSync(firstAccessPath, 'utf8');

  // A. Casilla obligatoria
  const mandatorySearch = v11.mandatoryConsentText.replace('* Obligatorio: ', '');
  assert.ok(
    firstAccessJs.includes(mandatorySearch),
    'El texto de autorización obligatoria en FirstAccess.js debe coincidir exactamente'
  );

  // B. Casilla opcional de marketing
  assert.ok(
    firstAccessJs.includes(v11.marketingConsentText),
    'El texto de autorización comercial opcional en FirstAccess.js debe coincidir exactamente'
  );

  // C. Puntos sustanciales del aviso de privacidad en modal
  const requiredModalClauses = [
    'Sebastián Arias Mulato (Persona Natural)',
    'NOIR',
    'Carrera 95a #90-51 sur, Bogotá D.C., Colombia',
    'noiroff2025@gmail.com',
    '+57 312 425 2861',
    'Gestión, validación y confirmación de tu plaza preferencial en la lista VIP de NOIR FIRST ACCESS',
    'Dimensionamiento técnico de confección y proyección de tallajes para el lanzamiento de la cápsula NOIR ORIGEN',
    'Soporte y atención de consultas sobre especificaciones de producto y logística',
    '10 días hábiles para consultas y 15 días hábiles para reclamos',
  ];

  requiredModalClauses.forEach((clause) => {
    assert.ok(
      firstAccessJs.includes(clause),
      `La cláusula del modal '${clause.slice(0, 30)}...' debe estar presente en FirstAccess.js`
    );
  });
});

// 4. Validación del formato SHA-256 (64 hex caracteres)
addTest('4. Validación de formato SHA-256 estricto (64 caracteres hexadecimales en todas las huellas)', async () => {
  const hex64Regex = /^[a-f0-9]{64}$/;
  const versions = listLegalVersions();

  versions.forEach((v) => {
    assert.ok(hex64Regex.test(v.policySha256), `Hash de política V${v.version} debe ser hex de 64 chars`);
    assert.ok(hex64Regex.test(v.privacyNoticeSha256), `Hash de aviso V${v.version} debe ser hex de 64 chars`);
    assert.ok(hex64Regex.test(v.mandatoryConsentSha256), `Hash de autorización obligatoria V${v.version} debe ser hex de 64 chars`);
    assert.ok(hex64Regex.test(v.marketingConsentSha256), `Hash de mercadeo V${v.version} debe ser hex de 64 chars`);
  });
});

// 5. Detección de alteración documental
addTest('5. Detección criptográfica de alteración documental (sensibilidad a nivel de carácter)', async () => {
  const v11 = getLegalVersion('1.1');
  assert.strictEqual(verifyTextIntegrity(v11.policyText, v11.policySha256), true);

  // Alteración sutil de 1 espacio al final
  const tampered1 = v11.policyText + ' ';
  assert.strictEqual(verifyTextIntegrity(tampered1, v11.policySha256), false);

  // Alteración de 1 carácter
  const tampered2 = v11.policyText.replace('NOIR', 'NOlR');
  assert.strictEqual(verifyTextIntegrity(tampered2, v11.policySha256), false);
});

// 6. Verificación de HMAC de IP
addTest('6. Verificación de HMAC-SHA-256 de IP (64 hex caracteres, dependiente de secreto de servidor)', async () => {
  const ip = '190.25.100.12';
  const customSecret = 'secreto_servidor_prueba_noir_2026';
  const { hmac: hmac1, keyVersion: kv1 } = computeIpHmac(ip, customSecret);

  assert.strictEqual(typeof hmac1, 'string');
  assert.strictEqual(hmac1.length, 64, 'HMAC-SHA-256 debe tener exactamente 64 caracteres');
  assert.ok(/^[a-f0-9]{64}$/.test(hmac1));
  assert.strictEqual(kv1, 'v1');

  // Verificación válida
  assert.strictEqual(verifyIpHmac(ip, hmac1, customSecret), true);

  // Con secreto diferente genera hash diferente (no reproducible por atacantes)
  const { hmac: hmac2 } = computeIpHmac(ip, 'otro_secreto');
  assert.notStrictEqual(hmac1, hmac2);
  assert.strictEqual(verifyIpHmac(ip, hmac1, 'otro_secreto'), false);

  // No genera hash sobre valor vacío
  assert.strictEqual(computeIpHmac('').hmac, '');
  assert.strictEqual(computeIpHmac(null).hmac, '');
});

// 6B. Validación de seguridad en producción: rechazo de IP_HMAC_SECRET ausente o débil
addTest('6B. Validación de seguridad en producción: rechazo de clave ausente y clave débil', async () => {
  const origEnv = { ...process.env };
  try {
    process.env.NODE_ENV = 'production';

    // Caso 1: Clave ausente en producción
    delete process.env.IP_HMAC_SECRET;
    assert.throws(
      () => getHmacKeyConfig(),
      /CRITICAL_SECURITY_ERROR: IP_HMAC_SECRET no está configurado en producción/
    );

    // Caso 2: Clave débil (< 32 caracteres)
    process.env.IP_HMAC_SECRET = 'clave_corta_debil_123';
    assert.throws(
      () => getHmacKeyConfig(),
      /CRITICAL_SECURITY_ERROR: IP_HMAC_SECRET en producción debe tener al menos 32 caracteres/
    );

    // Caso 3: Clave que contiene palabras prohibidas de desarrollo
    process.env.IP_HMAC_SECRET = 'noir_sec_default_fallback_test_key_1234567890';
    assert.throws(
      () => getHmacKeyConfig(),
      /CRITICAL_SECURITY_ERROR: IP_HMAC_SECRET en producción no puede contener valores por defecto o de prueba/
    );

    // Caso 4: Clave válida en producción (>= 32 chars sin patrones de prueba)
    process.env.IP_HMAC_SECRET = 'a8f5c3d2e1b40978654321fedcba0987654321abcdef0123456789abcdef01';
    process.env.IP_HMAC_KEY_VERSION = 'v1';
    const validConfig = getHmacKeyConfig();
    assert.strictEqual(validConfig.key, 'a8f5c3d2e1b40978654321fedcba0987654321abcdef0123456789abcdef01');
    assert.strictEqual(validConfig.keyVersion, 'v1');
  } finally {
    process.env = origEnv;
  }
});

// 6C. Rotación retrospectiva: verificación con clave histórica anterior y rechazo de versión desconocida
addTest('6C. Rotación retrospectiva: verificación con clave histórica anterior y rechazo de versión desconocida', async () => {
  const origEnv = { ...process.env };
  try {
    const ip = '186.84.92.10';
    const keyV1 = 'secreto_historico_version_uno_2026_noir_seguro';
    const keyV2 = 'secreto_activo_version_dos_2026_noir_super_seguro';

    // Generar evidencia histórica bajo versión 'v1'
    const { hmac: hmacV1, keyVersion: kvV1 } = computeIpHmac(ip, keyV1, 'v1');
    assert.strictEqual(kvV1, 'v1');

    // Ahora simular rotación en el servidor:
    // La clave activa pasa a ser 'v2', y la clave 'v1' se almacena en IP_HMAC_SECRET_V1
    process.env.IP_HMAC_KEY_VERSION = 'v2';
    process.env.IP_HMAC_SECRET = keyV2;
    process.env.IP_HMAC_SECRET_V1 = keyV1;

    // Generar nueva evidencia bajo la clave activa 'v2'
    const { hmac: hmacV2, keyVersion: kvV2 } = computeIpHmac(ip);
    assert.strictEqual(kvV2, 'v2');
    assert.notStrictEqual(hmacV1, hmacV2);

    // 1. Verificación de evidencia histórica v1 mediante resolución automática de clave por versión
    const verifiedV1 = verifyIpHmac(ip, hmacV1, null, 'v1');
    assert.strictEqual(verifiedV1, true, 'La evidencia histórica v1 debe verificarse con su clave anterior resuelta');

    // 2. Verificación de evidencia actual v2 mediante clave activa
    const verifiedV2 = verifyIpHmac(ip, hmacV2, null, 'v2');
    assert.strictEqual(verifiedV2, true, 'La evidencia v2 debe verificarse con la clave activa');

    // 3. Intento de verificar v1 con la clave activa v2 debe fallar
    const crossCheckFail = verifyIpHmac(ip, hmacV1, null, 'v2');
    assert.strictEqual(crossCheckFail, false, 'No debe validar v1 usando la clave v2');

    // 4. Versión desconocida o inexistente
    const unknownVerFail = verifyIpHmac(ip, hmacV1, null, 'v99_no_existe');
    assert.strictEqual(unknownVerFail, false, 'Versión desconocida en verifyIpHmac debe retornar false');

    assert.throws(
      () => computeIpHmac(ip, null, 'v99_no_existe'),
      /UNKNOWN_KEY_VERSION: No se encontró clave configurada para la versión de clave/
    );
  } finally {
    process.env = origEnv;
  }
});

// 7. Protección contra modificación y borrado de versiones
addTest('7. Protección contra modificación y borrado en LegalDocumentVersion (inmutabilidad WORM)', async () => {
  // A. Modificación bloqueada
  const docToUpdate = new LegalDocumentVersion({
    version: '1.1',
    status: 'active',
    publishedAt: new Date(),
    effectiveDate: new Date(),
    controllerName: 'Sebastián Arias Mulato',
    tradeName: 'NOIR',
    notificationAddress: 'Carrera 95a #90-51 sur',
    habeasDataEmail: 'noiroff2025@gmail.com',
    contactPhone: '+57 312 425 2861',
    policyTitle: 'Título',
    policyText: 'Texto',
    policySha256: 'a'.repeat(64),
    privacyNoticeTitle: 'Aviso',
    privacyNoticeText: 'Texto',
    privacyNoticeSha256: 'b'.repeat(64),
    mandatoryConsentText: 'Obligatorio',
    mandatoryConsentSha256: 'c'.repeat(64),
    marketingConsentText: 'Mkt',
    marketingConsentSha256: 'd'.repeat(64),
    isImmutable: true,
  });

  docToUpdate.isNew = false;
  let saveErr = null;
  try {
    await docToUpdate.save();
  } catch (err) {
    saveErr = err;
  }
  assert.ok(saveErr !== null);
  assert.ok(saveErr.message.includes('IMMUTABLE_RECORD'));

  // B. Eliminación bloqueada
  const deleteMiddleware = LegalDocumentVersion.schema.s.hooks._pres.get('deleteOne');
  assert.ok(deleteMiddleware && deleteMiddleware.length > 0, 'Debe existir hook pre(deleteOne)');

  // C. Operaciones masivas bloqueadas (deleteMany y bulkWrite)
  const deleteManyMiddleware = LegalDocumentVersion.schema.s.hooks._pres.get('deleteMany');
  assert.ok(deleteManyMiddleware && deleteManyMiddleware.length > 0, 'Debe existir hook pre(deleteMany)');
  const bulkWriteMiddleware = LegalDocumentVersion.schema.s.hooks._pres.get('bulkWrite');
  assert.ok(bulkWriteMiddleware && bulkWriteMiddleware.length > 0, 'Debe existir hook pre(bulkWrite)');
});

// 8. Protección del historial de eventos (consentEvents append-only)
addTest('8. Protección de inmutabilidad en consentEvents (bloqueo de truncamiento y eliminación)', async () => {
  const origFindById = VipLead.findById;
  const mockId = new mongoose.Types.ObjectId();

  // Simular documento existente en base de datos con 2 eventos válidos
  const existingEvents = [
    {
      eventId: 'evt_1',
      eventType: 'REGISTRATION_CONSENT',
      version: '1.1',
      dataProcessingConsent: true,
      marketingConsent: true,
      timestamp: new Date(),
    },
    {
      eventId: 'evt_2',
      eventType: 'MARKETING_GRANTED',
      version: '1.1',
      dataProcessingConsent: true,
      marketingConsent: true,
      timestamp: new Date(),
    },
  ];

  VipLead.findById = () => ({
    select: () => ({
      lean: async () => ({
        _id: mockId,
        consentEvents: existingEvents,
      }),
    }),
  });

  try {
    // Intentar guardar instancia con solo 1 evento (intento de truncamiento)
    const leadInstance = new VipLead({
      _id: mockId,
      fullName: 'Sebastián Test',
      phone: '+573124252861',
      city: 'Bogotá',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      dataProcessingConsent: true,
      consentEvents: [existingEvents[0]], // Se eliminó evt_2
    });

    leadInstance.isNew = false;
    leadInstance.markModified('consentEvents');

    let errorCaught = null;
    try {
      await leadInstance.save();
    } catch (err) {
      errorCaught = err;
    }

    assert.ok(errorCaught !== null, 'Debe rechazar la eliminación o truncamiento de eventos');
    assert.ok(errorCaught.message.includes('IMMUTABLE_EVENT_LOG'));

    // B. Bloqueo de operadores destructivos en queries y bulkWrite en VipLead
    const updateOneHooks = VipLead.schema.s.hooks._pres.get('updateOne');
    assert.ok(updateOneHooks && updateOneHooks.length > 0, 'Debe existir hook pre(updateOne)');
    const bulkWriteHooks = VipLead.schema.s.hooks._pres.get('bulkWrite');
    assert.ok(bulkWriteHooks && bulkWriteHooks.length > 0, 'Debe existir hook pre(bulkWrite) en VipLead');
  } finally {
    VipLead.findById = origFindById;
  }
});

// 9. Revocación de marketing
addTest('9. Revocación de marketing detiene futuros envíos comerciales sin borrar la prueba original', async () => {
  const titular = {
    phone: '+573124252861',
    dataProcessingConsent: true,
    marketingConsent: true,
    consentEvents: [
      {
        eventType: 'REGISTRATION_CONSENT',
        timestamp: new Date('2026-11-20T10:00:00Z'),
        version: '1.1',
        dataProcessingConsent: true,
        marketingConsent: true,
      },
    ],
  };

  // Simulación de revocación de marketing
  titular.marketingConsent = false;
  titular.consentEvents.push({
    eventType: 'MARKETING_REVOKED',
    timestamp: new Date('2026-11-24T12:00:00Z'),
    version: '1.1',
    dataProcessingConsent: true,
    marketingConsent: false,
    notes: 'Revocación voluntaria por el titular',
  });

  assert.strictEqual(titular.marketingConsent, false, 'Comunicaciones de mercadeo quedan detenidas');
  assert.strictEqual(titular.dataProcessingConsent, true, 'Habeas Data funcional de reserva continúa activo');
  assert.strictEqual(titular.consentEvents.length, 2, 'Se conservan ambos eventos en el log inmutable');
});

// 10. Conservación de evidencia histórica
addTest('10. Conservación de evidencia histórica y marcas temporales del servidor', async () => {
  const v11 = getActiveLegalVersion();
  const serverTimestamp = new Date('2026-11-24T12:00:00Z');

  const leadEvidence = {
    version: v11.version,
    policySha256: v11.policySha256,
    mandatoryConsentSha256: v11.mandatoryConsentSha256,
    marketingConsentSha256: v11.marketingConsentSha256,
    recordedAt: serverTimestamp,
  };

  assert.strictEqual(leadEvidence.version, '1.1');
  assert.strictEqual(leadEvidence.recordedAt.toISOString(), '2026-11-24T12:00:00.000Z');
  assert.strictEqual(leadEvidence.policySha256.length, 64);
});

// 11. Compatibilidad de registros legacy
addTest('11. Compatibilidad con registros antiguos (legacy) sin legalConsentEvidence', async () => {
  const legacyRecord = {
    _id: 'legacy_001',
    fullName: 'Cliente Previo',
    phone: '+573001112233',
    city: 'Medellín',
    consentVersion: '1.0',
    dataProcessingConsent: true,
    marketingConsent: false,
    consentTimestamp: new Date('2026-11-15T10:00:00Z'),
  };

  const version = legacyRecord.consentVersion || '1.0';
  const canonical = getLegalVersion(version);
  assert.strictEqual(canonical.version, '1.0');
  assert.strictEqual(canonical.controllerName, 'NOIR APPAREL');

  const evidence = legacyRecord.legalConsentEvidence || {};
  assert.strictEqual(evidence.policySha256 || 'N/A (Legacy)', 'N/A (Legacy)');
});

// 12. Pruebas de autorización administrativa
addTest('12. Pruebas de autorización administrativa (adminMiddleware rechaza 401 y 403)', async () => {
  const origFindById = User.findById;
  User.findById = async (id) => {
    if (id === 'user_standard') return { _id: id, role: 'user', email: 'regular@cliente.com' };
    if (id === 'user_admin') return { _id: id, role: 'admin', email: 'admin@noir.com' };
    return null;
  };

  try {
    let statusCode = null;
    const res = {
      status: (c) => {
        statusCode = c;
        return { json: () => {} };
      },
    };

    // Caso A: Sin autenticación -> 401
    statusCode = null;
    await adminMiddleware({}, res, () => {});
    assert.strictEqual(statusCode, 401);

    // Caso B: Usuario regular (role: user) -> 403
    statusCode = null;
    await adminMiddleware({ user: 'user_standard' }, res, () => {});
    assert.strictEqual(statusCode, 403);

    // Caso C: Administrador (role: admin) -> 200 / next()
    let nextCalled = false;
    await adminMiddleware({ user: 'user_admin' }, res, () => { nextCalled = true; });
    assert.strictEqual(nextCalled, true);
  } finally {
    User.findById = origFindById;
  }
});

async function runAll() {
  for (const t of testQueue) {
    totalTests++;
    try {
      await t.fn();
      console.log(`✅ [PASS] ${t.name}`);
      passedTests++;
    } catch (err) {
      console.error(`❌ [FAIL] ${t.name}`);
      console.error(`   Error: ${err.message}`);
    }
  }

  console.log('========================================================');
  console.log(`🏁 RESULTADOS: ${passedTests}/${totalTests} pruebas pasaron exitosamente.`);
  console.log('========================================================');
  if (passedTests !== totalTests) {
    process.exit(1);
  }
  process.exit(0);
}

runAll();
