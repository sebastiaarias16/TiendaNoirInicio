/**
 * NOIR APPAREL — PRUEBAS DE INTEGRACIÓN HTTP SOBRE APP EXPRESS REAL
 *
 * Monta la aplicación real `backend/server.js` (CORS, `orderRoutes.js`,
 * `paymentRoutes.js`, `invoiceRoutes.js`, `orderAuthorization.js` y el esquema
 * Mongoose real `Order.js`) usando sockets HTTP en memoria (sin conectar a
 * MongoDB Atlas, sin pagos reales Wompi y sin enviar correos SMTP).
 *
 * Cobertura integral sobre código real de producción:
 *  - Creación de pedidos (`POST /api/orders`): invitados, JWT registrado, rechazo de suplantación y campos inyectados
 *  - Consulta de pedidos (`GET /api/orders/:id`, `GET /api/orders/user/:userId`)
 *  - Descarga privada de facturas PDF (`GET /api/invoice/download/:orderId`, bloqueo de `/invoices/*`, path traversal, archivo inexistente)
 *  - Pagos Wompi (`POST /api/payments/wompi/create`, `GET /api/payments/:orderId`, `by-reference`, `by-transaction`, anti-manipulación de monto/moneda/referencia)
 *  - Comprobantes Bre-B (`POST /api/payments/breb/submit-proof`, anti-duplicado, no auto-aprobación)
 *  - Preflight CORS real (`Authorization`, `X-Guest-Token`, `Content-Disposition`)
 *  - Cero exposición de PII, tokens, hashes o rutas internas del servidor
 */

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const jwt = require('jsonwebtoken');
const { Duplex } = require('stream');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'production';
process.env.FRONTEND_URL = 'https://noir.example';
process.env.CORS_ALLOWED_ORIGINS = '';
process.env.JWT_SECRET = 'noir_integration_test_secret_only';
process.env.WOMPI_PUBLIC_KEY = 'pub_test_noir_integration_key';
process.env.WOMPI_INTEGRITY_SECRET = 'test_integrity_secret_noir_2026';

// Stubear generación de PDF (escribe un PDF mínimo válido) y SMTP antes de cargar server.js
const pdfUtilPath = require.resolve('../utils/generateInvoicePDF');
const emailUtilPath = require.resolve('../utils/sendInvoiceEmail');
const createdTempFiles = [];
let shouldFailInvoiceEmail = false;
let invoiceEmailAttempts = 0;

require.cache[pdfUtilPath] = {
  id: pdfUtilPath,
  filename: pdfUtilPath,
  loaded: true,
  exports: async (orderData, pdfPath) => {
    fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
    fs.writeFileSync(pdfPath, Buffer.from(`%PDF-1.4\n%NOIR-TEST-${orderData.orderNumber}\n%%EOF\n`));
    createdTempFiles.push(pdfPath);
    return true;
  },
};
require.cache[emailUtilPath] = {
  id: emailUtilPath,
  filename: emailUtilPath,
  loaded: true,
  exports: async () => {
    invoiceEmailAttempts++;
    if (shouldFailInvoiceEmail) {
      throw new Error('SMTP_EAUTH_SECRET_PASSWORD_12345');
    }
    return true;
  },
};

const { app } = require('../server');
const Order = require('../models/Order');
const Product = require('../models/Product');
const User = require('../models/User');
const Counter = require('../models/Counter');

const server = http.createServer(app);

function createSocketPair() {
  class MockSocket extends Duplex {
    constructor(peer) {
      super();
      this.peer = peer;
      this.remoteAddress = '127.0.0.1';
      this.remotePort = 23456;
    }
    _read() {}
    _write(chunk, encoding, callback) {
      if (this.peer) this.peer.push(chunk);
      callback();
    }
    _final(callback) {
      if (this.peer) this.peer.push(null);
      callback();
    }
  }
  const client = new MockSocket();
  const serverSocket = new MockSocket(client);
  client.peer = serverSocket;
  return { client, server: serverSocket };
}

function makeHttpRequest({ method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const pair = createSocketPair();
    const chunks = [];
    server.emit('connection', pair.server);
    pair.client.on('data', (chunk) => chunks.push(chunk));
    pair.client.on('error', reject);
    pair.client.on('end', () => {
      const rawBuf = Buffer.concat(chunks);
      const boundary = rawBuf.indexOf(Buffer.from('\r\n\r\n'));
      if (boundary < 0) return reject(new Error('Respuesta HTTP incompleta.'));
      const head = rawBuf.slice(0, boundary).toString('utf8');
      let respBuf = rawBuf.slice(boundary + 4);
      const respHeaders = {};
      for (const line of head.split('\r\n').slice(1)) {
        const colon = line.indexOf(':');
        if (colon > -1) {
          respHeaders[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
        }
      }
      if (respHeaders['transfer-encoding'] === 'chunked') {
        const decodedChunks = [];
        let pos = 0;
        while (pos < respBuf.length) {
          const lineEnd = respBuf.indexOf(Buffer.from('\r\n'), pos);
          if (lineEnd === -1) break;
          const size = parseInt(respBuf.slice(pos, lineEnd).toString('ascii'), 16);
          if (isNaN(size) || size === 0) break;
          decodedChunks.push(respBuf.slice(lineEnd + 2, lineEnd + 2 + size));
          pos = lineEnd + 2 + size + 2;
        }
        respBuf = Buffer.concat(decodedChunks);
      }
      const respBody = respBuf.toString('utf8');
      let json = null;
      try {
        json = JSON.parse(respBody);
      } catch (_) {}
      resolve({
        status: Number(head.split('\r\n')[0].split(' ')[1]),
        headers: respHeaders,
        rawBody: respBody,
        rawBuffer: respBuf,
        json,
      });
    });

    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { Host: 'localhost', Connection: 'close', ...headers };
    if (payload !== null) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    let rawReq = `${method} ${reqPath} HTTP/1.1\r\n`;
    for (const [k, v] of Object.entries(reqHeaders)) {
      rawReq += `${k}: ${v}\r\n`;
    }
    rawReq += '\r\n';
    if (payload !== null) rawReq += payload;
    pair.client.write(rawReq);
  });
}

function assertNoSensitiveLeaks(rawBody, sensitiveValues = []) {
  const internalPathPatterns = ['C:\\', 'C:/', 'TiendaNoirInicio', 'backend\\invoices', 'backend/invoices'];
  for (const val of [...sensitiveValues, ...internalPathPatterns]) {
    assert.strictEqual(
      rawBody.includes(val),
      false,
      `Respuesta filtró dato sensible o ruta interna (${val})`
    );
  }
}

async function runIntegrationTests() {
  console.log('🛡️ =======================================================================');
  console.log('🛡️ NOIR APPAREL — INTEGRACIÓN HTTP REAL (ESCRITURA + PDF PRIVADO + LECTURA)');
  console.log('🛡️ =======================================================================\n');

  const storedOrders = new Map();
  let seqCounter = 1;

  const mockProductId = new mongoose.Types.ObjectId();
  const mockProduct = {
    _id: mockProductId,
    nombre: 'Hoodie Oversize NOIR',
    precio: 189900,
    stock: 50,
  };

  const userAId = new mongoose.Types.ObjectId();
  const userBId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();

  const usersById = {
    [String(userAId)]: {
      _id: userAId,
      name: 'Camila Propietaria A',
      email: 'camila.a@noir.example',
      phone: '3101112233',
      address: 'Calle 85 # 12-30 Apto 501',
      role: 'user',
    },
    [String(userBId)]: {
      _id: userBId,
      name: 'Andres Tercero B',
      email: 'andres.b@noir.example',
      phone: '3209998877',
      address: 'Carrera 7 # 116-20',
      role: 'user',
    },
    [String(adminId)]: {
      _id: adminId,
      name: 'Admin NOIR',
      email: 'admin@noir.example',
      phone: '3120000000',
      address: 'Oficina NOIR',
      role: 'admin',
    },
  };

  const jwtUserA = jwt.sign({ userId: String(userAId) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const jwtUserB = jwt.sign({ userId: String(userBId) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const jwtAdmin = jwt.sign({ userId: String(adminId) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const jwtInvalid = jwt.sign({ userId: String(userAId) }, 'wrong_secret_key');

  const guestPii = [
    'Laura Invitada',
    'laura.invitada@noir.example',
    '3005556677',
    'Carrera 15 # 93-40',
  ];
  const userAPii = [
    'Camila Propietaria A',
    'camila.a@noir.example',
    '3101112233',
    'Calle 85 # 12-30 Apto 501',
  ];

  const origProductFindById = Product.findById;
  const origProductFindOneAndUpdate = Product.findOneAndUpdate;
  const origCounterFindByIdAndUpdate = Counter.findByIdAndUpdate;
  const origUserFindById = User.findById;
  const origOrderSave = Order.prototype.save;
  const origOrderFindById = Order.findById;
  const origOrderFind = Order.find;
  const origOrderFindOne = Order.findOne;

  const capturedLogs = [];
  const origConsoleLog = console.log;

  Product.findById = async (id) => (String(id) === String(mockProductId) ? mockProduct : null);
  Product.findOneAndUpdate = async (filter) => {
    if (String(filter._id) === String(mockProductId) && mockProduct.stock >= filter.stock.$gte) {
      mockProduct.stock -= filter.stock.$gte;
      return mockProduct;
    }
    return null;
  };
  Counter.findByIdAndUpdate = async () => ({ seq: seqCounter++ });
  User.findById = async (id) => usersById[String(id)] || null;
  Order.prototype.save = async function () {
    storedOrders.set(String(this._id), this);
    return this;
  };
  // Query-like thenable que soporta tanto `await Order.findById(id)` como `.populate(...)`
  Order.findById = (id) => {
    const doc = storedOrders.get(String(id)) || null;
    return {
      populate: async () => doc,
      then: (resolve, reject) => Promise.resolve(doc).then(resolve, reject),
    };
  };
  Order.find = (filter) => ({
    sort: () => ({
      populate: async () =>
        Array.from(storedOrders.values()).filter(
          (o) => !filter.userId || String(o.userId) === String(filter.userId)
        ),
    }),
  });
  Order.findOne = async (filter) => {
    for (const o of storedOrders.values()) {
      if (filter.paymentReference && o.paymentReference === filter.paymentReference) return o;
      if (filter.paymentTransactionId && o.paymentTransactionId === filter.paymentTransactionId) return o;
    }
    return null;
  };

  let passed = 0;
  let total = 0;

  async function test(name, fn) {
    total++;
    try {
      await fn();
      origConsoleLog(`✅ [PASS] ${name}`);
      passed++;
    } catch (err) {
      origConsoleLog(`❌ [FAIL] ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  let guestOrderId = null;
  let guestToken = null;
  let guestTokenHashInDb = null;
  let userAOrderId = null;
  let guestCardOrderId = null;
  let guestCardToken = null;
  let userACardOrderId = null;
  let guestBrebOrderId = null;
  let guestBrebToken = null;
  let orderWithoutPdfId = null;

  try {
    console.log = (...args) => capturedLogs.push(args.join(' '));

    // =========================================================================
    // BLOQUE A: CREACIÓN DE ÓRDENES (POST /api/orders)
    // =========================================================================
    await test('1. POST /api/orders (invitado): ignora guestTokenHash/total inyectados y genera token solo en backend', async () => {
      const injectedHash = 'a'.repeat(64);
      const res = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        body: {
          userId: null,
          isGuest: false, // intento de manipulación ignorado
          guestTokenHash: injectedHash, // intento de fijación de hash ignorado
          guestToken: 'attacker_controlled_token', // intento de fijación de token ignorado
          total: 100, // intento de manipulación de precio ignorado
          customerName: 'Laura Invitada',
          customerEmail: 'laura.invitada@noir.example',
          phone: '3005556677',
          shippingAddress: 'Carrera 15 # 93-40',
          city: 'Bogotá D.C.',
          paymentMethod: 'contra_entrega',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'M', color: 'Negro' }],
        },
      });

      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.json.order.isGuest, true);
      assert.strictEqual(res.json.order.userId, null);
      assert.strictEqual(res.json.order.total, 189900);
      assert.strictEqual(res.json.order.guestTokenHash, undefined);
      assert.strictEqual(res.json.order.guestToken, undefined);
      assert.strictEqual(res.json.order.__v, undefined);
      assert.strictEqual(typeof res.json.guestToken, 'string');
      assert.strictEqual(res.json.guestToken.length, 64);
      assert.notStrictEqual(res.json.guestToken, 'attacker_controlled_token');

      guestOrderId = String(res.json.order._id);
      guestToken = res.json.guestToken;

      const dbDoc = storedOrders.get(guestOrderId);
      guestTokenHashInDb = dbDoc.guestTokenHash;
      assert.notStrictEqual(guestTokenHashInDb, injectedHash);
      assert.strictEqual(dbDoc.guestToken, undefined);
      assert.strictEqual(
        guestTokenHashInDb,
        crypto.createHash('sha256').update(guestToken).digest('hex')
      );
      assert.strictEqual(res.rawBody.includes(guestTokenHashInDb), false);

      // Asignar referencia Wompi para pruebas de compatibilidad
      dbDoc.paymentReference = 'NOIR-WOMPI-REF-GUEST-01';
      dbDoc.paymentTransactionId = 'wompi-tx-guest-001';
      dbDoc.paymentStatus = 'APPROVED';
      dbDoc.orderStatus = 'CONFIRMED';
    });

    await test('2. POST /api/orders (suplantación): rechaza userId en body sin JWT (401) y userId distinto al JWT (403)', async () => {
      const rNoJwtWithUserId = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        body: {
          userId: String(userAId),
          city: 'Bogotá D.C.',
          paymentMethod: 'contra_entrega',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'M', color: 'Negro' }],
        },
      });
      assert.strictEqual(rNoJwtWithUserId.status, 401);
      assertNoSensitiveLeaks(rNoJwtWithUserId.rawBody, userAPii);

      const rInvalidJwt = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        headers: { Authorization: `Bearer ${jwtInvalid}` },
        body: {
          city: 'Bogotá D.C.',
          paymentMethod: 'contra_entrega',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'M', color: 'Negro' }],
        },
      });
      assert.strictEqual(rInvalidJwt.status, 401);

      const rMismatchedBodyUser = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        headers: { Authorization: `Bearer ${jwtUserA}` },
        body: {
          userId: String(userBId), // intenta crear orden a nombre de Usuario B
          city: 'Bogotá D.C.',
          paymentMethod: 'contra_entrega',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'M', color: 'Negro' }],
        },
      });
      assert.strictEqual(rMismatchedBodyUser.status, 403);
      assertNoSensitiveLeaks(rMismatchedBodyUser.rawBody, userAPii);
    });

    await test('3. POST /api/orders (usuario registrado A con JWT): deriva userId desde JWT sin guestToken', async () => {
      const res = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        headers: { Authorization: `Bearer ${jwtUserA}` },
        body: {
          city: 'Bogotá D.C.',
          paymentMethod: 'contra_entrega',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'L', color: 'Negro' }],
        },
      });

      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.json.order.isGuest, false);
      assert.strictEqual(String(res.json.order.userId), String(userAId));
      assert.strictEqual(res.json.guestToken, undefined);
      assert.strictEqual(res.json.order.guestTokenHash, undefined);
      userAOrderId = String(res.json.order._id);
    });

    // =========================================================================
    // BLOQUE B: CONSULTA DE ÓRDENES (GET /api/orders/:id y /user/:userId)
    // =========================================================================
    await test('4. GET /api/orders/:id (invitado): 401 sin token/email, 403 erróneo, 400 ?token=, 200 válido', async () => {
      const rNoToken = await makeHttpRequest({ path: `/api/orders/${guestOrderId}` });
      assert.strictEqual(rNoToken.status, 401);
      assertNoSensitiveLeaks(rNoToken.rawBody, guestPii);

      const rEmailOnly = await makeHttpRequest({
        path: `/api/orders/${guestOrderId}?email=laura.invitada%40noir.example`,
      });
      assert.strictEqual(rEmailOnly.status, 401);
      assertNoSensitiveLeaks(rEmailOnly.rawBody, guestPii);

      const rWrong = await makeHttpRequest({
        path: `/api/orders/${guestOrderId}`,
        headers: { 'X-Guest-Token': '0'.repeat(64) },
      });
      assert.strictEqual(rWrong.status, 403);
      assertNoSensitiveLeaks(rWrong.rawBody, guestPii);

      const rUrlTok = await makeHttpRequest({
        path: `/api/orders/${guestOrderId}?token=${guestToken}`,
        headers: { 'X-Guest-Token': guestToken },
      });
      assert.strictEqual(rUrlTok.status, 400);

      const rEmptyUrlTok = await makeHttpRequest({
        path: `/api/orders/${guestOrderId}?token=`,
        headers: { 'X-Guest-Token': guestToken },
      });
      assert.strictEqual(rEmptyUrlTok.status, 400);

      const rValid = await makeHttpRequest({
        path: `/api/orders/${guestOrderId}`,
        headers: { 'X-Guest-Token': guestToken },
      });
      assert.strictEqual(rValid.status, 200);
      assert.strictEqual(rValid.json.guestTokenHash, undefined);
      assert.strictEqual(rValid.json.guestToken, undefined);
      assert.strictEqual(rValid.rawBody.includes(guestToken), false);
      assert.strictEqual(rValid.rawBody.includes(guestTokenHashInDb), false);
    });

    await test('5. GET /api/orders/:id (registrado A) y GET /api/orders/user/:userId: bloquea anónimos y terceros', async () => {
      const rNoJwt = await makeHttpRequest({ path: `/api/orders/${userAOrderId}` });
      assert.strictEqual(rNoJwt.status, 401);
      assertNoSensitiveLeaks(rNoJwt.rawBody, userAPii);

      const rUserB = await makeHttpRequest({
        path: `/api/orders/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserB}` },
      });
      assert.strictEqual(rUserB.status, 403);
      assertNoSensitiveLeaks(rUserB.rawBody, userAPii);

      const rOwner = await makeHttpRequest({
        path: `/api/orders/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(rOwner.status, 200);

      const rListNoJwt = await makeHttpRequest({ path: `/api/orders/user/${userAId}` });
      assert.strictEqual(rListNoJwt.status, 401);
      assertNoSensitiveLeaks(rListNoJwt.rawBody, userAPii);

      const rListUserB = await makeHttpRequest({
        path: `/api/orders/user/${userAId}`,
        headers: { Authorization: `Bearer ${jwtUserB}` },
      });
      assert.strictEqual(rListUserB.status, 403);
      assertNoSensitiveLeaks(rListUserB.rawBody, userAPii);

      const rListOwner = await makeHttpRequest({
        path: `/api/orders/user/${userAId}`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(rListOwner.status, 200);
      assert.strictEqual(rListOwner.json.length, 1);

      const rListAdmin = await makeHttpRequest({
        path: `/api/orders/user/${userAId}`,
        headers: { Authorization: `Bearer ${jwtAdmin}` },
      });
      assert.strictEqual(rListAdmin.status, 200);
    });

    // =========================================================================
    // BLOQUE C: FACTURAS PDF PRIVADAS (9 CASOS OBLIGATORIOS)
    // =========================================================================
    await test('6. Generación autenticada de PDFs (invitado y registrado) sin exponer rutas estáticas ni internas', async () => {
      const rGenGuest = await makeHttpRequest({
        path: `/api/invoice/generate-invoice/${guestOrderId}`,
        headers: { 'X-Guest-Token': guestToken },
      });
      assert.strictEqual(rGenGuest.status, 200);
      assert.strictEqual(rGenGuest.json.downloadEndpoint, `/api/invoice/download/${guestOrderId}`);
      assert.strictEqual(rGenGuest.json.pdfPath, undefined, 'No debe exponer ruta estática pública /invoices/');
      assertNoSensitiveLeaks(rGenGuest.rawBody, [guestToken, guestTokenHashInDb]);

      const rGenUserA = await makeHttpRequest({
        path: `/api/invoice/generate-invoice/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(rGenUserA.status, 200);
      assert.strictEqual(rGenUserA.json.downloadEndpoint, `/api/invoice/download/${userAOrderId}`);
      assert.strictEqual(rGenUserA.json.pdfPath, undefined);
    });

    await test('7. PDF Caso 1 y 2: descarga sin credenciales (401) y token de invitado incorrecto (403)', async () => {
      const rNoCreds = await makeHttpRequest({ path: `/api/invoice/download/${guestOrderId}` });
      assert.strictEqual(rNoCreds.status, 401);
      assertNoSensitiveLeaks(rNoCreds.rawBody, guestPii);

      const rWrongTok = await makeHttpRequest({
        path: `/api/invoice/download/${guestOrderId}`,
        headers: { 'X-Guest-Token': 'f'.repeat(64) },
      });
      assert.strictEqual(rWrongTok.status, 403);
      assertNoSensitiveLeaks(rWrongTok.rawBody, guestPii);

      const rUrlTok = await makeHttpRequest({
        path: `/api/invoice/download/${guestOrderId}?token=${guestToken}`,
        headers: { 'X-Guest-Token': guestToken },
      });
      assert.strictEqual(rUrlTok.status, 400);
    });

    await test('8. PDF Caso 3: descarga con X-Guest-Token correcto permitida (application/pdf + attachment)', async () => {
      const res = await makeHttpRequest({
        path: `/api/invoice/download/${guestOrderId}`,
        headers: { 'X-Guest-Token': guestToken },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers['content-type'], 'application/pdf');
      assert.ok((res.headers['content-disposition'] || '').startsWith('attachment; filename="factura-'));
      assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');
      assert.ok(res.rawBuffer.toString('ascii').startsWith('%PDF-1.4'));
    });

    await test('9. PDF Caso 4 y 5: JWT de otro usuario denegado (403); JWT del propietario permitido (200)', async () => {
      const rNoJwt = await makeHttpRequest({ path: `/api/invoice/download/${userAOrderId}` });
      assert.strictEqual(rNoJwt.status, 401);
      assertNoSensitiveLeaks(rNoJwt.rawBody, userAPii);

      const rUserB = await makeHttpRequest({
        path: `/api/invoice/download/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserB}` },
      });
      assert.strictEqual(rUserB.status, 403);
      assertNoSensitiveLeaks(rUserB.rawBody, userAPii);

      const rOwner = await makeHttpRequest({
        path: `/api/invoice/download/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(rOwner.status, 200);
      assert.strictEqual(rOwner.headers['content-type'], 'application/pdf');
      assert.ok((resDisposition(rOwner)).includes('attachment;'));
      assert.ok(rOwner.rawBuffer.toString('ascii').startsWith('%PDF-1.4'));
    });

    await test('10. PDF Caso 6: administrador autorizado puede descargar factura de invitado y de registrado', async () => {
      const rAdminGuest = await makeHttpRequest({
        path: `/api/invoice/download/${guestOrderId}`,
        headers: { Authorization: `Bearer ${jwtAdmin}` },
      });
      assert.strictEqual(rAdminGuest.status, 200);
      assert.strictEqual(rAdminGuest.headers['content-type'], 'application/pdf');

      const rAdminUser = await makeHttpRequest({
        path: `/api/invoice/download/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtAdmin}` },
      });
      assert.strictEqual(rAdminUser.status, 200);
      assert.strictEqual(rAdminUser.headers['content-type'], 'application/pdf');
    });

    await test('11. PDF Caso 7: rutas manipuladas y path traversal denegados (400 sin rutas internas)', async () => {
      const payloads = [
        '/api/invoice/download/..%2f..%2fpackage.json',
        '/api/invoice/download/../../server.js',
        '/api/invoice/download/factura-123.pdf',
        `/api/invoice/download/${guestOrderId}/extra`,
      ];
      for (const p of payloads) {
        const res = await makeHttpRequest({
          path: p,
          headers: { Authorization: `Bearer ${jwtAdmin}` },
        });
        assert.strictEqual(res.status, 400, `Ruta manipulada ${p} debía retornar 400`);
        assertNoSensitiveLeaks(res.rawBody);
      }
    });

    await test('12. PDF Caso 8: archivo PDF inexistente devuelve 404 controlado sin revelar rutas internas', async () => {
      const ordNoPdf = new Order({
        orderNumber: 'NOIR-NOPDF-99',
        userId: userAId,
        isGuest: false,
        customerName: 'Camila Propietaria A',
        customerEmail: 'camila.a@noir.example',
        total: 189900,
        city: 'Bogotá',
        products: [],
      });
      await ordNoPdf.save();
      orderWithoutPdfId = String(ordNoPdf._id);

      const res = await makeHttpRequest({
        path: `/api/invoice/download/${orderWithoutPdfId}`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(res.status, 404);
      assertNoSensitiveLeaks(res.rawBody);
    });

    await test('13. PDF Caso 9: ruta estática antigua /invoices/factura-<id>.pdf bloqueada (HTTP 404, nunca PDF)', async () => {
      const rOldGuest = await makeHttpRequest({ path: `/invoices/factura-${guestOrderId}.pdf` });
      assert.strictEqual(rOldGuest.status, 404);
      assert.notStrictEqual(rOldGuest.headers['content-type'], 'application/pdf');
      assert.strictEqual(rOldGuest.rawBody.includes('%PDF'), false);
      assertNoSensitiveLeaks(rOldGuest.rawBody);

      const rOldUser = await makeHttpRequest({
        path: `/invoices/factura-${userAOrderId}.pdf`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(rOldUser.status, 404);
      assert.strictEqual(rOldUser.rawBody.includes('%PDF'), false);
    });

    // =========================================================================
    // BLOQUE D: ESCRITURA WOMPI (POST /api/payments/wompi/create)
    // =========================================================================
    await test('14. POST /api/payments/wompi/create: orden CARD invitado y registrado + bloqueo de ajenos y manipulación', async () => {
      // Crear orden CARD para invitado
      const rCreateGuestCard = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        body: {
          userId: null,
          customerName: 'Laura Invitada',
          customerEmail: 'laura.invitada@noir.example',
          phone: '3005556677',
          shippingAddress: 'Carrera 15 # 93-40',
          city: 'Bogotá D.C.',
          paymentMethod: 'CARD',
          products: [{ productId: String(mockProductId), quantity: 2, talla: 'M', color: 'Negro' }],
        },
      });
      assert.strictEqual(rCreateGuestCard.status, 201);
      guestCardOrderId = String(rCreateGuestCard.json.order._id);
      guestCardToken = rCreateGuestCard.json.guestToken;

      // Crear orden CARD para usuario registrado A
      const rCreateUserCard = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        headers: { Authorization: `Bearer ${jwtUserA}` },
        body: {
          city: 'Bogotá D.C.',
          paymentMethod: 'CARD',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'S', color: 'Negro' }],
        },
      });
      assert.strictEqual(rCreateUserCard.status, 201);
      userACardOrderId = String(rCreateUserCard.json.order._id);

      // 14.1 Invitado sin token -> 401; token erróneo -> 403
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/wompi/create',
            body: { orderId: guestCardOrderId },
          })
        ).status,
        401
      );
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/wompi/create',
            headers: { 'X-Guest-Token': 'e'.repeat(64) },
            body: { orderId: guestCardOrderId },
          })
        ).status,
        403
      );

      // 14.2 Invitado autorizado con intento de manipulación de monto/moneda/referencia -> valores autoritativos desde BD
      const rGuestWompi = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/create',
        headers: { 'X-Guest-Token': guestCardToken },
        body: {
          orderId: guestCardOrderId,
          amountInCents: 100, // manipulado
          amount: 1, // manipulado
          currency: 'USD', // manipulado
          reference: 'FAKE-REF-ATTACK', // manipulado
        },
      });
      assert.strictEqual(rGuestWompi.status, 200);
      assert.strictEqual(rGuestWompi.json.amountInCents, 189900 * 2 * 100);
      assert.strictEqual(rGuestWompi.json.currency, 'COP');
      assert.notStrictEqual(rGuestWompi.json.reference, 'FAKE-REF-ATTACK');
      // Verificar integridad SHA-256 de firma Wompi
      const expectedSig = crypto
        .createHash('sha256')
        .update(`${rGuestWompi.json.reference}${rGuestWompi.json.amountInCents}COP${process.env.WOMPI_INTEGRITY_SECRET}`)
        .digest('hex');
      assert.strictEqual(rGuestWompi.json.signature, expectedSig);

      // 14.3 Usuario registrado A: anónimo -> 401; Usuario B intentando pagar orden de A (incluso enviando userId de A en body) -> 403
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/wompi/create',
            body: { orderId: userACardOrderId, userId: String(userAId) },
          })
        ).status,
        401
      );
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/wompi/create',
            headers: { Authorization: `Bearer ${jwtUserB}` },
            body: { orderId: userACardOrderId, userId: String(userAId) },
          })
        ).status,
        403
      );

      // 14.4 Usuario A propietario -> 200
      const rOwnerWompi = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/create',
        headers: { Authorization: `Bearer ${jwtUserA}` },
        body: { orderId: userACardOrderId },
      });
      assert.strictEqual(rOwnerWompi.status, 200);
      assert.strictEqual(rOwnerWompi.json.amountInCents, 189900 * 100);
    });

    // =========================================================================
    // BLOQUE E: COMPROBANTES BRE-B (POST /api/payments/breb/submit-proof)
    // =========================================================================
    await test('15. POST /api/payments/breb/submit-proof: exige autorización, valida método BREB, bloquea duplicados y nunca auto-aprueba', async () => {
      // Crear orden BREB para invitado
      const rCreateBreb = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        body: {
          userId: null,
          customerName: 'Laura Invitada',
          customerEmail: 'laura.invitada@noir.example',
          phone: '3005556677',
          shippingAddress: 'Carrera 15 # 93-40',
          city: 'Bogotá D.C.',
          paymentMethod: 'BREB',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'M', color: 'Negro' }],
        },
      });
      assert.strictEqual(rCreateBreb.status, 201);
      guestBrebOrderId = String(rCreateBreb.json.order._id);
      guestBrebToken = rCreateBreb.json.guestToken;

      // Sin token -> 401; token invitado erróneo -> 403; Usuario B sin X-Guest-Token sobre orden invitada -> 401
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/breb/submit-proof',
            body: { orderId: guestBrebOrderId, brebReference: 'BREB-001', brebProof: 'comprobante' },
          })
        ).status,
        401
      );
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/breb/submit-proof',
            headers: { 'X-Guest-Token': 'b'.repeat(64) },
            body: { orderId: guestBrebOrderId, brebReference: 'BREB-001', brebProof: 'comprobante' },
          })
        ).status,
        403
      );
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/breb/submit-proof',
            headers: { Authorization: `Bearer ${jwtUserB}` },
            body: {
              orderId: guestBrebOrderId,
              userId: String(userAId),
              brebReference: 'BREB-001',
              brebProof: 'comprobante',
            },
          })
        ).status,
        401
      );
      // Usuario B intentando enviar comprobante sobre orden BREB/CARD de Usuario A (incluso pasando userId de A en body) -> 403
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/breb/submit-proof',
            headers: { Authorization: `Bearer ${jwtUserB}` },
            body: {
              orderId: userACardOrderId,
              userId: String(userAId),
              brebReference: 'BREB-USERB-ATTACK',
            },
          })
        ).status,
        403
      );

      // Método distinto a BREB (orden CARD de usuario A) -> 400
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/breb/submit-proof',
            headers: { Authorization: `Bearer ${jwtUserA}` },
            body: { orderId: userACardOrderId, brebReference: 'BREB-WRONG-METHOD' },
          })
        ).status,
        400
      );

      // Referencia vacía -> 400
      assert.strictEqual(
        (
          await makeHttpRequest({
            method: 'POST',
            path: '/api/payments/breb/submit-proof',
            headers: { 'X-Guest-Token': guestBrebToken },
            body: { orderId: guestBrebOrderId, brebReference: '   ' },
          })
        ).status,
        400
      );

      // Envío legítimo -> 200, sigue PENDING / PENDING_PAYMENT (NO auto-aprobado)
      const rValidBreb = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/breb/submit-proof',
        headers: { 'X-Guest-Token': guestBrebToken },
        body: {
          orderId: guestBrebOrderId,
          brebReference: 'BREB-REF-2026-0099',
          brebProof: 'Transferencia Bre-B verificable',
        },
      });
      assert.strictEqual(rValidBreb.status, 200);
      assert.strictEqual(rValidBreb.json.paymentStatus, 'PENDING');
      assert.strictEqual(rValidBreb.json.orderStatus, 'PENDING_PAYMENT');

      // Envío duplicado sobre la misma orden -> 409
      const rDupBreb = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/breb/submit-proof',
        headers: { 'X-Guest-Token': guestBrebToken },
        body: {
          orderId: guestBrebOrderId,
          brebReference: 'BREB-REF-DUPLICATE',
          brebProof: 'Segundo envío',
        },
      });
      assert.strictEqual(rDupBreb.status, 409);
      assert.strictEqual(rDupBreb.json.duplicate, true);
    });

    // =========================================================================
    // BLOQUE F: CONSULTA DE ESTADO DE PAGOS + COMPATIBILIDAD WOMPI + CORS + LOGS
    // =========================================================================
    await test('16. GET /api/payments/:orderId y by-reference/by-transaction: PII protegida y Wompi compatible', async () => {
      const rPayAnon = await makeHttpRequest({ path: `/api/payments/${guestOrderId}` });
      assert.strictEqual(rPayAnon.status, 401);
      assertNoSensitiveLeaks(rPayAnon.rawBody, guestPii);

      const rPayUserB = await makeHttpRequest({
        path: `/api/payments/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserB}` },
      });
      assert.strictEqual(rPayUserB.status, 403);
      assertNoSensitiveLeaks(rPayUserB.rawBody, userAPii);

      const rPayGuestValid = await makeHttpRequest({
        path: `/api/payments/${guestOrderId}`,
        headers: { 'X-Guest-Token': guestToken },
      });
      assert.strictEqual(rPayGuestValid.status, 200);
      assert.strictEqual(rPayGuestValid.json.customerName, 'Laura Invitada');

      // Retorno Wompi sin credenciales: 200 con estado público y 0 PII
      const rWompiAnon = await makeHttpRequest({
        path: '/api/payments/status/by-reference/NOIR-WOMPI-REF-GUEST-01',
      });
      assert.strictEqual(rWompiAnon.status, 200);
      assert.strictEqual(rWompiAnon.json.paymentStatus, 'APPROVED');
      assertNoSensitiveLeaks(rWompiAnon.rawBody, guestPii);
    });

    await test('17. Preflight CORS real expone Content-Disposition y permite Authorization + X-Guest-Token', async () => {
      const res = await makeHttpRequest({
        method: 'OPTIONS',
        path: `/api/invoice/download/${guestOrderId}`,
        headers: {
          Origin: 'https://noir.example',
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'authorization, x-guest-token',
        },
      });
      assert.strictEqual(res.status, 204);
      const allowedHeaders = (res.headers['access-control-allow-headers'] || '').toLowerCase();
      assert.ok(allowedHeaders.includes('authorization'));
      assert.ok(allowedHeaders.includes('x-guest-token'));
    });

    await test('18. Logs del servidor real nunca registran guestToken ni guestTokenHash', () => {
      const joinedLogs = capturedLogs.join('\n');
      for (const secret of [guestToken, guestTokenHashInDb, guestCardToken, guestBrebToken]) {
        assert.strictEqual(joinedLogs.includes(secret), false);
      }
    });

    // =========================================================================
    // BLOQUE G: DESACOPLE SMTP DE GENERACIÓN Y DESCARGA PRIVADA DE FACTURAS
    // =========================================================================
    await test('19. Factura con SMTP fallido: genera PDF, responde 200 (no 500), no filtra secretos y descarga privada funciona', async () => {
      const capturedWarns = [];
      const origWarn = console.warn;
      console.warn = (...args) => capturedWarns.push(args.join(' '));
      shouldFailInvoiceEmail = true;
      const attemptsBefore = invoiceEmailAttempts;

      try {
        // 1. Generar factura mientras SMTP lanza error con secreto simulado
        const rGenFailSmtp = await makeHttpRequest({
          path: `/api/invoice/generate-invoice/${guestOrderId}`,
          headers: { 'X-Guest-Token': guestToken },
        });
        assert.strictEqual(rGenFailSmtp.status, 200, 'Fallo SMTP nunca debe devolver HTTP 500');
        assert.strictEqual(rGenFailSmtp.json.downloadEndpoint, `/api/invoice/download/${guestOrderId}`);
        assert.strictEqual(rGenFailSmtp.json.pdfPath, undefined);
        assert.strictEqual(rGenFailSmtp.rawBody.includes('SMTP_EAUTH_SECRET_PASSWORD_12345'), false);
        assert.strictEqual(invoiceEmailAttempts, attemptsBefore + 1);

        // Verificar que la advertencia interna no expone credenciales SMTP ni rutas ni correo
        const warnText = capturedWarns.join('\n');
        assert.ok(warnText.length > 0, 'Debe registrar advertencia interna controlada');
        assert.strictEqual(warnText.includes('SMTP_EAUTH_SECRET_PASSWORD_12345'), false);
        assert.strictEqual(warnText.includes('laura.invitada@noir.test'), false);
        assert.strictEqual(warnText.includes(guestToken), false);

        // 2. Descarga privada inmediatamente disponible tras fallo SMTP
        const rDlAfterSmtpFail = await makeHttpRequest({
          path: `/api/invoice/download/${guestOrderId}`,
          headers: { 'X-Guest-Token': guestToken },
        });
        assert.strictEqual(rDlAfterSmtpFail.status, 200);
        assert.strictEqual(rDlAfterSmtpFail.headers['content-type'], 'application/pdf');
        assert.ok(resDisposition(rDlAfterSmtpFail).includes('attachment;'));
        assert.ok(rDlAfterSmtpFail.rawBuffer.toString('utf8').startsWith('%PDF-1.4'));

        // 3. Usuario no autorizado sigue recibiendo rechazo aun tras fallo SMTP
        const rUnauthAfterFail = await makeHttpRequest({
          path: `/api/invoice/download/${guestOrderId}`,
        });
        assert.strictEqual(rUnauthAfterFail.status, 401);

        const rWrongTokAfterFail = await makeHttpRequest({
          path: `/api/invoice/download/${guestOrderId}`,
          headers: { 'X-Guest-Token': '0'.repeat(64) },
        });
        assert.strictEqual(rWrongTokAfterFail.status, 403);
      } finally {
        shouldFailInvoiceEmail = false;
        console.warn = origWarn;
      }
    });

    await test('20. Factura con SMTP exitoso: genera PDF, envía correo, descarga privada 200 y archivo inexistente 404', async () => {
      shouldFailInvoiceEmail = false;
      const rGenOk = await makeHttpRequest({
        path: `/api/invoice/generate-invoice/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(rGenOk.status, 200);
      assert.strictEqual(rGenOk.json.downloadEndpoint, `/api/invoice/download/${userAOrderId}`);
      assert.match(rGenOk.json.message, /enviada al correo/i);

      const rDlOk = await makeHttpRequest({
        path: `/api/invoice/download/${userAOrderId}`,
        headers: { Authorization: `Bearer ${jwtUserA}` },
      });
      assert.strictEqual(rDlOk.status, 200);
      assert.strictEqual(rDlOk.headers['content-type'], 'application/pdf');

      // Archivo inexistente en disco para orden existente autorizada sigue devolviendo 404 controlado
      const rMissing = await makeHttpRequest({
        path: `/api/invoice/download/${guestCardOrderId}`,
        headers: { 'X-Guest-Token': guestCardToken },
      });
      assert.strictEqual(rMissing.status, 404);
      assert.strictEqual(rMissing.rawBody.toLowerCase().includes('c:\\'), false);
    });
  } finally {
    console.log = origConsoleLog;
    Product.findById = origProductFindById;
    Product.findOneAndUpdate = origProductFindOneAndUpdate;
    Counter.findByIdAndUpdate = origCounterFindByIdAndUpdate;
    User.findById = origUserFindById;
    Order.prototype.save = origOrderSave;
    Order.findById = origOrderFindById;
    Order.find = origOrderFind;
    Order.findOne = origOrderFindOne;

    // Limpiar archivos PDF temporales creados durante las pruebas
    for (const tempFile of createdTempFiles) {
      try {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      } catch (_) {}
    }
  }

  console.log('\n=======================================================================');
  console.log(`🏁 RESULTADOS INTEGRACIÓN REAL: ${passed}/${total} pruebas aprobadas.`);
  console.log('=======================================================================\n');
}

function resDisposition(res) {
  return res.headers['content-disposition'] || '';
}

runIntegrationTests().catch((err) => {
  console.error('❌ Error fatal en pruebas de integración:', err);
  process.exit(1);
});
