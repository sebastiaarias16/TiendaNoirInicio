const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { Duplex } = require('stream');

process.env.NODE_ENV = 'test';
process.env.FRONTEND_URL = '';
process.env.CORS_ALLOWED_ORIGINS = '';
process.env.JWT_SECRET = 'noir_cors_test_secret_only';

const { app, getAllowedOrigins } = require('../server');
const User = require('../models/User');
const VipLead = require('../models/VipLead');
const {
  buildVersion1_2Draft,
  getActiveLegalDocument,
  LEGAL_VERSIONS,
  verifyTextIntegrity,
} = require('../utils/legalDocumentRegistry');

const ALLOWED_ORIGIN_FIXTURE = 'https://noir.example';
const BLOCKED_ORIGIN_FIXTURE = 'https://untrusted.example';
const LOCAL_ORIGIN = 'http://localhost:3000';
const server = http.createServer(app);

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
  const client = new MockSocket();
  const serverSocket = new MockSocket(client);
  client.peer = serverSocket;
  return { client, server: serverSocket };
}

function makeRequest(options) {
  return new Promise((resolve, reject) => {
    const pair = createSocketPair();
    const chunks = [];
    server.emit('connection', pair.server);
    pair.client.on('data', (chunk) => chunks.push(chunk));
    pair.client.on('error', reject);
    pair.client.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const boundary = raw.indexOf('\r\n\r\n');
      if (boundary < 0) return reject(new Error('Respuesta HTTP incompleta.'));
      const head = raw.slice(0, boundary);
      const body = raw.slice(boundary + 4);
      const headers = {};
      for (const line of head.split('\r\n').slice(1)) {
        const colon = line.indexOf(':');
        if (colon > -1) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
      }
      let json = null;
      try { json = JSON.parse(body); } catch (_) {}
      resolve({ status: Number(head.split('\r\n')[0].split(' ')[1]), headers, body, json });
    });
    let request = (options.method || 'GET') + ' ' + (options.path || '/') +
      ' HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n';
    for (const [name, value] of Object.entries(options.headers || {})) request += name + ': ' + value + '\r\n';
    pair.client.write(request + '\r\n');
  });
}

async function withEnvironment(values, fn) {
  const names = ['NODE_ENV', 'FRONTEND_URL', 'CORS_ALLOWED_ORIGINS'];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  try {
    await fn();
  } finally {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log('✅ [PASS] ' + name);
  } catch (error) {
    results.push(false);
    console.error('❌ [FAIL] ' + name + ': ' + error.message);
  }
}

async function run() {
  const originalFindById = User.findById;
  const originalCountDocuments = VipLead.countDocuments;
  const originalFind = VipLead.find;
  const originalAggregate = VipLead.aggregate;
  const users = {
    'noir-test-user': { _id: 'noir-test-user', role: 'user' },
    'noir-test-admin': { _id: 'noir-test-admin', role: 'admin' },
  };

  User.findById = async (id) => users[String(id)] || null;
  VipLead.countDocuments = async () => 0;
  VipLead.find = () => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => [] }) }) }) });
  VipLead.aggregate = async () => [];

  const regularToken = jwt.sign({ userId: 'noir-test-user' }, process.env.JWT_SECRET);
  const adminToken = jwt.sign({ userId: 'noir-test-admin' }, process.env.JWT_SECRET);
  const productionEnv = {
    NODE_ENV: 'production',
    FRONTEND_URL: ALLOWED_ORIGIN_FIXTURE,
    CORS_ALLOWED_ORIGINS: '',
  };

  try {
    await test('Origen no autorizado: HTTP 403 en la app real', async () => {
      await withEnvironment(productionEnv, async () => {
        const r = await makeRequest({ path: '/', headers: { Origin: BLOCKED_ORIGIN_FIXTURE } });
        assert.strictEqual(r.status, 403);
        assert.ok(r.json.error.includes('CORS_BLOCKED'));
      });
    });
    await test('Ruta administrativa sin Origin ni token: HTTP 401', async () => {
      await withEnvironment(productionEnv, async () => {
        const r = await makeRequest({ path: '/api/vip/leads' });
        assert.strictEqual(r.status, 401);
      });
    });
    await test('Token válido sin permisos admin y sin Origin: HTTP 403', async () => {
      await withEnvironment(productionEnv, async () => {
        const r = await makeRequest({
          path: '/api/vip/leads',
          headers: { Authorization: 'Bearer ' + regularToken },
        });
        assert.strictEqual(r.status, 403);
      });
    });
    await test('Token administrativo válido sin Origin: acceso permitido', async () => {
      await withEnvironment(productionEnv, async () => {
        const r = await makeRequest({
          path: '/api/vip/leads',
          headers: { Authorization: 'Bearer ' + adminToken },
        });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.json.total, 0);
      });
    });
    await test('Origen autorizado: ruta real accesible y CORS exacto', async () => {
      await withEnvironment(productionEnv, async () => {
        const r = await makeRequest({
          path: '/api/vip/leads',
          headers: {
            Origin: ALLOWED_ORIGIN_FIXTURE,
            Authorization: 'Bearer ' + adminToken,
          },
        });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.headers['access-control-allow-origin'], ALLOWED_ORIGIN_FIXTURE);
        assert.deepStrictEqual(getAllowedOrigins(), [ALLOWED_ORIGIN_FIXTURE]);
      });
    });
    await test('NODE_ENV=test no permite localhost automáticamente', async () => {
      await withEnvironment({
        NODE_ENV: 'test',
        FRONTEND_URL: '',
        CORS_ALLOWED_ORIGINS: '',
      }, async () => {
        const r = await makeRequest({ path: '/', headers: { Origin: LOCAL_ORIGIN } });
        assert.strictEqual(r.status, 403);
        assert.deepStrictEqual(getAllowedOrigins(), []);
      });
    });
    await test('NODE_ENV=development habilita localhost solo para desarrollo', async () => {
      await withEnvironment({
        NODE_ENV: 'development',
        FRONTEND_URL: '',
        CORS_ALLOWED_ORIGINS: '',
      }, async () => {
        const r = await makeRequest({ path: '/', headers: { Origin: LOCAL_ORIGIN } });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.headers['access-control-allow-origin'], LOCAL_ORIGIN);
      });
    });
    await test('Preflight autorizado mantiene métodos/cabeceras y no habilita credenciales', async () => {
      await withEnvironment(productionEnv, async () => {
        const r = await makeRequest({
          method: 'OPTIONS',
          path: '/api/vip/leads',
          headers: {
            Origin: ALLOWED_ORIGIN_FIXTURE,
            'Access-Control-Request-Method': 'GET',
            'Access-Control-Request-Headers': 'authorization,content-type',
          },
        });
        assert.strictEqual(r.status, 204);
        assert.ok(r.headers['access-control-allow-methods'].includes('GET'));
        assert.ok(r.headers['access-control-allow-headers'].toLowerCase().includes('authorization'));
        assert.strictEqual(r.headers['access-control-allow-credentials'], undefined);
      });
    });
    await test('El borrador 1.2 no altera ni activa 1.0/1.1', async () => {
      const before = {
        v10: [LEGAL_VERSIONS['1.0'].status, LEGAL_VERSIONS['1.0'].policySha256],
        v11: [
          LEGAL_VERSIONS['1.1'].status,
          LEGAL_VERSIONS['1.1'].policySha256,
          LEGAL_VERSIONS['1.1'].privacyNoticeSha256,
        ],
      };
      const draft = buildVersion1_2Draft(LEGAL_VERSIONS['1.1'].notificationAddress, {
        effectiveDate: new Date('2026-12-01T00:00:00Z'),
      });
      const active = await getActiveLegalDocument();
      assert.strictEqual(draft.version, '1.2');
      assert.strictEqual(draft.status, 'draft');
      assert.strictEqual(draft.publishedAt, null);
      assert.strictEqual(draft.isImmutable, true);
      assert.ok(verifyTextIntegrity(draft.policyText, draft.policySha256));
      assert.ok(verifyTextIntegrity(draft.privacyNoticeText, draft.privacyNoticeSha256));
      assert.strictEqual(active.version, '1.1');
      assert.strictEqual(active.status, 'active');
      assert.strictEqual(LEGAL_VERSIONS['1.2'], undefined);
      assert.deepStrictEqual({
        v10: [LEGAL_VERSIONS['1.0'].status, LEGAL_VERSIONS['1.0'].policySha256],
        v11: [
          LEGAL_VERSIONS['1.1'].status,
          LEGAL_VERSIONS['1.1'].policySha256,
          LEGAL_VERSIONS['1.1'].privacyNoticeSha256,
        ],
      }, before);
    });
  } finally {
    User.findById = originalFindById;
    VipLead.countDocuments = originalCountDocuments;
    VipLead.find = originalFind;
    VipLead.aggregate = originalAggregate;
  }

  const failed = results.filter((result) => !result).length;
  console.log('RESULTADO CORS: ' + (results.length - failed) + '/' + results.length + ' aprobadas.');
  if (failed) process.exitCode = 1;
}

run().catch((error) => {
  console.error('Fallo inesperado de suite CORS: ' + error.message);
  process.exitCode = 1;
});
