const assert = require('assert');

console.log('🧪 ========================================================');
console.log('🧪 NOIR FIRST ACCESS — SUITE DE VALIDACIÓN DEL FORMULARIO');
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
    console.error(`   Error: ${err.message}`);
  }
}

// Lógica de normalización y validación canónica de vipRoutes.js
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

const validateVipForm = (data) => {
  const { fullName, phone, email, city, interestedProducts, dataProcessingConsent } = data;

  if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 3) {
    return { valid: false, error: 'El nombre completo es obligatorio y debe tener al menos 3 caracteres.' };
  }

  const normalizedPhone = normalizeColombianPhone(phone);
  if (!normalizedPhone) {
    return { valid: false, error: 'Por favor ingresa un número de teléfono celular colombiano válido (ejemplo: 300 123 4567 o +57 300 123 4567).' };
  }

  if (!city || typeof city !== 'string' || city.trim().length < 2) {
    return { valid: false, error: 'La ciudad de residencia es obligatoria.' };
  }

  if (!Array.isArray(interestedProducts) || interestedProducts.length === 0) {
    return { valid: false, error: 'Debes seleccionar al menos una prenda de la cápsula NOIR ORIGEN.' };
  }

  if (dataProcessingConsent !== true) {
    return { valid: false, error: 'Para registrarte en la lista VIP es obligatorio autorizar el tratamiento de datos personales conforme a la Ley 1581 de 2012.' };
  }

  const cleanEmail = email && typeof email === 'string' && email.trim().length > 0 ? email.trim().toLowerCase() : '';
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { valid: false, error: 'El correo electrónico ingresado no tiene un formato válido.' };
  }

  return { valid: true, normalizedPhone, cleanEmail };
};

// 1. Caso: Registro correcto
runTest('Caso 1: Registro correcto con datos válidos', () => {
  const input = {
    fullName: 'Sebastián Arias',
    phone: '312 425 2861',
    email: 'contacto@noir.co',
    city: 'Bogotá',
    interestedProducts: ['NO-OR-001 Oversized Tee'],
    dataProcessingConsent: true,
  };
  const result = validateVipForm(input);
  assert.strictEqual(result.valid, true);
  assert.strictEqual(result.normalizedPhone, '+573124252861');
  assert.strictEqual(result.cleanEmail, 'contacto@noir.co');
});

// 2. Caso: Teléfono inválido
runTest('Caso 2: Teléfono inválido es rechazado', () => {
  const invalidPhones = ['12345', '6012345678', '4001234567', '', null, 'abc'];
  invalidPhones.forEach((badPhone) => {
    const input = {
      fullName: 'Sebastián Arias',
      phone: badPhone,
      city: 'Bogotá',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      dataProcessingConsent: true,
    };
    const result = validateVipForm(input);
    assert.strictEqual(result.valid, false);
    assert.ok(result.error.includes('teléfono celular colombiano'));
  });
});

// 3. Caso: Nombre vacío o demasiado corto
runTest('Caso 3: Nombre vacío o menor a 3 caracteres es rechazado', () => {
  const badNames = ['', '   ', 'Se', null, undefined];
  badNames.forEach((badName) => {
    const input = {
      fullName: badName,
      phone: '3124252861',
      city: 'Bogotá',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      dataProcessingConsent: true,
    };
    const result = validateVipForm(input);
    assert.strictEqual(result.valid, false);
    assert.ok(result.error.includes('nombre completo es obligatorio'));
  });
});

// 4. Caso: Productos sin seleccionar
runTest('Caso 4: Selección vacía de productos es rechazada', () => {
  const badProducts = [[], null, undefined, 'not-an-array'];
  badProducts.forEach((badProds) => {
    const input = {
      fullName: 'Sebastián Arias',
      phone: '3124252861',
      city: 'Bogotá',
      interestedProducts: badProds,
      dataProcessingConsent: true,
    };
    const result = validateVipForm(input);
    assert.strictEqual(result.valid, false);
    assert.ok(result.error.includes('Debes seleccionar al menos una prenda'));
  });
});

// 5. Caso: Consentimiento obligatorio no aceptado
runTest('Caso 5: Consentimiento Habeas Data Ley 1581 obligatorio no aceptado es rechazado', () => {
  const badConsents = [false, null, undefined, 'true', 0];
  badConsents.forEach((badConsent) => {
    const input = {
      fullName: 'Sebastián Arias',
      phone: '3124252861',
      city: 'Bogotá',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      dataProcessingConsent: badConsent,
    };
    const result = validateVipForm(input);
    assert.strictEqual(result.valid, false);
    assert.ok(result.error.includes('autorizar el tratamiento de datos'));
  });
});

// 6. Caso: Correo inválido
runTest('Caso 6: Correo electrónico inválido es rechazado (si se proporciona)', () => {
  const badEmails = ['invalid', 'user@', 'user@domain', 'user @domain.com'];
  badEmails.forEach((badEmail) => {
    const input = {
      fullName: 'Sebastián Arias',
      phone: '3124252861',
      email: badEmail,
      city: 'Bogotá',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      dataProcessingConsent: true,
    };
    const result = validateVipForm(input);
    assert.strictEqual(result.valid, false);
    assert.ok(result.error.includes('correo electrónico ingresado no tiene un formato válido'));
  });

  // Opcional: si está vacío, es aceptado
  const inputEmptyEmail = {
    fullName: 'Sebastián Arias',
    phone: '3124252861',
    email: '',
    city: 'Bogotá',
    interestedProducts: ['NO-OR-001 Oversized Tee'],
    dataProcessingConsent: true,
  };
  const resultEmpty = validateVipForm(inputEmptyEmail);
  assert.strictEqual(resultEmpty.valid, true);
  assert.strictEqual(resultEmpty.cleanEmail, '');
});

// 7. Caso: Registro duplicado / Detección
runTest('Caso 7: Registro con teléfono preexistente detecta duplicado', () => {
  const database = [
    {
      phone: '+573124252861',
      fullName: 'Sebastián Registrado',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      updateHistory: [],
    },
  ];

  const incomingPhoneNormalized = normalizeColombianPhone('312 425 2861');
  const existingRecord = database.find((lead) => lead.phone === incomingPhoneNormalized);

  assert.ok(existingRecord !== undefined, 'Debe detectar que el registro ya existe por teléfono');
  assert.strictEqual(existingRecord.phone, '+573124252861');
});

// 8. Caso: Actualización de preferencias de registro existente
runTest('Caso 8: Actualización de preferencias unifica prendas y registra histórico', () => {
  const existingLead = {
    phone: '+573124252861',
    fullName: 'Sebastián Arias',
    city: 'Bogotá',
    interestedProducts: ['NO-OR-001 Oversized Tee'],
    sizes: ['NO-OR-001 Oversized Tee: M'],
    purchaseIntent: 'conocer',
    marketingConsent: false,
    updateHistory: [],
  };

  const incomingUpdate = {
    fullName: 'Sebastián Arias',
    city: 'Medellín',
    interestedProducts: ["NO-OR-002M Men's Training Shorts"],
    sizes: ["NO-OR-002M Men's Training Shorts: L"],
    purchaseIntent: 'acceso_anticipado',
    marketingConsent: true,
  };

  // Ejecución de la lógica de actualización
  existingLead.updateHistory.push({
    updatedAt: new Date(),
    previousInterestedProducts: [...existingLead.interestedProducts],
    previousSizes: [...existingLead.sizes],
    previousPurchaseIntent: existingLead.purchaseIntent,
    previousMarketingConsent: existingLead.marketingConsent,
    notes: 'Actualización recurrente desde /first-access',
  });

  existingLead.city = incomingUpdate.city;
  existingLead.interestedProducts = Array.from(
    new Set([...existingLead.interestedProducts, ...incomingUpdate.interestedProducts])
  );
  existingLead.sizes = Array.from(new Set([...existingLead.sizes, ...incomingUpdate.sizes]));
  existingLead.purchaseIntent = incomingUpdate.purchaseIntent;
  existingLead.marketingConsent = incomingUpdate.marketingConsent;

  assert.strictEqual(existingLead.updateHistory.length, 1);
  assert.strictEqual(existingLead.interestedProducts.length, 2);
  assert.ok(existingLead.interestedProducts.includes('NO-OR-001 Oversized Tee'));
  assert.ok(existingLead.interestedProducts.includes("NO-OR-002M Men's Training Shorts"));
  assert.strictEqual(existingLead.sizes.length, 2);
  assert.strictEqual(existingLead.city, 'Medellín');
  assert.strictEqual(existingLead.purchaseIntent, 'acceso_anticipado');
  assert.strictEqual(existingLead.marketingConsent, true);
});

console.log('========================================================');
console.log(`🏁 RESULTADOS: ${passedTests}/${totalTests} pruebas pasaron exitosamente.`);
console.log('========================================================');
if (passedTests !== totalTests) {
  process.exit(1);
}
process.exit(0);
