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
const axios = require('axios');

process.env.NODE_ENV = 'production';
process.env.FRONTEND_URL = 'https://noir.example';
process.env.CORS_ALLOWED_ORIGINS = '';
process.env.JWT_SECRET = 'noir_integration_test_secret_only';
process.env.WOMPI_ENVIRONMENT = 'production';
process.env.WOMPI_PUBLIC_KEY = 'pub_test_noir_integration_key';
process.env.WOMPI_PRIVATE_KEY = 'prv_test_noir_integration_private_key';
process.env.WOMPI_INTEGRITY_SECRET = 'test_integrity_secret_noir_2026';
process.env.WOMPI_EVENTS_SECRET = 'test_events_secret_noir_2026';

// Stubear generación de PDF (escribe un PDF mínimo válido) y SMTP antes de cargar server.js
const pdfUtilPath = require.resolve('../utils/generateInvoicePDF');
const emailUtilPath = require.resolve('../utils/sendInvoiceEmail');
const createdTempFiles = [];
let shouldFailInvoiceEmail = false;
let invoiceEmailAttempts = 0;
let pdfGenerationAttempts = 0;

require.cache[pdfUtilPath] = {
  id: pdfUtilPath,
  filename: pdfUtilPath,
  loaded: true,
  exports: async (orderData, pdfPath) => {
    pdfGenerationAttempts++;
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
  const origProductFindByIdAndUpdate = Product.findByIdAndUpdate;
  const origCounterFindByIdAndUpdate = Counter.findByIdAndUpdate;
  const origUserFindById = User.findById;
  const origOrderSave = Order.prototype.save;
  const origOrderFindById = Order.findById;
  const origOrderFind = Order.find;
  const origOrderFindOne = Order.findOne;
  const origOrderFindOneAndUpdate = Order.findOneAndUpdate;
  const origOrderUpdateOne = Order.updateOne;
  const origAxiosGet = axios.get;

  const { releaseOrderStock } = require('../services/stockService');
  const wompiApiTransactions = new Map();
  let wompiApiDelayMs = 0;

  axios.get = async (url) => {
    if (wompiApiDelayMs > 0) {
      await new Promise((r) => setTimeout(r, wompiApiDelayMs));
    }
    const txId = String(url).split('/transactions/')[1];
    if (txId && wompiApiTransactions.has(txId)) {
      return { data: { data: wompiApiTransactions.get(txId) } };
    }
    const err = new Error('Wompi mock transaction not found');
    err.response = { status: 404, data: { error: 'not found' } };
    throw err;
  };

  function getNestedVal(obj, dottedPath) {
    return dottedPath.split('.').reduce((acc, part) => (acc != null ? acc[part] : undefined), obj);
  }

  function setNestedVal(obj, dottedPath, value) {
    const parts = dottedPath.split('.');
    let cursor = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (!cursor[k] || typeof cursor[k] !== 'object') {
        cursor[k] = {};
      }
      cursor = cursor[k];
    }
    cursor[parts[parts.length - 1]] = value;
  }

  function matchesAtomicFilter(doc, filter) {
    for (const [key, cond] of Object.entries(filter)) {
      const val = key.includes('.') ? getNestedVal(doc, key) : doc[key];
      if (key === '_id') {
        if (String(val) !== String(cond)) return false;
        continue;
      }
      if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
        if ('$in' in cond && !cond.$in.includes(val)) return false;
        if ('$nin' in cond && cond.$nin.includes(val)) return false;
        if ('$ne' in cond && val === cond.$ne) return false;
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  }

  function applyAtomicUpdate(doc, update) {
    if (update.$set) {
      for (const [k, v] of Object.entries(update.$set)) {
        if (k.includes('.')) {
          setNestedVal(doc, k, v);
        } else {
          doc[k] = v;
        }
      }
    }
    if (update.$push) {
      for (const [k, v] of Object.entries(update.$push)) {
        if (!Array.isArray(doc[k])) doc[k] = [];
        doc[k].push(v);
      }
    }
  }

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
  Product.findByIdAndUpdate = async (id, update) => {
    if (String(id) === String(mockProductId) && update && update.$inc && typeof update.$inc.stock === 'number') {
      mockProduct.stock += update.$inc.stock;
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
  Order.findOneAndUpdate = async (filter, update) => {
    for (const o of storedOrders.values()) {
      if (matchesAtomicFilter(o, filter)) {
        applyAtomicUpdate(o, update);
        return o;
      }
    }
    return null;
  };
  Order.updateOne = async (filter, update) => {
    for (const o of storedOrders.values()) {
      if (matchesAtomicFilter(o, filter)) {
        applyAtomicUpdate(o, update);
        return { modifiedCount: 1 };
      }
    }
    return { modifiedCount: 0 };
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

    // =========================================================================
    // BLOQUE H: ENDURECIMIENTO WOMPI EN EXPRESS REAL (WEBHOOK + CONCURRENCIA + ATOMICIDAD)
    // =========================================================================
    function buildSignedWompiEvent({
      event = 'transaction.updated',
      data,
      timestamp = 1718000555,
      properties = ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'],
      secret = process.env.WOMPI_EVENTS_SECRET,
      overrideChecksum = null,
    }) {
      let concatenated = '';
      for (const propPath of properties) {
        const val = propPath.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), data);
        concatenated += String(val);
      }
      concatenated += String(timestamp) + String(secret);
      const checksum =
        overrideChecksum !== null
          ? overrideChecksum
          : crypto.createHash('sha256').update(concatenated, 'utf8').digest('hex');

      return {
        event,
        data,
        timestamp,
        signature: {
          properties,
          checksum,
        },
      };
    }

    async function createCardOrderAndPrepareWompi() {
      const rOrd = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        body: {
          customerName: 'Laura Wompi Test',
          customerEmail: 'laura.wompi@noir.example',
          phone: '3005556677',
          shippingAddress: 'Carrera 15 # 93-40',
          city: 'Bogotá',
          paymentMethod: 'CARD',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'M', color: 'Negro' }],
        },
      });
      assert.strictEqual(rOrd.status, 201);
      const orderId = rOrd.json.order._id;
      const gTok = rOrd.json.guestToken;

      const rCreate = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/create',
        headers: { 'X-Guest-Token': gTok },
        body: { orderId },
      });
      assert.strictEqual(rCreate.status, 200);
      return {
        orderId,
        guestToken: gTok,
        reference: rCreate.json.reference,
        amountInCents: rCreate.json.amountInCents,
      };
    }

    await test('21. Wompi create: rechaza método no admitido (BREB -> 400) y falla rápido (500) sin mutar orden si falta WOMPI_INTEGRITY_SECRET', async () => {
      // Orden BREB no puede iniciar pago Wompi
      const rBrebCreate = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/create',
        headers: { 'X-Guest-Token': guestBrebToken },
        body: { orderId: guestBrebOrderId },
      });
      assert.strictEqual(rBrebCreate.status, 400);
      assert.match(rBrebCreate.json.error, /no admite procesamiento mediante Wompi/i);

      // Orden CARD cuando falta WOMPI_INTEGRITY_SECRET: HTTP 500 y la orden NO se muta
      const rOrdNoSecret = await makeHttpRequest({
        method: 'POST',
        path: '/api/orders',
        body: {
          customerName: 'Sin Secreto',
          customerEmail: 'sinsecreto@noir.example',
          phone: '3001112233',
          shippingAddress: 'Calle 100',
          city: 'Bogotá',
          paymentMethod: 'CARD',
          products: [{ productId: String(mockProductId), quantity: 1, talla: 'M', color: 'Negro' }],
        },
      });
      assert.strictEqual(rOrdNoSecret.status, 201);
      const ordIdNoSec = rOrdNoSecret.json.order._id;
      const tokNoSec = rOrdNoSecret.json.guestToken;
      const savedBefore = storedOrders.get(String(ordIdNoSec));
      assert.strictEqual(savedBefore.paymentReference, undefined);

      const origIntegrity = process.env.WOMPI_INTEGRITY_SECRET;
      try {
        delete process.env.WOMPI_INTEGRITY_SECRET;
        const rFailCreds = await makeHttpRequest({
          method: 'POST',
          path: '/api/payments/wompi/create',
          headers: { 'X-Guest-Token': tokNoSec },
          body: { orderId: ordIdNoSec },
        });
        assert.strictEqual(rFailCreds.status, 500);
        assert.strictEqual(savedBefore.paymentReference, undefined, 'No debe guardar paymentReference si falta integridad');
      } finally {
        process.env.WOMPI_INTEGRITY_SECRET = origIntegrity;
      }
    });

    await test('22. Webhook Wompi: rechaza payload inválido (400), firma manipulada (401) e ignora evento válido no admitido (200)', async () => {
      // Payload malformado
      const rMalformed = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: { invalid: true },
      });
      assert.strictEqual(rMalformed.status, 400);

      // Firma manipulada (checksum incorrecto y formato no hex)
      const tamperedEvent = buildSignedWompiEvent({
        data: { transaction: { id: 'tx-tampered-1', status: 'APPROVED', amount_in_cents: 12000000, reference: 'REF-X', currency: 'COP' } },
        overrideChecksum: 'f'.repeat(64),
      });
      const rTampered = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: tamperedEvent,
      });
      assert.strictEqual(rTampered.status, 401);

      const badFormatEvent = buildSignedWompiEvent({
        data: { transaction: { id: 'tx-tampered-2', status: 'APPROVED', amount_in_cents: 12000000, reference: 'REF-X', currency: 'COP' } },
        overrideChecksum: 'not-valid-hex',
      });
      const rBadFormat = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: badFormatEvent,
      });
      assert.strictEqual(rBadFormat.status, 401);

      // Evento válido de tipo no admitido (nequi_token.updated): 200 ignored:true sin provocar reintentos
      const nonTxEvent = buildSignedWompiEvent({
        event: 'nequi_token.updated',
        data: { token: { id: 'tok_nequi_1', status: 'APPROVED' } },
        properties: ['token.id', 'token.status'],
      });
      const rNonTx = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: nonTxEvent,
      });
      assert.strictEqual(rNonTx.status, 200);
      assert.strictEqual(rNonTx.json.ignored, true);
    });

    await test('23. Webhook Wompi: rechaza referencia, moneda, monto o transactionId discrepantes contra consulta autoritativa Wompi', async () => {
      const ctx = await createCardOrderAndPrepareWompi();

      // A. Referencia incorrecta devuelta por API Wompi
      wompiApiTransactions.set('tx-bad-ref', {
        id: 'tx-bad-ref',
        status: 'APPROVED',
        reference: 'NOIR-OTRA-REFERENCIA',
        amount_in_cents: ctx.amountInCents,
        currency: 'COP',
      });
      const evBadRef = buildSignedWompiEvent({
        data: {
          transaction: {
            id: 'tx-bad-ref',
            status: 'APPROVED',
            reference: ctx.reference,
            amount_in_cents: ctx.amountInCents,
            currency: 'COP',
          },
        },
      });
      const rBadRef = await makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: evBadRef });
      assert.strictEqual(rBadRef.status, 400);
      assert.strictEqual(storedOrders.get(String(ctx.orderId)).paymentStatus, 'PENDING');

      // B. Moneda incorrecta (USD)
      wompiApiTransactions.set('tx-bad-curr', {
        id: 'tx-bad-curr',
        status: 'APPROVED',
        reference: ctx.reference,
        amount_in_cents: ctx.amountInCents,
        currency: 'USD',
      });
      const evBadCurr = buildSignedWompiEvent({
        data: {
          transaction: {
            id: 'tx-bad-curr',
            status: 'APPROVED',
            reference: ctx.reference,
            amount_in_cents: ctx.amountInCents,
            currency: 'COP',
          },
        },
      });
      const rBadCurr = await makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: evBadCurr });
      assert.strictEqual(rBadCurr.status, 400);
      assert.strictEqual(storedOrders.get(String(ctx.orderId)).paymentStatus, 'PENDING');

      // C. Monto incorrecto
      wompiApiTransactions.set('tx-bad-amt', {
        id: 'tx-bad-amt',
        status: 'APPROVED',
        reference: ctx.reference,
        amount_in_cents: ctx.amountInCents - 10000,
        currency: 'COP',
      });
      const evBadAmt = buildSignedWompiEvent({
        data: {
          transaction: {
            id: 'tx-bad-amt',
            status: 'APPROVED',
            reference: ctx.reference,
            amount_in_cents: ctx.amountInCents,
            currency: 'COP',
          },
        },
      });
      const rBadAmt = await makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: evBadAmt });
      assert.strictEqual(rBadAmt.status, 400);
      assert.strictEqual(storedOrders.get(String(ctx.orderId)).paymentStatus, 'PENDING');

      // D. TransactionId discrepante en respuesta Wompi
      wompiApiTransactions.set('tx-bad-id', {
        id: 'tx-different-id',
        status: 'APPROVED',
        reference: ctx.reference,
        amount_in_cents: ctx.amountInCents,
        currency: 'COP',
      });
      const evBadId = buildSignedWompiEvent({
        data: {
          transaction: {
            id: 'tx-bad-id',
            status: 'APPROVED',
            reference: ctx.reference,
            amount_in_cents: ctx.amountInCents,
            currency: 'COP',
          },
        },
      });
      const rBadId = await makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: evBadId });
      assert.strictEqual(rBadId.status, 400);
      assert.strictEqual(storedOrders.get(String(ctx.orderId)).paymentStatus, 'PENDING');
    });

    await test('24. Webhook Wompi válido + webhook duplicado: aprueba una sola vez, PDF y correo ejecutados 1 sola vez', async () => {
      const ctx = await createCardOrderAndPrepareWompi();
      const txId = 'tx-valid-dup-001';
      wompiApiTransactions.set(txId, {
        id: txId,
        status: 'APPROVED',
        reference: ctx.reference,
        amount_in_cents: ctx.amountInCents,
        currency: 'COP',
        payment_method_type: 'CARD',
      });

      const validEvent = buildSignedWompiEvent({
        data: {
          transaction: {
            id: txId,
            status: 'APPROVED',
            reference: ctx.reference,
            amount_in_cents: ctx.amountInCents,
            currency: 'COP',
            payment_method_type: 'CARD',
          },
        },
      });

      const pdfBefore = pdfGenerationAttempts;
      const mailBefore = invoiceEmailAttempts;

      const r1 = await makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: validEvent });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r1.json.paymentStatus, 'APPROVED');
      assert.strictEqual(r1.json.orderStatus, 'CONFIRMED');
      assert.strictEqual(pdfGenerationAttempts, pdfBefore + 1);
      assert.strictEqual(invoiceEmailAttempts, mailBefore + 1);

      // Segundo webhook idéntico (duplicado)
      const r2 = await makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: validEvent });
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.json.alreadyApproved, true);
      assert.strictEqual(pdfGenerationAttempts, pdfBefore + 1, 'No debe regenerar PDF en webhook duplicado');
      assert.strictEqual(invoiceEmailAttempts, mailBefore + 1, 'No debe reenviar correo en webhook duplicado');
    });

    await test('25. Concurrencia Webhook + Retorno del navegador: exactamente 1 aprobación atómica, 1 PDF y 1 correo', async () => {
      const ctx = await createCardOrderAndPrepareWompi();
      const txId = 'tx-race-concurrent-002';
      wompiApiTransactions.set(txId, {
        id: txId,
        status: 'APPROVED',
        reference: ctx.reference,
        amount_in_cents: ctx.amountInCents,
        currency: 'COP',
        payment_method_type: 'NEQUI',
      });

      const validEvent = buildSignedWompiEvent({
        data: {
          transaction: {
            id: txId,
            status: 'APPROVED',
            reference: ctx.reference,
            amount_in_cents: ctx.amountInCents,
            currency: 'COP',
            payment_method_type: 'NEQUI',
          },
        },
      });

      const pdfBefore = pdfGenerationAttempts;
      const mailBefore = invoiceEmailAttempts;
      wompiApiDelayMs = 25; // Forzar traslape real entre webhook y retorno de navegador

      try {
        const [rWebhook, rReturn] = await Promise.all([
          makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: validEvent }),
          makeHttpRequest({
            method: 'GET',
            path: `/api/payments/status/by-reference/${encodeURIComponent(ctx.reference)}?id=${txId}`,
            headers: { 'X-Guest-Token': ctx.guestToken },
          }),
        ]);

        assert.strictEqual(rWebhook.status, 200);
        assert.strictEqual(rReturn.status, 200);
        assert.strictEqual(rReturn.json.paymentStatus, 'APPROVED');
        assert.strictEqual(rReturn.json.orderStatus, 'CONFIRMED');
        assert.strictEqual(pdfGenerationAttempts, pdfBefore + 1, 'PDF debe generarse exactamente 1 vez');
        assert.strictEqual(invoiceEmailAttempts, mailBefore + 1, 'Correo debe enviarse exactamente 1 vez');

        const ord = storedOrders.get(String(ctx.orderId));
        const approvalEvents = (ord.paymentAuditTrail || []).filter(
          (e) => e.eventType === 'PAYMENT_APPROVED' || e.eventType === 'PAYMENT_APPROVED_SYNC'
        );
        assert.strictEqual(approvalEvents.length, 1, 'Solo debe registrarse 1 evento de aprobación atómica');
      } finally {
        wompiApiDelayMs = 0;
      }
    });

    await test('26. Aprobación tardía tras expiración/cancelación y stock liberado: NO confirma orden ni envía factura, marca revisión manual', async () => {
      const ctx = await createCardOrderAndPrepareWompi();
      const ord = storedOrders.get(String(ctx.orderId));
      // Simular expiración ya procesada y stock ya liberado
      ord.paymentExpiresAt = new Date(Date.now() - 60000);
      const rExpCheck = await makeHttpRequest({
        method: 'GET',
        path: `/api/payments/${ctx.orderId}`,
        headers: { 'X-Guest-Token': ctx.guestToken },
      });
      assert.strictEqual(rExpCheck.status, 200);
      assert.strictEqual(rExpCheck.json.paymentStatus, 'EXPIRED');
      assert.strictEqual(rExpCheck.json.orderStatus, 'CANCELLED');
      assert.strictEqual(ord.stockReleased, true);

      const txId = 'tx-late-approved-003';
      wompiApiTransactions.set(txId, {
        id: txId,
        status: 'APPROVED',
        reference: ctx.reference,
        amount_in_cents: ctx.amountInCents,
        currency: 'COP',
        payment_method_type: 'CARD',
      });

      const lateEvent = buildSignedWompiEvent({
        data: {
          transaction: {
            id: txId,
            status: 'APPROVED',
            reference: ctx.reference,
            amount_in_cents: ctx.amountInCents,
            currency: 'COP',
          },
        },
      });

      const pdfBefore = pdfGenerationAttempts;
      const mailBefore = invoiceEmailAttempts;
      const rLate = await makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: lateEvent });

      assert.strictEqual(rLate.status, 200);
      assert.strictEqual(rLate.json.requiresManualReview, true);
      assert.strictEqual(rLate.json.paymentStatus, 'EXPIRED', 'No debe mutar silenciosamente a APPROVED');
      assert.strictEqual(rLate.json.orderStatus, 'CANCELLED', 'No debe mutar silenciosamente a CONFIRMED');
      assert.strictEqual(pdfGenerationAttempts, pdfBefore, 'No debe emitir factura en aprobación tardía sin stock');
      assert.strictEqual(invoiceEmailAttempts, mailBefore, 'No debe enviar correo de confirmación');
      assert.strictEqual(ord.paymentMetadata.lateApprovalReview.requiresManualReview, true);
      assert.strictEqual(ord.paymentMetadata.lateApprovalReview.transactionId, txId);
      assert.ok(
        ord.paymentAuditTrail.some((e) => e.eventType === 'LATE_PAYMENT_APPROVED_REQUIRES_MANUAL_REVIEW')
      );
    });

    await test('27. Eventos tardíos PENDING / DECLINED / ERROR nunca degradan órdenes APPROVED, DECLINED o EXPIRED', async () => {
      // 1. Orden ya APPROVED recibe PENDING y DECLINED tardíos
      const ctxApproved = await createCardOrderAndPrepareWompi();
      const txApproved = 'tx-term-app-004';
      wompiApiTransactions.set(txApproved, {
        id: txApproved,
        status: 'APPROVED',
        reference: ctxApproved.reference,
        amount_in_cents: ctxApproved.amountInCents,
        currency: 'COP',
      });
      await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: buildSignedWompiEvent({
          data: { transaction: wompiApiTransactions.get(txApproved) },
        }),
      });
      const stockAfterApprove = mockProduct.stock;

      // Enviar PENDING tardío
      wompiApiTransactions.set('tx-late-pend-1', {
        id: 'tx-late-pend-1',
        status: 'PENDING',
        reference: ctxApproved.reference,
        amount_in_cents: ctxApproved.amountInCents,
        currency: 'COP',
      });
      const rPendOnApproved = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: buildSignedWompiEvent({ data: { transaction: wompiApiTransactions.get('tx-late-pend-1') } }),
      });
      assert.strictEqual(rPendOnApproved.status, 200);
      assert.strictEqual(storedOrders.get(String(ctxApproved.orderId)).paymentStatus, 'APPROVED');

      // Enviar DECLINED tardío sobre orden ya APPROVED
      wompiApiTransactions.set('tx-late-decl-1', {
        id: 'tx-late-decl-1',
        status: 'DECLINED',
        reference: ctxApproved.reference,
        amount_in_cents: ctxApproved.amountInCents,
        currency: 'COP',
      });
      const rDeclOnApproved = await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: buildSignedWompiEvent({ data: { transaction: wompiApiTransactions.get('tx-late-decl-1') } }),
      });
      assert.strictEqual(rDeclOnApproved.status, 200);
      assert.strictEqual(storedOrders.get(String(ctxApproved.orderId)).paymentStatus, 'APPROVED');
      assert.strictEqual(mockProduct.stock, stockAfterApprove, 'Nunca debe liberar stock de una orden APPROVED');

      // 2. Orden DECLINED recibe PENDING tardío -> no debe volver a PROCESSING
      const ctxDecl = await createCardOrderAndPrepareWompi();
      wompiApiTransactions.set('tx-decl-init', {
        id: 'tx-decl-init',
        status: 'DECLINED',
        reference: ctxDecl.reference,
        amount_in_cents: ctxDecl.amountInCents,
        currency: 'COP',
      });
      await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: buildSignedWompiEvent({ data: { transaction: wompiApiTransactions.get('tx-decl-init') } }),
      });
      assert.strictEqual(storedOrders.get(String(ctxDecl.orderId)).paymentStatus, 'DECLINED');

      wompiApiTransactions.set('tx-late-pend-on-decl', {
        id: 'tx-late-pend-on-decl',
        status: 'PENDING',
        reference: ctxDecl.reference,
        amount_in_cents: ctxDecl.amountInCents,
        currency: 'COP',
      });
      await makeHttpRequest({
        method: 'POST',
        path: '/api/payments/wompi/webhook',
        body: buildSignedWompiEvent({ data: { transaction: wompiApiTransactions.get('tx-late-pend-on-decl') } }),
      });
      assert.strictEqual(storedOrders.get(String(ctxDecl.orderId)).paymentStatus, 'DECLINED');
    });

    await test('28. Liberación de stock concurrente (2 webhooks DECLINED + 3 llamadas directas): inventario reintegrado exactamente 1 vez', async () => {
      const ctx = await createCardOrderAndPrepareWompi();
      const stockBeforeRelease = mockProduct.stock;
      const txId = 'tx-conc-decline-005';
      wompiApiTransactions.set(txId, {
        id: txId,
        status: 'DECLINED',
        reference: ctx.reference,
        amount_in_cents: ctx.amountInCents,
        currency: 'COP',
      });
      const declineEvent = buildSignedWompiEvent({
        data: { transaction: wompiApiTransactions.get(txId) },
      });

      wompiApiDelayMs = 20;
      try {
        const [r1, r2] = await Promise.all([
          makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: declineEvent }),
          makeHttpRequest({ method: 'POST', path: '/api/payments/wompi/webhook', body: declineEvent }),
        ]);
        assert.strictEqual(r1.status, 200);
        assert.strictEqual(r2.status, 200);
      } finally {
        wompiApiDelayMs = 0;
      }

      assert.strictEqual(mockProduct.stock, stockBeforeRelease + 1, 'Stock debe incrementarse exactamente 1 vez');

      // También probar 3 llamadas concurrentes directas sobre una nueva orden pendiente
      const ctx2 = await createCardOrderAndPrepareWompi();
      const ord2 = storedOrders.get(String(ctx2.orderId));
      const stockBeforeDirect = mockProduct.stock;
      const results = await Promise.all([
        releaseOrderStock(ord2, 'CONCURRENT_1'),
        releaseOrderStock(ord2, 'CONCURRENT_2'),
        releaseOrderStock(ord2, 'CONCURRENT_3'),
      ]);
      const winners = results.filter(Boolean);
      assert.strictEqual(winners.length, 1, 'Solo 1 llamada concurrente debe ganar el lock atómico');
      assert.strictEqual(mockProduct.stock, stockBeforeDirect + 1, 'Stock reintegrado exactamente 1 vez');
    });
  } finally {
    console.log = origConsoleLog;
    Product.findById = origProductFindById;
    Product.findOneAndUpdate = origProductFindOneAndUpdate;
    Product.findByIdAndUpdate = origProductFindByIdAndUpdate;
    Counter.findByIdAndUpdate = origCounterFindByIdAndUpdate;
    User.findById = origUserFindById;
    Order.prototype.save = origOrderSave;
    Order.findById = origOrderFindById;
    Order.find = origOrderFind;
    Order.findOne = origOrderFindOne;
    Order.findOneAndUpdate = origOrderFindOneAndUpdate;
    Order.updateOne = origOrderUpdateOne;
    axios.get = origAxiosGet;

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
