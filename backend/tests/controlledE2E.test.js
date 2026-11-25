const assert = require('assert');
const express = require('express');
const http = require('http');
const jwt = require('jsonwebtoken');
const legalRegistry = require('../utils/legalDocumentRegistry');

process.env.JWT_SECRET = 'controlled_e2e_jwt_secret_test';
process.env.ADMIN_EMAIL = 'admin@test.invalid';

console.log('🧪 ========================================================');
console.log('🧪 NOIR FIRST ACCESS — PRUEBA CONTROLADA E2E ENDPOINTS');
console.log('🧪 ========================================================');

// Simulación de base de datos en memoria para prueba controlada aislada
const inMemoryVipLeads = [];
const inMemoryUsers = [
  { _id: 'user_regular_1', email: 'regular@test.invalid', role: 'user' },
  { _id: 'user_admin_1', email: 'admin@test.invalid', role: 'admin' },
];

// Mock de Mongoose Model
const MockVipLead = function (data) {
  this._id = 'lead_' + Math.random().toString(36).substr(2, 9);
  Object.assign(this, data);
  this.updateHistory = data.updateHistory || [];
  this.createdAt = new Date();
  this.updatedAt = new Date();
};

MockVipLead.prototype.save = async function () {
  const existingIdx = inMemoryVipLeads.findIndex((l) => l.phone === this.phone && l._id !== this._id);
  if (existingIdx !== -1) {
    const err = new Error('E11000 duplicate key error');
    err.code = 11000;
    throw err;
  }
  const myIdx = inMemoryVipLeads.findIndex((l) => l._id === this._id);
  if (myIdx !== -1) {
    inMemoryVipLeads[myIdx] = this;
  } else {
    inMemoryVipLeads.push(this);
  }
  return this;
};

MockVipLead.findOne = async function (filter) {
  const lead = inMemoryVipLeads.find((l) => l.phone === filter.phone);
  if (!lead) return null;
  // Devolver instancia con método save
  const instance = new MockVipLead(lead);
  instance._id = lead._id;
  return instance;
};

MockVipLead.findById = async function (id) {
  const lead = inMemoryVipLeads.find((l) => l._id === id);
  if (!lead) return null;
  const instance = new MockVipLead(lead);
  instance._id = lead._id;
  return instance;
};

MockVipLead.countDocuments = async function () {
  return inMemoryVipLeads.length;
};

MockVipLead.find = function () {
  return {
    sort: () => ({
      skip: () => ({
        limit: () => ({
          lean: async () => inMemoryVipLeads,
        }),
      }),
      lean: async () => inMemoryVipLeads,
    }),
  };
};

MockVipLead.aggregate = async function () {
  const counts = {};
  inMemoryVipLeads.forEach((l) => {
    counts[l.status || 'new'] = (counts[l.status || 'new'] || 0) + 1;
  });
  return Object.keys(counts).map((k) => ({ _id: k, count: counts[k] }));
};

const MockUser = {
  findById: async function (id) {
    return inMemoryUsers.find((u) => u._id === id) || null;
  },
};

// Reemplazar temporalmente dependencias en caché de require
const proxyquire = (modulePath, stubs) => {
  const resolved = require.resolve(modulePath);
  const original = require.cache[resolved];
  delete require.cache[resolved];

  // Inyectar mocks
  for (const [key, stub] of Object.entries(stubs)) {
    const stubResolved = require.resolve(key);
    require.cache[stubResolved] = { exports: stub };
  }

  const moduleExports = require(modulePath);

  // Restaurar
  delete require.cache[resolved];
  if (original) require.cache[resolved] = original;

  return moduleExports;
};

// Instanciar rutas con mocks aislados
const vipRoutes = proxyquire('../routes/vipRoutes', {
  '../models/VipLead': MockVipLead,
  '../models/User': MockUser,
  mongoose: { connection: { readyState: 1 } },
  '../utils/legalDocumentRegistry': {
    ...legalRegistry,
    getActiveLegalDocument: async () => legalRegistry.getActiveLegalVersion(),
    computeIpHmac: () => 'a'.repeat(64),
  },
});

// Configurar Express App
const app = express();
app.use(express.json());
app.use('/api/vip', vipRoutes);

const { Duplex } = require('stream');

// Helper para peticiones HTTP nativas en memoria (sin sockets TCP de red)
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
    pair.client.on('data', (chunk) => {
      chunks.push(chunk);
    });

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
          const k = headerLines[i].slice(0, colonIdx).trim().toLowerCase();
          const v = headerLines[i].slice(colonIdx + 1).trim();
          headers[k] = v;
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

      resolve({
        status: statusCode,
        headers,
        body: bodyPart,
        json,
      });
    });

    const method = options.method || 'GET';
    const path = options.path || '/';
    let headersStr = `${method} ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n`;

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
    if (content) {
      pair.client.write(content);
    }
  });
}

async function runE2E() {
  inMemoryVipLeads.length = 0;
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
    // 1. Registro VIP nuevo (201 Created)
    const resReg = await makeRequest(server, { method: 'POST', path: '/api/vip/register' }, {
      fullName: 'NOIR E2E Test Lead',
      phone: '300 000 0000',
      city: 'Bogotá',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      sizes: ['NO-OR-001 Oversized Tee: M'],
      dataProcessingConsent: true,
      marketingConsent: true,
    });
    record(
      'POST /api/vip/register nuevo usuario responde 201 y confirma reserva',
      resReg.status === 201 && resReg.json?.success === true && resReg.json?.updated === false,
      `Status ${resReg.status}, body: ${resReg.body}`
    );

    // 2. Registro VIP duplicado (mismo teléfono -> 200 OK con updated: true)
    const resDup = await makeRequest(server, { method: 'POST', path: '/api/vip/register' }, {
      fullName: 'NOIR E2E Updated Lead',
      phone: '+573000000000',
      city: 'Medellín',
      interestedProducts: ["NO-OR-002M Men's Training Shorts"],
      sizes: ["NO-OR-002M Men's Training Shorts: L"],
      dataProcessingConsent: true,
      marketingConsent: true,
    });
    record(
      'POST /api/vip/register con teléfono existente responde 200 OK y actualiza preferencias',
      resDup.status === 200 && resDup.json?.success === true && resDup.json?.updated === true,
      `Status ${resDup.status}, body: ${resDup.body}`
    );

    // 3. Validación: Teléfono inválido responde 400
    const resBadPhone = await makeRequest(server, { method: 'POST', path: '/api/vip/register' }, {
      fullName: 'Prueba Falla',
      phone: '12345',
      city: 'Cali',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      dataProcessingConsent: true,
    });
    record(
      'POST /api/vip/register con teléfono inválido responde 400 Bad Request',
      resBadPhone.status === 400 && resBadPhone.json?.error.includes('teléfono celular colombiano'),
      `Status ${resBadPhone.status}`
    );

    // 4. Validación: Falta consentimiento responde 400
    const resNoConsent = await makeRequest(server, { method: 'POST', path: '/api/vip/register' }, {
      fullName: 'Prueba Falla',
      phone: '3000000001',
      city: 'Cali',
      interestedProducts: ['NO-OR-001 Oversized Tee'],
      dataProcessingConsent: false,
    });
    record(
      'POST /api/vip/register sin consentimiento Habeas Data responde 400 Bad Request',
      resNoConsent.status === 400 && resNoConsent.json?.error.includes('Ley 1581'),
      `Status ${resNoConsent.status}`
    );

    // 5. Seguridad: GET /api/vip/leads sin token responde 401
    const resNoToken = await makeRequest(server, { method: 'GET', path: '/api/vip/leads' });
    record(
      'GET /api/vip/leads sin autenticación responde 401 Unauthorized',
      resNoToken.status === 401,
      `Status ${resNoToken.status}`
    );

    // Generar tokens JWT
    const regularToken = jwt.sign({ userId: 'user_regular_1' }, process.env.JWT_SECRET);
    const adminToken = jwt.sign({ userId: 'user_admin_1' }, process.env.JWT_SECRET);

    // 6. Seguridad: GET /api/vip/leads con usuario regular responde 403 Forbidden
    const resForbidden = await makeRequest(server, {
      method: 'GET',
      path: '/api/vip/leads',
      headers: { Authorization: `Bearer ${regularToken}` },
    });
    record(
      'GET /api/vip/leads con rol user regular responde 403 Forbidden',
      resForbidden.status === 403 && resForbidden.json?.error.includes('administrador'),
      `Status ${resForbidden.status}, body: ${resForbidden.body}`
    );

    // 7. Acceso Admin: GET /api/vip/leads con token admin responde 200 con prospectos
    const resAdminLeads = await makeRequest(server, {
      method: 'GET',
      path: '/api/vip/leads',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    record(
      'GET /api/vip/leads con rol admin responde 200 OK con listado de prospectos y contadores',
      resAdminLeads.status === 200 && resAdminLeads.json?.leads?.length > 0,
      `Status ${resAdminLeads.status}, total leads: ${resAdminLeads.json?.total}`
    );

    const targetLeadId = resAdminLeads.json?.leads[0]?._id;

    // 8. Actualizar estado: PATCH /api/vip/leads/:id/status con token admin
    const resPatch = await makeRequest(server, {
      method: 'PATCH',
      path: `/api/vip/leads/${targetLeadId}/status`,
      headers: { Authorization: `Bearer ${adminToken}` },
    }, {
      status: 'contacted',
      note: 'Contacto inicial realizado en auditoría controlada',
    });
    record(
      'PATCH /api/vip/leads/:id/status actualiza estado a contacted y registra nota',
      resPatch.status === 200 && resPatch.json?.lead?.status === 'contacted',
      `Status ${resPatch.status}, body: ${resPatch.body}`
    );

    // 9. Exportar CSV: GET /api/vip/leads/export/csv con token admin
    const resCsv = await makeRequest(server, {
      method: 'GET',
      path: '/api/vip/leads/export/csv',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const hasBom = resCsv.body.charCodeAt(0) === 0xFEFF;
    const hasHeaders = resCsv.body.includes('Nombre Completo') && resCsv.body.includes('Teléfono');
    record(
      'GET /api/vip/leads/export/csv genera archivo CSV RFC-4180 con BOM UTF-8',
      resCsv.status === 200 && hasBom && hasHeaders,
      `Status ${resCsv.status}, BOM presente: ${hasBom}`
    );
  } finally {
    if (server.listening) server.close();
  }

  console.log('========================================================');
  console.log(`🏁 RESULTADOS CONTROLADOS E2E: ${passed}/${total} pruebas pasaron exitosamente.`);
  console.log('========================================================');
  if (passed !== total) process.exit(1);
  process.exit(0);
}

runE2E().catch((err) => {
  console.error('Fatal E2E error:', err);
  process.exit(1);
});
