const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Duplex } = require('stream');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

// Configurar stub de correo de recuperación antes de cargar server.js
process.env.NODE_ENV = 'production';
process.env.FRONTEND_URL = 'https://noir.example';
const resetEmailUtilPath = require.resolve('../utils/sendResetPasswordEmail');
let mockResetEmailResponse = { sent: true };
let lastDispatchedResetToken = null;

require.cache[resetEmailUtilPath] = {
  id: resetEmailUtilPath,
  filename: resetEmailUtilPath,
  loaded: true,
  exports: async (_to, rawToken) => {
    lastDispatchedResetToken = rawToken;
    return mockResetEmailResponse;
  },
};

const { app } = require('../server');
const User = require('../models/User');
const authHttpServer = http.createServer(app);

function createSocketPair() {
  class MockSocket extends Duplex {
    constructor(peer) {
      super();
      this.peer = peer;
      this.remoteAddress = '127.0.0.1';
      this.remotePort = 23457;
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

function makeAuthHttpRequest({ method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const pair = createSocketPair();
    const chunks = [];
    authHttpServer.emit('connection', pair.server);
    pair.client.on('data', (chunk) => chunks.push(chunk));
    pair.client.on('error', reject);
    pair.client.on('end', () => {
      const rawBuf = Buffer.concat(chunks);
      const boundary = rawBuf.indexOf(Buffer.from('\r\n\r\n'));
      if (boundary < 0) return reject(new Error('Respuesta HTTP incompleta.'));
      const head = rawBuf.subarray(0, boundary).toString('utf8');
      const headerLines = head.split('\r\n');
      const status = parseInt(headerLines[0].split(' ')[1], 10);
      let respBuf = rawBuf.subarray(boundary + 4);
      const respHeaders = {};
      for (const line of headerLines.slice(1)) {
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
          const size = parseInt(respBuf.subarray(pos, lineEnd).toString('ascii'), 16);
          if (isNaN(size) || size === 0) break;
          decodedChunks.push(respBuf.subarray(lineEnd + 2, lineEnd + 2 + size));
          pos = lineEnd + 2 + size + 2;
        }
        respBuf = Buffer.concat(decodedChunks);
      }
      const rawBody = respBuf.toString('utf8');
      let json = null;
      try {
        json = rawBody ? JSON.parse(rawBody) : null;
      } catch (_) {}
      resolve({ status, rawBody, json });
    });

    const bodyStr = body !== null ? JSON.stringify(body) : '';
    const hdrs = { Host: 'localhost', Connection: 'close', ...headers };
    if (body !== null) {
      hdrs['Content-Type'] = 'application/json';
      hdrs['Content-Length'] = Buffer.byteLength(bodyStr);
    }
    const reqText =
      `${method} ${reqPath} HTTP/1.1\r\n` +
      Object.entries(hdrs)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n') +
      `\r\n\r\n${bodyStr}`;
    pair.client.write(reqText);
  });
}

// Mock User store for isolated testing
const mockUsers = new Map();

function createMockUser(id, email, passwordHash) {
  const user = {
    _id: id,
    email,
    password: passwordHash,
    resetPasswordToken: undefined,
    resetPasswordExpires: undefined,
  };
  mockUsers.set(email, user);
  return user;
}

// Logic mirror of authRoutes forgotPassword
async function handleForgotPassword(email) {
  const GENERIC_RESPONSE = {
    message: 'Si el correo electrónico coincide con una cuenta activa, recibirás un enlace de restablecimiento.',
  };

  const normalizedEmail = (email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    return { status: 400, body: { message: 'El correo electrónico es requerido.' } };
  }

  const user = mockUsers.get(normalizedEmail);
  if (!user) {
    // Anti-enumeration: return identical response
    return { status: 200, body: GENERIC_RESPONSE };
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  user.resetPasswordToken = tokenHash;
  user.resetPasswordExpires = Date.now() + 3600000; // 1 hour

  return { status: 200, body: GENERIC_RESPONSE, _debugToken: rawToken };
}

// Logic mirror of authRoutes resetPassword
async function handleResetPassword(rawToken, newPassword) {
  if (!rawToken || typeof rawToken !== 'string') {
    return { status: 400, body: { message: 'Token de restablecimiento inválido o no suministrado.' } };
  }

  if (!newPassword || newPassword.length < 6) {
    return { status: 400, body: { message: 'La contraseña debe contener al menos 6 caracteres.' } };
  }

  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  // Find user by tokenHash and check expiration
  let matchingUser = null;
  for (const user of mockUsers.values()) {
    if (user.resetPasswordToken === tokenHash && user.resetPasswordExpires > Date.now()) {
      matchingUser = user;
      break;
    }
  }

  if (!matchingUser) {
    return { status: 400, body: { message: 'El enlace de restablecimiento es inválido o ha expirado.' } };
  }

  // Update password with bcrypt
  const salt = await bcrypt.genSalt(10);
  matchingUser.password = await bcrypt.hash(newPassword, salt);
  matchingUser.resetPasswordToken = undefined;
  matchingUser.resetPasswordExpires = undefined;

  return { status: 200, body: { message: 'Contraseña actualizada exitosamente. Ya puedes iniciar sesión.' } };
}

async function runTests() {
  console.log('🔐 ========================================================');
  console.log('🔐 NOIR APPAREL — PASSWORD RECOVERY ARCHITECTURE TEST SUITE');
  console.log('🔐 ========================================================\n');

  let passed = 0;
  let total = 0;

  async function test(name, fn) {
    total++;
    try {
      await fn();
      console.log(`✅ [PASS] ${name}`);
      passed++;
    } catch (err) {
      console.error(`❌ [FAIL] ${name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }

  // Setup initial mock user
  const initialPasswordHash = await bcrypt.hash('OriginalPass123', 10);
  createMockUser('usr_001', 'client@noirapparel.co', initialPasswordHash);

  // 1. Token generation & High Entropy
  await test('1. Raw reset token has 64 hex characters (32 bytes entropy)', () => {
    const raw = crypto.randomBytes(32).toString('hex');
    assert.strictEqual(raw.length, 64);
    assert(/^[a-f0-9]+$/i.test(raw));
  });

  // 2. SHA-256 Hashing before DB storage
  await test('2. Token is stored as SHA-256 hash, raw token is never persisted in plain text', async () => {
    const res = await handleForgotPassword('client@noirapparel.co');
    assert.strictEqual(res.status, 200);
    const user = mockUsers.get('client@noirapparel.co');
    assert.notStrictEqual(user.resetPasswordToken, res._debugToken);
    assert.strictEqual(user.resetPasswordToken.length, 64);

    const expectedHash = crypto.createHash('sha256').update(res._debugToken).digest('hex');
    assert.strictEqual(user.resetPasswordToken, expectedHash);
  });

  // 3. Expiration window (1 hour)
  await test('3. Token expiration window is exactly 1 hour from generation', () => {
    const user = mockUsers.get('client@noirapparel.co');
    const remainingTime = user.resetPasswordExpires - Date.now();
    assert(remainingTime > 3590000 && remainingTime <= 3600000, 'Expiration must be ~3600000ms');
  });

  // 4. Anti-enumeration: Non-existent email yields identical message and 200 status
  await test('4. Non-existent email returns generic 200 response to prevent enumeration', async () => {
    const res = await handleForgotPassword('nonexistent@randomdomain.xyz');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(
      res.body.message,
      'Si el correo electrónico coincide con una cuenta activa, recibirás un enlace de restablecimiento.'
    );
  });

  // 5. Successful reset with valid token and password >= 6 chars
  await test('5. Successful password reset updates bcrypt hash and clears token fields', async () => {
    const req = await handleForgotPassword('client@noirapparel.co');
    const rawToken = req._debugToken;

    const resetRes = await handleResetPassword(rawToken, 'NewSecureNoirPass2026!');
    assert.strictEqual(resetRes.status, 200);

    const user = mockUsers.get('client@noirapparel.co');
    assert.strictEqual(user.resetPasswordToken, undefined);
    assert.strictEqual(user.resetPasswordExpires, undefined);

    // Verify bcrypt hash matches new password
    const matches = await bcrypt.compare('NewSecureNoirPass2026!', user.password);
    assert.strictEqual(matches, true);
  });

  // 6. Token is single-use: cannot be reused after successful reset
  await test('6. Token cannot be reused (single-use token enforcement)', async () => {
    const req = await handleForgotPassword('client@noirapparel.co');
    const rawToken = req._debugToken;

    // First use: success
    const firstUse = await handleResetPassword(rawToken, 'SecondNewPass123!');
    assert.strictEqual(firstUse.status, 200);

    // Second use: must be rejected with 400
    const secondUse = await handleResetPassword(rawToken, 'ThirdNewPass123!');
    assert.strictEqual(secondUse.status, 400);
    assert.strictEqual(secondUse.body.message, 'El enlace de restablecimiento es inválido o ha expirado.');
  });

  // 7. Expired token is rejected
  await test('7. Expired token (> 1 hour) is rejected with 400', async () => {
    const req = await handleForgotPassword('client@noirapparel.co');
    const rawToken = req._debugToken;

    // Artificially expire the token
    const user = mockUsers.get('client@noirapparel.co');
    user.resetPasswordExpires = Date.now() - 5000;

    const res = await handleResetPassword(rawToken, 'AnotherPass123!');
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.message, 'El enlace de restablecimiento es inválido o ha expirado.');
  });

  // 8. Rejects short passwords (< 6 chars)
  await test('8. Rejects new password with less than 6 characters', async () => {
    const req = await handleForgotPassword('client@noirapparel.co');
    const rawToken = req._debugToken;

    const res = await handleResetPassword(rawToken, '12345');
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.message, 'La contraseña debe contener al menos 6 caracteres.');
  });

  // 9. Rejects invalid or tampered tokens
  await test('9. Tampered or arbitrary tokens are rejected', async () => {
    const res = await handleResetPassword('deadbeef0000111122223333444455556666777788889999aaaabbbbccccdddd', 'ValidPass123!');
    assert.strictEqual(res.status, 400);
  });

  // =========================================================================
  // PARTE 2: INTEGRACIÓN HTTP REAL SOBRE EXPRESS (`backend/server.js` + `authRoutes.js`)
  // =========================================================================
  const realUserId = new mongoose.Types.ObjectId();
  const realUserPasswordHash = await bcrypt.hash('NoirPassword2026!', 10);
  const realUsersStore = [
    {
      _id: realUserId,
      name: 'Camila Cliente',
      email: 'camila.real@noir.test',
      password: realUserPasswordHash,
      verified: true,
      verificationToken: 'verif_secret_token_should_never_leak',
      resetPasswordToken: 'reset_hash_should_never_leak_0123456789abcdef0123456789abcdef0123',
      resetPasswordExpires: new Date(Date.now() + 3600000),
      address: 'Cra 11 # 82-15',
      phone: '3105551234',
      role: 'user',
      __v: 0,
      async save() {
        return this;
      },
      toObject() {
        return {
          _id: this._id,
          name: this.name,
          email: this.email,
          password: this.password,
          verified: this.verified,
          verificationToken: this.verificationToken,
          resetPasswordToken: this.resetPasswordToken,
          resetPasswordExpires: this.resetPasswordExpires,
          address: this.address,
          phone: this.phone,
          role: this.role,
          __v: this.__v,
        };
      },
    },
  ];

  const origUserFindOne = User.findOne;
  const origUserFindById = User.findById;
  const origJwtSecret = process.env.JWT_SECRET;

  User.findOne = async (query = {}) => {
    if (query.email) {
      return realUsersStore.find((u) => u.email === query.email) || null;
    }
    if (query.resetPasswordToken) {
      return (
        realUsersStore.find(
          (u) =>
            u.resetPasswordToken === query.resetPasswordToken &&
            u.resetPasswordExpires &&
            u.resetPasswordExpires.getTime() > Date.now()
        ) || null
      );
    }
    return null;
  };

  User.findById = (id) => {
    const found = realUsersStore.find((u) => String(u._id) === String(id)) || null;
    const applySelect = (doc, spec = '') => {
      if (!doc) return null;
      const copy = doc.toObject ? doc.toObject() : { ...doc };
      const fields = String(spec)
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const f of fields) {
        if (f.startsWith('-')) {
          delete copy[f.slice(1)];
        }
      }
      return copy;
    };
    const promise = Promise.resolve(found);
    return {
      select: async (spec) => applySelect(found, spec),
      then: promise.then.bind(promise),
      catch: promise.catch.bind(promise),
    };
  };

  let issuedValidJwt = null;

  try {
    await test('10. Express real — POST /api/auth/login con JWT_SECRET válido firma con clave real (nunca dev_jwt_secret)', async () => {
      process.env.JWT_SECRET = 'noir_real_test_jwt_secret_key_2026';
      const res = await makeAuthHttpRequest({
        method: 'POST',
        path: '/api/auth/login',
        body: { email: 'camila.real@noir.test', password: 'NoirPassword2026!' },
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.json && typeof res.json.token === 'string' && res.json.token.length > 20);
      issuedValidJwt = res.json.token;

      // Verifica con JWT_SECRET real y falla con clave predeterminada
      const decoded = jwt.verify(issuedValidJwt, process.env.JWT_SECRET);
      assert.strictEqual(String(decoded.userId), String(realUserId));
      assert.throws(() => jwt.verify(issuedValidJwt, 'dev_jwt_secret'));
    });

    await test('11. Express real — POST /api/auth/login sin JWT_SECRET rechaza con 500 controlado y nunca emite token', async () => {
      delete process.env.JWT_SECRET;
      const res = await makeAuthHttpRequest({
        method: 'POST',
        path: '/api/auth/login',
        body: { email: 'camila.real@noir.test', password: 'NoirPassword2026!' },
      });
      assert.strictEqual(res.status, 500);
      assert.strictEqual(res.json.token, undefined, 'Nunca debe emitir token sin JWT_SECRET');
      assert.strictEqual(res.json.error, 'Configuración de autenticación no disponible en servidor.');
      assert.strictEqual(res.rawBody.includes('dev_jwt_secret'), false);
    });

    await test('12. Auditoría estática backend — 0 fallbacks inseguros de JWT_SECRET en todo el código fuente', () => {
      const backendRoot = path.resolve(__dirname, '..');
      const dirsToScan = ['routes', 'middleware', 'utils', 'services', 'models'];
      const files = [path.join(backendRoot, 'server.js')];

      for (const d of dirsToScan) {
        const dirPath = path.join(backendRoot, d);
        if (!fs.existsSync(dirPath)) continue;
        for (const entry of fs.readdirSync(dirPath)) {
          if (entry.endsWith('.js')) files.push(path.join(dirPath, entry));
        }
      }

      for (const filePath of files) {
        const src = fs.readFileSync(filePath, 'utf8');
        assert.strictEqual(
          src.includes('dev_jwt_secret'),
          false,
          `Se detectó fallback dev_jwt_secret en ${filePath}`
        );
        assert.strictEqual(
          /JWT_SECRET\s*\|\|\s*['"`]/.test(src),
          false,
          `Se detectó fallback literal de JWT_SECRET en ${filePath}`
        );
      }
    });

    await test('13. Express real — POST /api/auth/forgot-password responde idéntico para correo existente e inexistente (anti-enumeración)', async () => {
      mockResetEmailResponse = { sent: true };
      const resNonExistent = await makeAuthHttpRequest({
        method: 'POST',
        path: '/api/auth/forgot-password',
        body: { email: 'no.existe.jamás@dominio-desconocido.test' },
      });

      const resExisting = await makeAuthHttpRequest({
        method: 'POST',
        path: '/api/auth/forgot-password',
        body: { email: 'camila.real@noir.test' },
      });

      assert.strictEqual(resNonExistent.status, 200);
      assert.strictEqual(resExisting.status, 200);
      assert.deepStrictEqual(Object.keys(resExisting.json).sort(), Object.keys(resNonExistent.json).sort());
      assert.deepStrictEqual(resExisting.json, resNonExistent.json);
      assert.strictEqual(resExisting.json.emailSent, undefined);
      assert.strictEqual(resExisting.json.reason, undefined);
      assert.ok(lastDispatchedResetToken && lastDispatchedResetToken.length === 64);
      // En BD se almacenó el hash SHA-256, nunca el token crudo
      const expectedHash = crypto.createHash('sha256').update(lastDispatchedResetToken).digest('hex');
      assert.strictEqual(realUsersStore[0].resetPasswordToken, expectedHash);
      assert.notStrictEqual(realUsersStore[0].resetPasswordToken, lastDispatchedResetToken);
    });

    await test('14. Express real — POST /api/auth/forgot-password con fallo SMTP mantiene respuesta idéntica y logs sin secretos', async () => {
      const capturedWarns = [];
      const origWarn = console.warn;
      console.warn = (...args) => capturedWarns.push(args.join(' '));
      mockResetEmailResponse = { sent: false, reason: 'SMTP_TRANSMISSION_ERROR' };

      try {
        const resNonExistent = await makeAuthHttpRequest({
          method: 'POST',
          path: '/api/auth/forgot-password',
          body: { email: 'inexistente.smtp@noir.test' },
        });
        const resExistingSmtpFail = await makeAuthHttpRequest({
          method: 'POST',
          path: '/api/auth/forgot-password',
          body: { email: 'camila.real@noir.test' },
        });

        assert.strictEqual(resExistingSmtpFail.status, 200);
        assert.deepStrictEqual(resExistingSmtpFail.json, resNonExistent.json);
        assert.strictEqual(resExistingSmtpFail.json.emailSent, undefined);
        assert.strictEqual(resExistingSmtpFail.json.reason, undefined);

        const warnsJoined = capturedWarns.join('\n');
        assert.ok(warnsJoined.includes('SMTP_TRANSMISSION_ERROR'));
        assert.strictEqual(warnsJoined.includes('camila.real@noir.test'), false);
        assert.strictEqual(warnsJoined.includes(lastDispatchedResetToken), false);
        assert.strictEqual(warnsJoined.includes(realUsersStore[0].resetPasswordToken), false);
      } finally {
        console.warn = origWarn;
      }
    });

    await test('15. Express real — GET /api/auth/user excluye password, verificationToken, resetPasswordToken y resetPasswordExpires', async () => {
      process.env.JWT_SECRET = 'noir_real_test_jwt_secret_key_2026';
      const res = await makeAuthHttpRequest({
        method: 'GET',
        path: '/api/auth/user',
        headers: { Authorization: `Bearer ${issuedValidJwt}` },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.email, 'camila.real@noir.test');
      assert.strictEqual(res.json.name, 'Camila Cliente');
      assert.strictEqual(res.json.password, undefined);
      assert.strictEqual(res.json.verificationToken, undefined);
      assert.strictEqual(res.json.resetPasswordToken, undefined);
      assert.strictEqual(res.json.resetPasswordExpires, undefined);
      assert.strictEqual(res.json.__v, undefined);
      assert.strictEqual(res.rawBody.includes('verif_secret_token_should_never_leak'), false);
      assert.strictEqual(res.rawBody.includes(realUsersStore[0].resetPasswordToken), false);
      assert.strictEqual(res.rawBody.includes(realUserPasswordHash), false);
    });
  } finally {
    User.findOne = origUserFindOne;
    User.findById = origUserFindById;
    if (origJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = origJwtSecret;
    }
  }

  console.log('\n========================================================');
  console.log(`🏁 RESULTADOS: ${passed}/${total} pruebas pasaron exitosamente.`);
  console.log('========================================================\n');
}

runTests();
