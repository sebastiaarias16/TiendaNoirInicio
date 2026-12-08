const assert = require('assert');
const crypto = require('crypto');

// Mock Product catalog with authoritative prices & stock
const mockCatalog = new Map([
  ['prod_001', { id: 'prod_001', name: 'NOIR Hoodie Oversize', price: 189000, stock: 10 }],
  ['prod_002', { id: 'prod_002', name: 'NOIR T-Shirt Signature', price: 89000, stock: 5 }],
]);

// Mock Order store
const mockOrders = new Map();

function isBogota(city) {
  if (!city || typeof city !== 'string') return false;
  const clean = city.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return clean === 'bogota' || clean === 'bogota d.c.' || clean === 'bogota dc';
}

function processOrderCreation(payload, authUserId = null) {
  const {
    items,
    shippingAddress,
    customerName,
    customerEmail,
    phone,
    paymentMethod,
    wompiPaymentMethod,
  } = payload;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return { status: 400, body: { message: 'El carrito no puede estar vacío.' } };
  }

  // Guest validation
  const isGuest = !authUserId;
  const name = isGuest ? customerName : (customerName || 'Auth User');
  const email = isGuest ? customerEmail : (customerEmail || 'auth@user.com');
  const contactPhone = phone;

  if (isGuest) {
    if (!name || !email || !contactPhone) {
      return { status: 400, body: { message: 'Nombre, correo y teléfono son obligatorios para compras como invitado.' } };
    }
  }

  if (!shippingAddress || !shippingAddress.address || !shippingAddress.city) {
    return { status: 400, body: { message: 'La dirección y la ciudad de envío son obligatorias.' } };
  }

  // Validate Contra Entrega strictly in Bogotá
  if (paymentMethod === 'CONTRAENTREGA') {
    if (!isBogota(shippingAddress.city)) {
      return {
        status: 400,
        body: { message: 'El método Contra Entrega solo está disponible para envíos en Bogotá D.C.' },
      };
    }
  }

  // Authoritative price calculation and stock validation
  let calculatedSubtotal = 0;
  const processedItems = [];

  for (const item of items) {
    const catalogItem = mockCatalog.get(item.id || item.productId);
    if (!catalogItem) {
      return { status: 404, body: { message: `Producto no encontrado en catálogo.` } };
    }

    if (item.quantity > catalogItem.stock) {
      return { status: 400, body: { message: `Stock insuficiente para ${catalogItem.name}.` } };
    }

    calculatedSubtotal += catalogItem.price * item.quantity;
    processedItems.push({
      productId: catalogItem.id,
      name: catalogItem.name,
      price: catalogItem.price, // Server authoritative
      quantity: item.quantity,
      size: item.size || 'M',
      color: item.color || 'Negro',
    });
  }

  const orderId = `order_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const orderNumber = `NOIR-BOG-${Math.floor(100 + Math.random() * 900)}`;
  const rawGuestToken = isGuest ? crypto.randomBytes(32).toString('hex') : null;
  const guestTokenHash = rawGuestToken
    ? crypto.createHash('sha256').update(rawGuestToken).digest('hex')
    : null;

  const newOrder = {
    _id: orderId,
    orderNumber,
    userId: authUserId || null,
    isGuest,
    guestTokenHash, // Stored EXCLUSIVELY as SHA-256 hash (no plain text in DB)
    customerName: name,
    customerEmail: email,
    phone: contactPhone,
    shippingAddress,
    items: processedItems,
    subtotal: calculatedSubtotal,
    total: calculatedSubtotal,
    paymentMethod,
    wompiPaymentMethod: paymentMethod === 'WOMPI' ? (wompiPaymentMethod || 'CARD') : undefined,
    status: 'PENDING',
    paymentStatus: 'PENDING',
    createdAt: new Date(),
  };

  mockOrders.set(orderId, newOrder);

  // Sanitización estricta: No exponer hashes ni tokens internos en la respuesta
  const sanitized = { ...newOrder };
  delete sanitized.guestTokenHash;
  delete sanitized.guestToken;

  // Return raw token in response body once to the buyer in memory, never plain text in DB
  return { status: 201, body: sanitized, guestToken: rawGuestToken, orderId };
}

function getOrderSecurely(orderId, requester = {}) {
  // 1. RECHAZO ABSOLUTO: Si la URL contiene el parámetro 'token'
  if (requester.query && typeof requester.query.token !== 'undefined') {
    return {
      status: 400,
      body: { message: 'Transmisión de credenciales en URL estrictamente prohibida. Utilice la cabecera X-Guest-Token.' },
    };
  }

  const order = mockOrders.get(orderId);
  if (!order) {
    return { status: 404, body: { message: 'Orden no encontrada.' } };
  }

  // If order is guest
  if (order.isGuest) {
    const headers = requester.headers || {};
    const headerToken = headers['X-Guest-Token'] || headers['x-guest-token'];

    if (!headerToken || typeof headerToken !== 'string' || !headerToken.trim()) {
      return {
        status: 401,
        body: { message: 'Credencial de invitado requerida para consultar esta orden (cabecera X-Guest-Token).' },
      };
    }

    const incomingHash = crypto.createHash('sha256').update(headerToken.trim()).digest('hex');
    const targetHash = order.guestTokenHash; // Sin fallback a texto plano

    if (!targetHash) {
      return { status: 403, body: { message: 'Orden de invitado sin credencial registrada o inválida.' } };
    }

    const incomingBuf = Buffer.from(incomingHash, 'hex');
    const targetBuf = Buffer.from(targetHash, 'hex');

    if (incomingBuf.length !== targetBuf.length || !crypto.timingSafeEqual(incomingBuf, targetBuf)) {
      return { status: 403, body: { message: 'Credencial de invitado inválida.' } };
    }

    const sanitized = { ...order };
    delete sanitized.guestTokenHash;
    delete sanitized.guestToken;

    return { status: 200, body: sanitized };
  }

  // If order belongs to registered user
  if (order.userId) {
    if (requester.userId !== order.userId && requester.role !== 'admin') {
      return { status: 403, body: { message: 'Acceso denegado a la orden de este usuario.' } };
    }
    return { status: 200, body: order };
  }

  return { status: 403, body: { message: 'Acceso no autorizado.' } };
}

async function runTests() {
  console.log('🛍️ ========================================================');
  console.log('🛍️ NOIR APPAREL — GUEST CHECKOUT & ORDER ARCHITECTURE SUITE');
  console.log('🛍️ ========================================================\n');

  let passed = 0;
  let total = 0;

  function test(name, fn) {
    total++;
    try {
      fn();
      console.log(`✅ [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`❌ [FAIL] ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  // 1. Guest order creation succeeds with full contact data and generates high-entropy token
  test('1. Guest checkout creates order with userId: null, isGuest: true, and stores guestTokenHash (SHA-256)', () => {
    const payload = {
      customerName: 'Santiago Rodríguez',
      customerEmail: 'santiago@gmail.com',
      phone: '3001234567',
      shippingAddress: { address: 'Carrera 7 # 72-10', city: 'Bogotá D.C.' },
      paymentMethod: 'WOMPI',
      wompiPaymentMethod: 'CARD',
      items: [{ id: 'prod_001', quantity: 1, size: 'L', color: 'Negro' }],
    };

    const res = processOrderCreation(payload, null);
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.userId, null);
    assert.strictEqual(res.body.isGuest, true);
    assert.strictEqual(res.body.guestToken, undefined, 'Plain text guestToken must not be in response body');
    assert.strictEqual(res.body.guestTokenHash, undefined, 'guestTokenHash must not be exposed in response body');
    assert(typeof res.guestToken === 'string' && res.guestToken.length === 64, 'Token must have 64 hex chars (32 bytes)');

    // Verify internal database storage
    const storedOrder = mockOrders.get(res.orderId);
    assert.strictEqual(storedOrder.guestToken, undefined, 'Plain text guestToken must not be stored in DB');
    assert(typeof storedOrder.guestTokenHash === 'string' && storedOrder.guestTokenHash.length === 64, 'Stored hash must be SHA-256');
    assert.notStrictEqual(res.guestToken, storedOrder.guestTokenHash, 'Raw token and stored hash must differ');
    assert.strictEqual(res.body.total, 189000);
  });

  // 2. Guest order rejected if mandatory guest fields are missing
  test('2. Guest checkout rejects missing mandatory fields (name, email, phone)', () => {
    const payload = {
      customerName: '',
      customerEmail: '',
      phone: '',
      shippingAddress: { address: 'Calle 100', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const res = processOrderCreation(payload, null);
    assert.strictEqual(res.status, 400);
    assert.match(res.body.message, /obligatorios para compras como invitado/i);
  });

  // 3. Registered user checkout assigns userId and isGuest: false
  test('3. Authenticated checkout sets userId and isGuest: false without generating guestToken', () => {
    const payload = {
      shippingAddress: { address: 'Calle 127 # 15-20', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_002', quantity: 2, size: 'M', color: 'Negro' }],
    };

    const res = processOrderCreation(payload, 'usr_registered_888');
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.userId, 'usr_registered_888');
    assert.strictEqual(res.body.isGuest, false);
    assert.strictEqual(res.guestToken, null);
    assert.strictEqual(res.body.guestTokenHash, undefined, 'guestTokenHash must not be exposed in response body');
    assert.strictEqual(res.body.total, 178000); // 89000 * 2
  });

  // 4. Contra Entrega accepted in Bogotá D.C.
  test('4. Contra Entrega is accepted for Bogotá (including Bogotá D.C. and variants)', () => {
    const payload = {
      customerName: 'Valentina Restrepo',
      customerEmail: 'valentina@outlook.com',
      phone: '3109876543',
      shippingAddress: { address: 'Calle 85 # 11-53', city: 'Bogotá D.C.' },
      paymentMethod: 'CONTRAENTREGA',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const res = processOrderCreation(payload, null);
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.paymentMethod, 'CONTRAENTREGA');
  });

  // 5. Contra Entrega rejected outside Bogotá D.C.
  test('5. Contra Entrega is rejected for cities outside Bogotá (e.g. Medellín, Cali)', () => {
    const payload = {
      customerName: 'Carlos Gómez',
      customerEmail: 'carlos@yahoo.com',
      phone: '3157778899',
      shippingAddress: { address: 'El Poblado', city: 'Medellín' },
      paymentMethod: 'CONTRAENTREGA',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const res = processOrderCreation(payload, null);
    assert.strictEqual(res.status, 400);
    assert.match(res.body.message, /solo está disponible para envíos en Bogotá D\.C\./i);
  });

  // 6. Server-authoritative price ignores frontend price tampering
  test('6. Server strictly enforces catalog prices, overriding client tampering', () => {
    const payload = {
      customerName: 'Attacker Test',
      customerEmail: 'attacker@evil.com',
      phone: '3000000000',
      shippingAddress: { address: 'Calle 1', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1, price: 1000 }], // Tampered client price: 1000 instead of 189000
    };

    const res = processOrderCreation(payload, null);
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.total, 189000, 'Server must enforce official catalog price 189000');
  });

  // 7. Stock enforcement
  test('7. Order creation rejects quantities exceeding available catalog stock', () => {
    const payload = {
      customerName: 'Bulk Buyer',
      customerEmail: 'bulk@buyer.com',
      phone: '3001112233',
      shippingAddress: { address: 'Carrera 15', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_002', quantity: 999 }], // Exceeds stock of 5
    };

    const res = processOrderCreation(payload, null);
    assert.strictEqual(res.status, 400);
    assert.match(res.body.message, /stock insuficiente/i);
  });

  // 8. SECURITY: Email alone CANNOT authorize order queries
  test('8. Security: Email alone does not authorize order query (returns 401)', () => {
    const payload = {
      customerName: 'Laura Ospina',
      customerEmail: 'laura@secret.com',
      phone: '3205556677',
      shippingAddress: { address: 'Cra 9 # 116-20', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const created = processOrderCreation(payload, null);
    const orderId = created.body._id;

    // Attacker only knows the email
    const emailOnlyLookup = getOrderSecurely(orderId, { query: { email: 'laura@secret.com' } });
    assert.strictEqual(emailOnlyLookup.status, 401, 'Email alone must NOT authorize access');
  });

  // 9. SECURITY: Guest order lookup strictly requires matching token in header via timing-safe comparison
  test('9. Security: Guest order lookup strictly requires matching token in X-Guest-Token header', () => {
    const payload = {
      customerName: 'Laura Ospina',
      customerEmail: 'laura@secret.com',
      phone: '3205556677',
      shippingAddress: { address: 'Cra 9 # 116-20', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const created = processOrderCreation(payload, null);
    const orderId = created.body._id;
    const token = created.guestToken;

    // Anonymous attack: no token
    const anonLookup = getOrderSecurely(orderId, {});
    assert.strictEqual(anonLookup.status, 401);

    // Tampered token in header
    const wrongTokenLookup = getOrderSecurely(orderId, {
      headers: { 'X-Guest-Token': 'deadbeef0000111122223333444455556666777788889999aaaabbbbccccdddd' },
    });
    assert.strictEqual(wrongTokenLookup.status, 403);

    // Legitimate lookup with correct raw guestToken in X-Guest-Token header
    const validTokenLookup = getOrderSecurely(orderId, {
      headers: { 'X-Guest-Token': token },
    });
    assert.strictEqual(validTokenLookup.status, 200);
    assert.strictEqual(validTokenLookup.body._id, orderId);
  });

  // 10. SECURITY: URL token + cabecera correcta: RECHAZO (HTTP 400)
  test('10. Security: URL token + cabecera correcta is strictly rejected with HTTP 400', () => {
    const payload = {
      customerName: 'Andres Parra',
      customerEmail: 'andres@noir.co',
      phone: '3101112233',
      shippingAddress: { address: 'Calle 93', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const created = processOrderCreation(payload, null);
    const orderId = created.body._id;
    const token = created.guestToken;

    const res = getOrderSecurely(orderId, {
      headers: { 'X-Guest-Token': token },
      query: { token },
    });
    assert.strictEqual(res.status, 400);
    assert.match(res.body.message, /estrictamente prohibida/i);
  });

  // 11. SECURITY: URL token + cabecera incorrecta: RECHAZO (HTTP 400)
  test('11. Security: URL token + cabecera incorrecta is strictly rejected with HTTP 400', () => {
    const payload = {
      customerName: 'Andres Parra',
      customerEmail: 'andres@noir.co',
      phone: '3101112233',
      shippingAddress: { address: 'Calle 93', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const created = processOrderCreation(payload, null);
    const orderId = created.body._id;
    const token = created.guestToken;

    const res = getOrderSecurely(orderId, {
      headers: { 'X-Guest-Token': 'wrong_header_token' },
      query: { token },
    });
    assert.strictEqual(res.status, 400);
  });

  // 12. SECURITY: URL token vacío (?token=): RECHAZO (HTTP 400)
  test('12. Security: URL token vacío (?token=) is rejected with HTTP 400', () => {
    const payload = {
      customerName: 'Andres Parra',
      customerEmail: 'andres@noir.co',
      phone: '3101112233',
      shippingAddress: { address: 'Calle 93', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const created = processOrderCreation(payload, null);
    const orderId = created.body._id;
    const token = created.guestToken;

    const res = getOrderSecurely(orderId, {
      headers: { 'X-Guest-Token': token },
      query: { token: '' },
    });
    assert.strictEqual(res.status, 400);
  });

  // 13. SECURITY: Orden sin hash ni token legado es rechazada (HTTP 403)
  test('13. Security: Orden sin hash registrado es rechazada con HTTP 403', () => {
    const corruptOrderId = 'ord_corrupt_test_999';
    mockOrders.set(corruptOrderId, {
      _id: corruptOrderId,
      isGuest: true,
      guestTokenHash: null, // Sin hash
    });

    const res = getOrderSecurely(corruptOrderId, {
      headers: { 'X-Guest-Token': 'some_valid_looking_token' },
    });
    assert.strictEqual(res.status, 403);
    assert.match(res.body.message, /sin credencial registrada/i);
  });

  // 14. SECURITY: Orden antigua migrada se autoriza correctamente con su hash
  test('14. Security: Orden antigua migrada con hash SHA-256 autoriza con HTTP 200', () => {
    const migratedRawToken = 'migrated_original_token_abc123';
    const migratedHash = crypto.createHash('sha256').update(migratedRawToken).digest('hex');
    const migratedOrderId = 'ord_migrated_test_888';

    mockOrders.set(migratedOrderId, {
      _id: migratedOrderId,
      isGuest: true,
      guestTokenHash: migratedHash, // Solo hash migrado
    });

    const res = getOrderSecurely(migratedOrderId, {
      headers: { 'X-Guest-Token': migratedRawToken },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body._id, migratedOrderId);
  });

  // 15. SECURITY: Registered user order is protected against cross-user and anonymous queries
  test('15. Security: Registered user order is protected against cross-user and anonymous queries', () => {
    const payload = {
      shippingAddress: { address: 'Transversal 6', city: 'Bogotá' },
      paymentMethod: 'WOMPI',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const created = processOrderCreation(payload, 'user_alice');
    const orderId = created.body._id;

    // Bob tries to access Alice's order
    const bobLookup = getOrderSecurely(orderId, { userId: 'user_bob' });
    assert.strictEqual(bobLookup.status, 403);

    // Anonymous guest tries to access Alice's order
    const anonLookup = getOrderSecurely(orderId, {});
    assert.strictEqual(anonLookup.status, 403);

    // Alice accesses her own order
    const aliceLookup = getOrderSecurely(orderId, { userId: 'user_alice' });
    assert.strictEqual(aliceLookup.status, 200);
  });

  // 16. INDEPENDENCE: FIRST ACCESS (VIP Leads) is detached from order placement
  test('16. Independence: FIRST ACCESS consent and lead generation does not alter or gate guest orders', () => {
    const payload = {
      customerName: 'Independent Guest',
      customerEmail: 'guest@buyer.com',
      phone: '3009998877',
      shippingAddress: { address: 'Calle 100', city: 'Bogotá' },
      paymentMethod: 'CONTRAENTREGA',
      items: [{ id: 'prod_001', quantity: 1 }],
    };

    const res = processOrderCreation(payload, null);
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.isGuest, true);
    assert.strictEqual(res.body.legalConsentEvidence, undefined, 'Orders must not force VIP marketing evidence');
  });

  console.log('\n========================================================');
  console.log(`🏁 RESULTADOS: ${passed}/${total} pruebas pasaron exitosamente.`);
  console.log('========================================================\n');
}

runTests();
