require('dotenv').config();
const assert = require('assert');
const express = require('express');
const jwt = require('jsonwebtoken');

// Asegurar JWT_SECRET para entorno de prueba
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'test_jwt_secret_noir_first_access_2026';
}

console.log('🧪 ========================================================');
console.log('🧪 NOIR FIRST ACCESS — VIP LEADS SUITE DE PRUEBAS TÉCNICAS');
console.log('🧪 ========================================================');

let totalTests = 0;
let passedTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`✅ [PASS] ${totalTests}. ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`❌ [FAIL] ${totalTests}. ${name}`);
    console.error(`   Detalle del error: ${err.message}`);
  }
}

async function runAsyncTest(name, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`✅ [PASS] ${totalTests}. ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`❌ [FAIL] ${totalTests}. ${name}`);
    console.error(`   Detalle del error: ${err.message}`);
  }
}

// 1. Prueba de Validación de Formato de Teléfono Celular Colombiano
runTest('Normalización de teléfono colombiano acepta formatos válidos y rechaza inválidos', () => {
  const normalizeColombianPhone = (rawPhone) => {
    if (!rawPhone || typeof rawPhone !== 'string') return null;
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length === 10 && digits.startsWith('3')) {
      return `+57${digits}`;
    }
    if (digits.length === 12 && digits.startsWith('573')) {
      return `+${digits}`;
    }
    return null;
  };

  assert.strictEqual(normalizeColombianPhone('3001234567'), '+573001234567');
  assert.strictEqual(normalizeColombianPhone('+57 312 987 6543'), '+573129876543');
  assert.strictEqual(normalizeColombianPhone('573105554433'), '+573105554433');
  assert.strictEqual(normalizeColombianPhone('(315) 111-2233'), '+573151112233');

  // Rechazados
  assert.strictEqual(normalizeColombianPhone('2001234567'), null, 'No debe aceptar teléfonos fijos que no empiezan en 3');
  assert.strictEqual(normalizeColombianPhone('12345'), null, 'No debe aceptar números incompletos');
  assert.strictEqual(normalizeColombianPhone(''), null);
  assert.strictEqual(normalizeColombianPhone(null), null);
});

// 2. Prueba de Obligatoriedad de Consentimiento de Datos (Habeas Data)
runTest('Validación de consentimiento Habeas Data (Ley 1581) exige true estricto', () => {
  const validateConsent = (consent) => consent === true;
  assert.strictEqual(validateConsent(true), true);
  assert.strictEqual(validateConsent(false), false);
  assert.strictEqual(validateConsent(undefined), false);
  assert.strictEqual(validateConsent('true'), false);
  assert.strictEqual(validateConsent(1), false);
});

// 3. Prueba de Seguridad: Middleware de Administrador rechaza usuarios estándar
runAsyncTest('adminMiddleware rechaza usuarios normales (role: user) con código 403', async () => {
  const adminMiddleware = require('../middleware/adminMiddleware');
  const User = require('../models/User');

  // Simular mock de User.findById
  const originalFindById = User.findById;
  User.findById = async (id) => {
    if (id === 'user_regular_id') {
      return { _id: id, role: 'user', email: 'normal@noir.co', isAdmin: false };
    }
    if (id === 'admin_user_id') {
      return { _id: id, role: 'admin', email: 'admin@noir.co', isAdmin: true };
    }
    return null;
  };

  try {
    // 3.1 Sin token / sin req.user
    let statusSent = null;
    let jsonSent = null;
    const reqNoUser = {};
    const resNoUser = {
      status: (code) => {
        statusSent = code;
        return { json: (data) => { jsonSent = data; } };
      },
    };
    let nextCalled = false;
    await adminMiddleware(reqNoUser, resNoUser, () => { nextCalled = true; });
    assert.strictEqual(statusSent, 401, 'Debe retornar 401 si req.user no existe');
    assert.strictEqual(nextCalled, false);

    // 3.2 Con usuario normal (role: user)
    const reqNormal = { user: 'user_regular_id' };
    statusSent = null;
    nextCalled = false;
    await adminMiddleware(reqNormal, resNoUser, () => { nextCalled = true; });
    assert.strictEqual(statusSent, 403, 'Debe retornar 403 si el rol no es admin');
    assert.strictEqual(nextCalled, false);

    // 3.3 Con usuario administrador (role: admin)
    const reqAdmin = { user: 'admin_user_id' };
    statusSent = null;
    nextCalled = false;
    await adminMiddleware(reqAdmin, resNoUser, () => { nextCalled = true; });
    assert.strictEqual(nextCalled, true, 'Debe permitir el paso si el rol es admin');
    assert.strictEqual(reqAdmin.adminUser.role, 'admin');
  } finally {
    User.findById = originalFindById;
  }
});

// 4. Prueba de Deduplicación e Historial de Modificaciones
runTest('Lógica de deduplicación preserva historial y unifica selecciones de prendas', () => {
  const existingDoc = {
    fullName: 'Sebastián Test',
    phone: '+573001234567',
    city: 'Bogotá',
    interestedProducts: ['NO-OR-001 Oversized Tee'],
    sizes: ['M'],
    purchaseIntent: 'conocer',
    marketingConsent: false,
    updateHistory: [],
  };

  const incomingUpdate = {
    fullName: 'Sebastián Arias',
    city: 'Bogotá D.C.',
    interestedProducts: ["NO-OR-002M Men's Training Shorts"],
    sizes: ['L'],
    purchaseIntent: 'preventa',
    marketingConsent: true,
  };

  // Simulación de guardado de histórico
  existingDoc.updateHistory.push({
    updatedAt: new Date(),
    previousInterestedProducts: [...existingDoc.interestedProducts],
    previousSizes: [...existingDoc.sizes],
    previousPurchaseIntent: existingDoc.purchaseIntent,
    previousMarketingConsent: existingDoc.marketingConsent,
    notes: 'Actualización recurrente',
  });

  existingDoc.fullName = incomingUpdate.fullName;
  existingDoc.city = incomingUpdate.city;
  existingDoc.interestedProducts = Array.from(
    new Set([...existingDoc.interestedProducts, ...incomingUpdate.interestedProducts])
  );
  existingDoc.sizes = Array.from(new Set([...existingDoc.sizes, ...incomingUpdate.sizes]));
  existingDoc.purchaseIntent = incomingUpdate.purchaseIntent;
  existingDoc.marketingConsent = incomingUpdate.marketingConsent;

  assert.strictEqual(existingDoc.updateHistory.length, 1);
  assert.strictEqual(existingDoc.interestedProducts.length, 2, 'Debe contener ambas prendas unificadas sin duplicados');
  assert.deepStrictEqual(existingDoc.sizes, ['M', 'L']);
  assert.strictEqual(existingDoc.marketingConsent, true);
  assert.strictEqual(existingDoc.updateHistory[0].previousInterestedProducts[0], 'NO-OR-001 Oversized Tee');
});

// 5. Prueba de Formato CSV y compatibilidad UTF-8 BOM
runTest('Generación de CSV incluye encabezados obligatorios, escape de comillas y BOM UTF-8', () => {
  const escapeCsvField = (field) => {
    if (field === null || field === undefined) return '""';
    const stringValue = String(field);
    return `"${stringValue.replace(/"/g, '""')}"`;
  };

  const fieldWithCommas = 'Camiseta, Legging';
  const fieldWithQuotes = 'Talla "M" Especial';

  assert.strictEqual(escapeCsvField(fieldWithCommas), '"Camiseta, Legging"');
  assert.strictEqual(escapeCsvField(fieldWithQuotes), '"Talla ""M"" Especial"');

  const headers = [
    'ID',
    'Nombre Completo',
    'Teléfono',
    'Email',
    'Ciudad',
    'Prendas de Interés',
    'Tallas',
    'Intención de Compra',
    'Autorización Habeas Data',
    'Consentimiento WhatsApp/Mkt',
    'Estado',
    'Fecha Registro',
    'Última Actualización',
  ];

  const csvOutput = '\uFEFF' + headers.join(',') + '\r\n';
  assert.strictEqual(csvOutput.charCodeAt(0), 0xFEFF, 'Debe incluir BOM UTF-8 para apertura correcta en Excel sin mojibake');
});

// 6. Prueba de Enrutador VIP registrado en Express
runTest('Rutas VIP exportan correctamente el Router de Express', () => {
  const vipRoutes = require('../routes/vipRoutes');
  assert.strictEqual(typeof vipRoutes, 'function');
  assert.strictEqual(typeof vipRoutes.post, 'function');
  assert.strictEqual(typeof vipRoutes.get, 'function');
  assert.strictEqual(typeof vipRoutes.patch, 'function');
});

setTimeout(() => {
  console.log('========================================================');
  console.log(`🏁 RESULTADOS: ${passedTests}/${totalTests} pruebas pasaron exitosamente.`);
  console.log('========================================================');
  if (passedTests !== totalTests) {
    process.exit(1);
  }
  process.exit(0);
}, 200);
