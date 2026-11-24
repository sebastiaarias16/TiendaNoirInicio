/**
 * NOIR FIRST ACCESS — PRUEBA REAL EN BASE DE DATOS DE STAGING (MongoDB Atlas)
 *
 * Propósito:
 * 1. Validar el ciclo completo: Registro -> Deduplicación -> Autorización -> Panel Admin -> PATCH status -> Exportación CSV.
 * 2. Operar EXCLUSIVAMENTE contra la base de datos aislada 'noir_staging' en MongoDB Atlas.
 * 3. Garantizar que la base de producción ('default') permanezca 100% intacta (0 registros).
 * 4. Limpiar completamente 'noir_staging' al finalizar.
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
console.log('🧪 NOIR FIRST ACCESS — PRUEBA REAL EN MONGODB ATLAS (STAGING)');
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
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI no configurado en backend/.env');
  }

  const STAGING_DB_NAME = 'noir_staging';
  console.log(`🔌 Conectando a MongoDB Atlas en base aislada: [${STAGING_DB_NAME}]...`);

  await mongoose.connect(process.env.MONGO_URI, {
    dbName: STAGING_DB_NAME,
  });

  const activeDbName = mongoose.connection.name;
  console.log(`🔒 Base de datos activa en conexión: [${activeDbName}]`);
  if (activeDbName !== STAGING_DB_NAME) {
    throw new Error(`ABORTANDO: La base de datos no es ${STAGING_DB_NAME}. Protegiendo datos de producción.`);
  }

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
    await VipLead.deleteMany({});
    await User.deleteMany({ email: /@staging-test\.noir\.co$/ });

    const stagingAdminUser = await User.create({
      name: 'Admin Staging Tester',
      email: 'admin@staging-test.noir.co',
      password: 'hashed_password_staging',
      role: 'admin',
    });

    const stagingRegularUser = await User.create({
      name: 'Regular Staging Tester',
      email: 'user@staging-test.noir.co',
      password: 'hashed_password_staging',
      role: 'user',
    });

    const adminToken = jwt.sign({ userId: stagingAdminUser._id }, process.env.JWT_SECRET || 'secret', {
      expiresIn: '1h',
    });
    const regularToken = jwt.sign({ userId: stagingRegularUser._id }, process.env.JWT_SECRET || 'secret', {
      expiresIn: '1h',
    });

    await VipLead.init(); // Asegurar índice único phone_1 en Atlas

    // 1. Registro inicial en Atlas staging
    const resReg = await makeRequest(
      server,
      { method: 'POST', path: '/api/vip/register' },
      {
        fullName: 'Santiago Real Staging',
        phone: '312 425 2861',
        city: 'Bogotá D.C.',
        interestedProducts: ['NO-OR-001 Oversized Tee'],
        sizes: ['NO-OR-001 Oversized Tee: M'],
        purchaseIntent: 'acceso_anticipado',
        dataProcessingConsent: true,
        marketingConsent: true,
      }
    );
    record(
      'Registro público inicial persiste BSON real en Atlas con estado 201 Created',
      resReg.status === 201 && resReg.json?.success === true && resReg.json?.updated === false,
      `Status: ${resReg.status}, body: ${resReg.body}`
    );

    // Verificar en la base de datos real
    const leadInDb = await VipLead.findOne({ phone: '+573124252861' });
    record(
      'Verificación directa en MongoDB Atlas: documento persistido con teléfono normalizado',
      leadInDb && leadInDb.fullName === 'Santiago Real Staging' && leadInDb.status === 'new',
      `Lead en BD: ${JSON.stringify(leadInDb)}`
    );

    // 2. Deduplicación por teléfono
    const resDup = await makeRequest(
      server,
      { method: 'POST', path: '/api/vip/register' },
      {
        fullName: 'Santiago Real Staging Actualizado',
        phone: '+573124252861',
        city: 'Medellín',
        interestedProducts: ["NO-OR-002M Men's Training Shorts"],
        sizes: ["NO-OR-002M Men's Training Shorts: L"],
        dataProcessingConsent: true,
        marketingConsent: true,
      }
    );
    record(
      'Deduplicación por teléfono en Atlas responde 200 OK y marca updated: true',
      resDup.status === 200 && resDup.json?.success === true && resDup.json?.updated === true,
      `Status: ${resDup.status}, body: ${resDup.body}`
    );

    const leadUpdatedInDb = await VipLead.findOne({ phone: '+573124252861' });
    record(
      'Deduplicación en Atlas unifica productos e incrementa updateHistory sin duplicar registro',
      leadUpdatedInDb &&
        leadUpdatedInDb.interestedProducts.length === 2 &&
        leadUpdatedInDb.updateHistory.length === 1 &&
        (await VipLead.countDocuments({ phone: '+573124252861' })) === 1,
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
      'Usuario con role: admin accede a /api/vip/leads con métricas de prospectos en Atlas',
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
      'PATCH /api/vip/leads/:id/status actualiza estado a contacted y almacena notas en Atlas',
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
    const hasLeadData = resCsv.body.includes('Santiago Real Staging Actualizado');
    record(
      'GET /api/vip/leads/export/csv genera archivo CSV RFC-4180 con BOM UTF-8 y datos reales',
      resCsv.status === 200 && hasBom && hasHeaders && hasLeadData,
      `Status: ${resCsv.status}, BOM: ${hasBom}`
    );

    // Limpieza integral de colecciones en staging
    console.log(`🧹 Purgando colecciones en base de datos aislada [${STAGING_DB_NAME}]...`);
    await VipLead.deleteMany({});
    await User.deleteMany({ email: /@staging-test\.noir\.co$/ });
    console.log(`✨ Colecciones de [${STAGING_DB_NAME}] purgadas satisfactoriamente.`);
  } finally {
    if (server.listening) server.close();
    await mongoose.disconnect();
  }

  // Verificación de seguridad en producción
  console.log('🔍 Verificando integridad de base de datos de producción...');
  await mongoose.connect(process.env.MONGO_URI);
  const prodDbName = mongoose.connection.name;
  const prodLeadCount = await VipLead.countDocuments({});
  console.log(`🛡️ Base de producción: [${prodDbName}], Prospectos VIP registrados: [${prodLeadCount}]`);
  await mongoose.disconnect();

  record(
    'Base de datos de producción permanece 100% limpia (0 registros de prueba)',
    prodLeadCount === 0,
    `Registros encontrados en producción: ${prodLeadCount}`
  );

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
