/**
 * NOIR FIRST ACCESS — PRUEBA INTEGRADA EN BASE DEDICADA DE PRUEBAS
 *
 * Propósito:
 * 1. Validar el ciclo completo: Registro -> Deduplicación -> Autorización -> Panel Admin -> PATCH status -> Exportación CSV.
 * 2. Operar solo contra URI y base de pruebas dedicadas, con nombre noir_staging_test.
 * 3. Todas las operaciones quedan limitadas a una base de pruebas dedicada y validada.
 * 4. Limpiar solo los registros identificados por este test.
 */

const path = require('path');
require(path.resolve(__dirname, '../node_modules/dotenv')).config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require(path.resolve(__dirname, '../node_modules/mongoose'));
const express = require(path.resolve(__dirname, '../node_modules/express'));
const http = require('http');
const jwt = require(path.resolve(__dirname, '../node_modules/jsonwebtoken'));
const { Duplex } = require('stream');

const VipLead = require('../models/VipLead');
const User = require('../models/User');
const vipRoutes = require('../routes/vipRoutes');

console.log('🧪 ========================================================');
console.log('🧪 NOIR FIRST ACCESS — PRUEBA EN BASE DEDICADA DE PRUEBAS');
console.log('🧪 ========================================================');

// Helper para socket duplex en memoria para peticiones HTTP
function createSocketPair() {
  class MockSocket extends Duplex {
    constructor(peer) {
      super();
      this.peer = peer;
      this.remoteAddress = '127.0.0.1';
      this.remotePort = 12345;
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
  const s1 = new MockSocket();
  const s2 = new MockSocket(s1);
  s1.peer = s2;
  return { client: s1, server: s2 };
}

function makeRequest(server, options, postData) {
  return new Promise((resolve) => {
    const pair = createSocketPair();
    server.emit('connection', pair.server);

    const chunks = [];
    pair.client.on('data', (chunk) => chunks.push(chunk));

    pair.client.on('end', () => {
      const fullBuffer = Buffer.concat(chunks);
      const rawData = fullBuffer.toString('utf8');
      const headerEndIndex = rawData.indexOf('\r\n\r\n');
      if (headerEndIndex === -1) {
        return resolve({ status: 500, headers: {}, body: rawData, json: null });
      }
      const headerPart = rawData.slice(0, headerEndIndex);
      let bodyPart = rawData.slice(headerEndIndex + 4);

      const headerLines = headerPart.split('\r\n');
      const statusLine = headerLines[0];
      const statusCode = parseInt(statusLine.split(' ')[1], 10);
      const headers = {};
      for (let i = 1; i < headerLines.length; i++) {
        const colonIdx = headerLines[i].indexOf(':');
        if (colonIdx !== -1) {
          headers[headerLines[i].slice(0, colonIdx).trim().toLowerCase()] = headerLines[i].slice(colonIdx + 1).trim();
        }
      }

      if (headers['transfer-encoding'] === 'chunked') {
        let dechunked = '';
        let rem = bodyPart;
        while (rem.length > 0) {
          const lineEnd = rem.indexOf('\r\n');
          if (lineEnd === -1) break;
          const chunkSize = parseInt(rem.slice(0, lineEnd), 16);
          if (isNaN(chunkSize) || chunkSize === 0) break;
          dechunked += rem.slice(lineEnd + 2, lineEnd + 2 + chunkSize);
          rem = rem.slice(lineEnd + 2 + chunkSize + 2);
        }
        bodyPart = dechunked;
      }

      let json = null;
      try {
        json = JSON.parse(bodyPart);
      } catch (_) {}

      resolve({ status: statusCode, headers, body: bodyPart, json });
    });

    const method = options.method || 'GET';
    const reqPath = options.path || '/';
    let headersStr = `${method} ${reqPath} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n`;

    const headers = options.headers || {};
    let content = '';
    if (postData) {
      content = typeof postData === 'string' ? postData : JSON.stringify(postData);
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      headers['Content-Length'] = Buffer.byteLength(content);
    }
    for (const [k, v] of Object.entries(headers)) {
      headersStr += `${k}: ${v}\r\n`;
    }
    headersStr += '\r\n';

    pair.client.write(headersStr);
    if (content) pair.client.write(content);
  });
}

async function runStagingSuite() {
  const STAGING_DB_NAME = 'noir_staging_test';
  const stagingUri = process.env.NOIR_STAGING_TEST_MONGO_URI;
  if (!stagingUri || process.env.NOIR_STAGING_TEST_DB_NAME !== STAGING_DB_NAME) {
    console.log('⏭️ SKIP stagingFlow: requiere NOIR_STAGING_TEST_MONGO_URI y NOIR_STAGING_TEST_DB_NAME=noir_staging_test.');
    return;
  }
  const productionUri = process.env.MONGO_URI;
  const uriHost = (uri) => { try { return new URL(uri).hostname.toLowerCase(); } catch { return null; } };
  if (!productionUri || !uriHost(stagingUri) || uriHost(stagingUri) === uriHost(productionUri)) {
    throw new Error('ABORTANDO: URI de pruebas ausente, inválida o alojada en el mismo servidor que MONGO_URI.');
  }
  console.log(`🔌 Conectando a la base aislada: [${STAGING_DB_NAME}]...`);

  await mongoose.connect(stagingUri, {
    dbName: STAGING_DB_NAME,
  });

  const activeDbName = mongoose.connection.name;
  console.log(`🔒 Base de datos activa en conexión: [${activeDbName}]`);
  if (activeDbName !== STAGING_DB_NAME) {
    await mongoose.disconnect();
    throw new Error(`ABORTANDO: La base de datos no es ${STAGING_DB_NAME}. Protegiendo datos de producción.`);
  }

  const testPhone = `+57${'3' + Math.floor(100000000 + Math.random() * 899999999)}`;
  const testEmails = ['admin@staging.test.invalid', 'user@staging.test.invalid'];

  // Configurar servidor Express
  const app = express();
  app.use(express.json());
  app.use('/api/vip', vipRoutes);
  const server = http.createServer(app);

  let passed = 0;
  let total = 0;
  function record(name, ok, detail) {
    total++;
    if (ok) {
      console.log(`✅ [PASS] ${total}. ${name}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${total}. ${name}: ${detail}`);
    }
  }

  try {
    // 0. Preparar colección y usuarios en staging
    await VipLead.deleteMany({ phone: testPhone });
    await User.deleteMany({ email: { $in: testEmails } });

    const stagingAdminUser = await User.create({
      name: 'Admin Staging Tester',
      email: 'admin@staging.test.invalid',
      password: 'hashed_password_staging',
      role: 'admin',
    });

    const stagingRegularUser = await User.create({
      name: 'Regular Staging Tester',
      email: 'user@staging.test.invalid',
      password: 'hashed_password_staging',
      role: 'user',
    });

    const adminToken = jwt.sign({ userId: stagingAdminUser._id }, process.env.JWT_SECRET || 'secret', {
      expiresIn: '1h',
    });
    const regularToken = jwt.sign({ userId: stagingRegularUser._id }, process.env.JWT_SECRET || 'secret', {
      expiresIn: '1h',
    });

    await VipLead.init(); // Asegurar índice único phone_1 en MongoDB

    // 1. Registro inicial en la base de pruebas
    const resReg = await makeRequest(
      server,
      { method: 'POST', path: '/api/vip/register' },
      {
        fullName: 'NOIR Staging Test',
        phone: testPhone.slice(3),
        city: 'Bogotá D.C.',
        interestedProducts: ['NO-OR-001 Oversized Tee'],
        sizes: ['NO-OR-001 Oversized Tee: M'],
        purchaseIntent: 'acceso_anticipado',
        dataProcessingConsent: true,
        marketingConsent: true,
      }
    );
    record(
      'Registro público inicial persiste el documento de prueba con estado 201 Created',
      resReg.status === 201 && resReg.json?.success === true && resReg.json?.updated === false,
      `Status: ${resReg.status}, body: ${resReg.body}`
    );

    // Verificar en la base de datos real
    const leadInDb = await VipLead.findOne({ phone: testPhone });
    record(
      'Verificación directa en la base de pruebas: documento de prueba persistido con teléfono normalizado',
      leadInDb && leadInDb.fullName === 'NOIR Staging Test' && leadInDb.status === 'new',
      `Lead en BD: ${JSON.stringify(leadInDb)}`
    );

    // 2. Deduplicación por teléfono
    const resDup = await makeRequest(
      server,
      { method: 'POST', path: '/api/vip/register' },
      {
        fullName: 'NOIR Staging Test Updated',
        phone: testPhone,
        city: 'Medellín',
        interestedProducts: ["NO-OR-002M Men's Training Shorts"],
        sizes: ["NO-OR-002M Men's Training Shorts: L"],
        dataProcessingConsent: true,
        marketingConsent: true,
      }
    );
    record(
      'Deduplicación por teléfono en la base de pruebas responde 200 OK y marca updated: true',
      resDup.status === 200 && resDup.json?.success === true && resDup.json?.updated === true,
      `Status: ${resDup.status}, body: ${resDup.body}`
    );

    const leadUpdatedInDb = await VipLead.findOne({ phone: testPhone });
    record(
      'Deduplicación en la base de pruebas unifica productos e incrementa updateHistory sin duplicar registro',
      leadUpdatedInDb &&
        leadUpdatedInDb.interestedProducts.length === 2 &&
        leadUpdatedInDb.updateHistory.length === 1 &&
        (await VipLead.countDocuments({ phone: testPhone })) === 1,
      `Historial: ${leadUpdatedInDb?.updateHistory?.length}`
    );

    // 3. Usuario regular recibe 403 Forbidden
    const resForbidden = await makeRequest(server, {
      method: 'GET',
      path: '/api/vip/leads',
      headers: { Authorization: `Bearer ${regularToken}` },
    });
    record(
      'Usuario autenticado con role: user recibe rechazo estricto 403 Forbidden',
      resForbidden.status === 403,
      `Status: ${resForbidden.status}`
    );

    // 4. Usuario administrador accede a panel con 200 OK y métricas
    const resAdmin = await makeRequest(server, {
      method: 'GET',
      path: '/api/vip/leads',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    record(
      'Usuario con role: admin accede a /api/vip/leads con métricas de prospectos en la base de pruebas',
      resAdmin.status === 200 && resAdmin.json?.leads?.length === 1 && resAdmin.json?.total === 1,
      `Status: ${resAdmin.status}, leads: ${resAdmin.json?.leads?.length}, total: ${resAdmin.json?.total}`
    );

    // 5. Cambio de estado a contacted con notas vía PATCH
    const leadId = leadUpdatedInDb._id.toString();
    const resPatch = await makeRequest(
      server,
      {
        method: 'PATCH',
        path: `/api/vip/leads/${leadId}/status`,
        headers: { Authorization: `Bearer ${adminToken}` },
      },
      {
        status: 'contacted',
        notes: 'Contactado vía WhatsApp para confirmar preferencia de talla M',
      }
    );
    record(
      'PATCH /api/vip/leads/:id/status actualiza estado a contacted y almacena notas en la base de pruebas',
      resPatch.status === 200 && resPatch.json?.lead?.status === 'contacted',
      `Status: ${resPatch.status}, body: ${resPatch.body}`
    );

    // 6. Exportación CSV con BOM UTF-8
    const resCsv = await makeRequest(server, {
      method: 'GET',
      path: '/api/vip/leads/export/csv',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const hasBom = resCsv.body.charCodeAt(0) === 0xfeff;
    const hasHeaders = resCsv.body.includes('Nombre Completo') && resCsv.body.includes('Teléfono');
    const hasLeadData = resCsv.body.includes('NOIR Staging Test Updated');
    record(
      'GET /api/vip/leads/export/csv genera archivo CSV RFC-4180 con BOM UTF-8 y datos de prueba',
      resCsv.status === 200 && hasBom && hasHeaders && hasLeadData,
      `Status: ${resCsv.status}, BOM: ${hasBom}`
    );

    // Limpieza integral de colecciones en staging
    console.log(`🧹 Purgando colecciones en base de datos aislada [${STAGING_DB_NAME}]...`);
    await VipLead.deleteMany({ phone: testPhone });
    await User.deleteMany({ email: { $in: testEmails } });
    console.log(`✨ Colecciones de [${STAGING_DB_NAME}] purgadas satisfactoriamente.`);
  } finally {
    if (server.listening) server.close();
    await mongoose.disconnect();
  }

  console.log('========================================================');
  console.log(`🏁 RESULTADOS STAGING SUITE: ${passed}/${total} pruebas pasaron exitosamente.`);
  console.log('========================================================');
  if (passed !== total) process.exit(1);
  process.exit(0);
}

runStagingSuite().catch((err) => {
  console.error('Fatal staging error:', err);
  process.exit(1);
});
