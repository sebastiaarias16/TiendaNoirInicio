const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const { verifyGuestTokenForOrder } = require('../utils/orderAuthorization');
const {
  classifyOrderDocument,
  resolveLegacyOrderStore,
  migrateGuestOrders,
  migrateMongooseDatabase,
} = require('../Scripts/migrateGuestTokens');

async function runMigrationTests() {
  console.log('🔄 ========================================================');
  console.log('🔄 NOIR APPAREL — SUITE DE MIGRACIÓN CONTROLADA GUESTTOKEN');
  console.log('🔄 ========================================================\n');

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

  // =========================================================================
  // PARTE 1: Escenarios A, B1, B2, C, D, E en memoria (migrateGuestOrders)
  // =========================================================================
  const tokenA = 'legacy_token_scenario_A_1234567890abcdef';
  const hashA = crypto.createHash('sha256').update(tokenA).digest('hex');

  const tokenB1 = 'legacy_token_scenario_B1_matching_hash';
  const hashB1 = crypto.createHash('sha256').update(tokenB1).digest('hex');

  const tokenB2 = 'legacy_token_scenario_B2_mismatch_token';
  const validDifferentHashB2 = crypto.createHash('sha256').update('another_existing_valid_token').digest('hex');

  const hashE = crypto.createHash('sha256').update('already_migrated_token_E').digest('hex');

  const mockOrders = [
    // Escenario A: guestToken presente, sin guestTokenHash
    {
      _id: 'ord_A',
      orderNumber: 'NOIR-2026-A',
      isGuest: true,
      guestToken: tokenA,
      customerName: 'Cliente Escenario A',
      total: 120000,
    },
    // Escenario B1: guestToken presente + guestTokenHash válido coincidente
    {
      _id: 'ord_B1',
      orderNumber: 'NOIR-2026-B1',
      isGuest: true,
      guestToken: tokenB1,
      guestTokenHash: hashB1,
      customerName: 'Cliente Escenario B1',
    },
    // Escenario B2: guestToken presente + guestTokenHash válido diferente (conflicto)
    {
      _id: 'ord_B2',
      orderNumber: 'NOIR-2026-B2',
      isGuest: true,
      guestToken: tokenB2,
      guestTokenHash: validDifferentHashB2,
      customerName: 'Cliente Escenario B2',
    },
    // Escenario C: documento sin guestToken (usuario registrado o sin credencial)
    {
      _id: 'ord_C',
      orderNumber: 'NOIR-2026-C',
      isGuest: false,
      userId: 'usr_001',
      customerName: 'Cliente Escenario C',
    },
    // Escenario D: documento con guestToken nulo
    {
      _id: 'ord_D_null',
      orderNumber: 'NOIR-2026-D1',
      isGuest: true,
      guestToken: null,
      customerName: 'Cliente Escenario D nulo',
    },
    // Escenario D2: documento con guestToken vacío / espacios
    {
      _id: 'ord_D_empty',
      orderNumber: 'NOIR-2026-D2',
      isGuest: true,
      guestToken: '   ',
      customerName: 'Cliente Escenario D vacío',
    },
    // Escenario E: documento ya migrado (tiene hash válido, no tiene guestToken)
    {
      _id: 'ord_E',
      orderNumber: 'NOIR-2026-E',
      isGuest: true,
      guestTokenHash: hashE,
      customerName: 'Cliente Escenario E',
    },
  ];

  // Capturar console.log para verificar cero fuga de tokens/hashes
  const capturedLogs = [];
  const origLog = console.log;
  console.log = (...args) => capturedLogs.push(args.join(' '));
  let dryMemReport;
  let memReport;
  try {
    dryMemReport = await migrateGuestOrders(mockOrders, { dryRun: true });
    memReport = await migrateGuestOrders(mockOrders, { dryRun: false });
  } finally {
    console.log = origLog;
  }

  await test('1. Clasificación exacta de escenarios A, B1, B2, C, D y E', () => {
    assert.strictEqual(classifyOrderDocument({ guestToken: 'abc' }), 'MIGRATE');
    assert.strictEqual(classifyOrderDocument({ guestToken: tokenB1, guestTokenHash: hashB1 }), 'CLEANUP_ONLY');
    assert.strictEqual(classifyOrderDocument({ guestToken: tokenB2, guestTokenHash: validDifferentHashB2 }), 'CONFLICT');
    assert.strictEqual(classifyOrderDocument({ isGuest: false }), 'SKIP_NO_TOKEN');
    assert.strictEqual(classifyOrderDocument({ guestToken: null }), 'SKIP_NULL_OR_EMPTY');
    assert.strictEqual(classifyOrderDocument({ guestToken: '   ' }), 'SKIP_NULL_OR_EMPTY');
    assert.strictEqual(classifyOrderDocument({ guestTokenHash: hashE }), 'SKIP_ALREADY_MIGRATED');
  });

  await test('2. Dry-run en memoria reporta pendientes sin modificar documentos', () => {
    assert.strictEqual(dryMemReport.dryRun, true);
    assert.strictEqual(dryMemReport.scanned, 7);
    assert.strictEqual(dryMemReport.migrated, 1);
    assert.strictEqual(dryMemReport.cleanedUp, 1);
    assert.strictEqual(dryMemReport.conflicts.length, 1);
    assert.strictEqual(dryMemReport.skipped, 4);
  });

  await test('3. Escenario A: calcula SHA-256 exacto, elimina guestToken y preserva otros campos', () => {
    const docA = mockOrders.find((o) => o._id === 'ord_A');
    assert.strictEqual(docA.guestTokenHash, hashA);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(docA, 'guestToken'), false);
    assert.strictEqual(docA.customerName, 'Cliente Escenario A');
    assert.strictEqual(docA.total, 120000);
    // Verifica autenticación con timingSafeEqual
    const checkHash = crypto.createHash('sha256').update(tokenA).digest('hex');
    assert.strictEqual(
      crypto.timingSafeEqual(Buffer.from(checkHash, 'hex'), Buffer.from(docA.guestTokenHash, 'hex')),
      true
    );
  });

  await test('4. Escenario B1: documento con guestToken + hash válido coincidente elimina legado sin sobrescribir hash', () => {
    const docB1 = mockOrders.find((o) => o._id === 'ord_B1');
    assert.strictEqual(docB1.guestTokenHash, hashB1);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(docB1, 'guestToken'), false);
  });

  await test('5. Escenario B2: documento con hash válido NO coincidente NO sobrescribe hash y registra conflicto', () => {
    const docB2 = mockOrders.find((o) => o._id === 'ord_B2');
    assert.strictEqual(docB2.guestTokenHash, validDifferentHashB2, 'No debe sobrescribir hash válido existente');
    assert.strictEqual(docB2.guestToken, tokenB2, 'No debe eliminar datos automáticamente ante conflicto');
    assert.strictEqual(memReport.conflicts.length, 1);
    assert.strictEqual(memReport.conflicts[0].orderId, 'ord_B2');
  });

  await test('6. Escenarios C y D: documentos sin guestToken, con null o vacíos no generan hashes ni se alteran', () => {
    const docC = mockOrders.find((o) => o._id === 'ord_C');
    const docD1 = mockOrders.find((o) => o._id === 'ord_D_null');
    const docD2 = mockOrders.find((o) => o._id === 'ord_D_empty');
    assert.strictEqual(docC.guestTokenHash, undefined);
    assert.strictEqual(docD1.guestTokenHash, undefined);
    assert.strictEqual(docD1.guestToken, null);
    assert.strictEqual(docD2.guestTokenHash, undefined);
    assert.strictEqual(docD2.guestToken, '   ');
  });

  await test('7. Escenario E e Idempotencia: orden ya migrada intacta y segunda corrida produce 0 cambios', async () => {
    const docE = mockOrders.find((o) => o._id === 'ord_E');
    assert.strictEqual(docE.guestTokenHash, hashE);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(docE, 'guestToken'), false);

    const secondRun = await migrateGuestOrders(mockOrders, { dryRun: false });
    assert.strictEqual(secondRun.migrated, 0);
    assert.strictEqual(secondRun.cleanedUp, 0);
    assert.strictEqual(secondRun.conflicts.length, 1); // Solo B2 en conflicto sigue intacto
  });

  // =========================================================================
  // PARTE 2: Simulación Mongoose con verificación en 2 fases (migrateMongooseDatabase)
  // =========================================================================
  const dbDocs = [
    { _id: 'mg_A', guestToken: tokenA }, // Escenario A
    { _id: 'mg_B1', guestToken: tokenB1, guestTokenHash: hashB1 }, // Escenario B1
    { _id: 'mg_B2', guestToken: tokenB2, guestTokenHash: validDifferentHashB2 }, // Escenario B2
    { _id: 'mg_C', isGuest: false, userId: 'usr_9' }, // Escenario C (sin guestToken)
    { _id: 'mg_D', guestToken: null }, // Escenario D (nulo)
    { _id: 'mg_E', guestTokenHash: hashE }, // Escenario E (ya migrado)
  ];

  const opLog = [];
  let simulateFailedSetId = null;

  const mockMongooseModel = {
    find: (query) => ({
      select: () => ({
        exec: async () =>
          dbDocs
            .filter((d) => {
              if (query && query.guestToken && query.guestToken.$exists) {
                return Object.prototype.hasOwnProperty.call(d, 'guestToken');
              }
              return true;
            })
            .map((d) => ({ ...d })),
      }),
    }),
    findById: (id) => ({
      select: () => ({
        exec: async () => {
          const found = dbDocs.find((d) => d._id === id);
          return found ? { ...found } : null;
        },
      }),
    }),
    updateOne: async (filter, update) => {
      opLog.push({ filter, update });
      const doc = dbDocs.find((d) => d._id === filter._id);
      if (!doc) return { modifiedCount: 0 };

      if (simulateFailedSetId && filter._id === simulateFailedSetId && update.$set) {
        return { modifiedCount: 0 };
      }

      // Validar condición $or para no sobrescribir hash existente
      if (filter.$or) {
        const hashEmpty =
          !Object.prototype.hasOwnProperty.call(doc, 'guestTokenHash') ||
          doc.guestTokenHash === null ||
          doc.guestTokenHash === '';
        if (!hashEmpty) {
          return { modifiedCount: 0 };
        }
      }

      // Validar condición guestTokenHash exacto antes de $unset
      if (filter.guestTokenHash && doc.guestTokenHash !== filter.guestTokenHash) {
        return { modifiedCount: 0 };
      }

      if (update.$set) {
        Object.assign(doc, update.$set);
      }
      if (update.$unset) {
        for (const key of Object.keys(update.$unset)) {
          delete doc[key];
        }
      }
      return { modifiedCount: 1 };
    },
  };

  await test('8. Mongoose DryRun identifica escenarios A/B1/B2/D sin ejecutar ninguna escritura', async () => {
    const dryReport = await migrateMongooseDatabase(mockMongooseModel, { dryRun: true });
    assert.strictEqual(dryReport.dryRun, true);
    assert.strictEqual(dryReport.scanned, 4); // mg_A, mg_B1, mg_B2, mg_D (C y E no tienen guestToken)
    assert.strictEqual(dryReport.pendingMigration, 1); // mg_A
    assert.strictEqual(dryReport.pendingCleanup, 1); // mg_B1
    assert.strictEqual(dryReport.conflicts.length, 1); // mg_B2
    assert.strictEqual(dryReport.skipped, 1); // mg_D
    assert.strictEqual(dryReport.modified, 0);
    assert.strictEqual(opLog.length, 0, 'DryRun no debe ejecutar updateOne');
  });

  await test('9. Mongoose migración ejecuta 2 fases verificadas ($set antes que $unset) y NO sobrescribe B1/B2', async () => {
    const report = await migrateMongooseDatabase(mockMongooseModel, { dryRun: false });
    assert.strictEqual(report.dryRun, false);
    assert.strictEqual(report.migrated, 1);
    assert.strictEqual(report.cleanedUp, 1);
    assert.strictEqual(report.modified, 2);
    assert.strictEqual(report.conflicts.length, 1);
    assert.strictEqual(report.errors.length, 0);

    // Verificar orden estricto para mg_A: primero $set, luego $unset
    const opsA = opLog.filter((o) => o.filter._id === 'mg_A');
    assert.strictEqual(opsA.length, 2);
    assert.ok(opsA[0].update.$set && opsA[0].update.$set.guestTokenHash === hashA);
    assert.ok(!opsA[0].update.$unset, 'Fase 1 no debe eliminar guestToken todavía');
    assert.ok(opsA[1].update.$unset && opsA[1].update.$unset.guestToken === '');
    assert.strictEqual(opsA[1].filter.guestTokenHash, hashA, 'Fase 2 exige hash verificado en filtro');

    // Verificar que mg_B1 SOLO ejecutó $unset (NUNCA $set sobre el hash válido)
    const opsB1 = opLog.filter((o) => o.filter._id === 'mg_B1');
    assert.strictEqual(opsB1.length, 1);
    assert.ok(!opsB1[0].update.$set, 'Escenario B1 no debe sobrescribir guestTokenHash');
    assert.ok(opsB1[0].update.$unset && opsB1[0].update.$unset.guestToken === '');

    // Verificar que mg_B2, mg_C, mg_D y mg_E tuvieron 0 escrituras
    assert.strictEqual(opLog.filter((o) => o.filter._id === 'mg_B2').length, 0);
    assert.strictEqual(opLog.filter((o) => o.filter._id === 'mg_C').length, 0);
    assert.strictEqual(opLog.filter((o) => o.filter._id === 'mg_D').length, 0);
    assert.strictEqual(opLog.filter((o) => o.filter._id === 'mg_E').length, 0);
  });

  await test('10. Protección contra fallo de guardado: si $set falla, guestToken NO se elimina', async () => {
    const tokenFail = 'legacy_token_fail_save_case';
    dbDocs.push({ _id: 'mg_FAIL', guestToken: tokenFail });
    simulateFailedSetId = 'mg_FAIL';
    const opsBefore = opLog.length;
    const failReport = await migrateMongooseDatabase(mockMongooseModel, { dryRun: false });
    simulateFailedSetId = null;

    const failDoc = dbDocs.find((d) => d._id === 'mg_FAIL');
    assert.strictEqual(failDoc.guestToken, tokenFail, 'guestToken debe conservarse si $set falla');
    assert.strictEqual(failDoc.guestTokenHash, undefined);
    assert.strictEqual(failReport.errors.length, 1);
    const failOps = opLog.slice(opsBefore).filter((o) => o.filter._id === 'mg_FAIL');
    assert.strictEqual(failOps.length, 1, 'No debe intentar $unset tras fallo de $set');
    // Limpiar doc de prueba fallida
    dbDocs.pop();
  });

  await test('11. Mongoose idempotencia: segunda corrida produce 0 escrituras', async () => {
    const opsBefore = opLog.length;
    const repeatReport = await migrateMongooseDatabase(mockMongooseModel, { dryRun: false });
    assert.strictEqual(repeatReport.modified, 0);
    assert.strictEqual(repeatReport.migrated, 0);
    assert.strictEqual(repeatReport.cleanedUp, 0);
    assert.strictEqual(opLog.length, opsBefore);
  });

  await test('12. Privacidad: ni reportes ni logs exponen tokens ni hashes', () => {
    const serializedAll = JSON.stringify({ dryMemReport, memReport, capturedLogs });
    for (const secret of [tokenA, tokenB1, tokenB2, hashA, hashB1, validDifferentHashB2, hashE]) {
      assert.strictEqual(
        serializedAll.includes(secret),
        false,
        'No debe exponerse ningún token o hash en logs ni reportes'
      );
    }
  });

  // =========================================================================
  // PARTE 3: VERIFICACIÓN REAL CON ESQUEMA MONGOOSE 8 (`backend/models/Order.js`)
  // Sin conectar a MongoDB Atlas: inyecta colección nativa en memoria sobre Order.collection
  // =========================================================================
  const realIdA = new mongoose.Types.ObjectId();
  const realIdB1 = new mongoose.Types.ObjectId();
  const realIdB2 = new mongoose.Types.ObjectId();
  const realIdC = new mongoose.Types.ObjectId();
  const realIdDNull = new mongoose.Types.ObjectId();
  const realIdDEmpty = new mongoose.Types.ObjectId();
  const realIdE = new mongoose.Types.ObjectId();
  const realIdFail = new mongoose.Types.ObjectId();

  const realTokenA = 'real_mongoose8_legacy_token_A_9876543210abcdef';
  const realHashA = crypto.createHash('sha256').update(realTokenA).digest('hex');
  const realTokenB1 = 'real_mongoose8_legacy_token_B1_matching';
  const realHashB1 = crypto.createHash('sha256').update(realTokenB1).digest('hex');
  const realTokenB2 = 'real_mongoose8_legacy_token_B2_conflict';
  const realOtherHashB2 = crypto.createHash('sha256').update('preserved_real_hash_B2').digest('hex');
  const realHashE = crypto.createHash('sha256').update('already_migrated_real_E').digest('hex');
  const realTokenFail = 'real_mongoose8_token_fail_phase1';

  const rawAtlasLikeCollection = [
    {
      _id: realIdA,
      orderNumber: 'NOIR-2026-M8-A',
      isGuest: true,
      guestToken: realTokenA,
      city: 'Bogotá',
      total: 150000,
      paymentMethod: 'CASH_ON_DELIVERY',
      products: [],
    },
    {
      _id: realIdB1,
      orderNumber: 'NOIR-2026-M8-B1',
      isGuest: true,
      guestToken: realTokenB1,
      guestTokenHash: realHashB1,
      city: 'Bogotá',
      total: 110000,
      paymentMethod: 'CARD',
      products: [],
    },
    {
      _id: realIdB2,
      orderNumber: 'NOIR-2026-M8-B2',
      isGuest: true,
      guestToken: realTokenB2,
      guestTokenHash: realOtherHashB2,
      city: 'Bogotá',
      total: 130000,
      paymentMethod: 'CARD',
      products: [],
    },
    {
      _id: realIdC,
      orderNumber: 'NOIR-2026-M8-C',
      isGuest: false,
      userId: new mongoose.Types.ObjectId(),
      city: 'Bogotá',
      total: 90000,
      paymentMethod: 'CARD',
      products: [],
    },
    {
      _id: realIdDNull,
      orderNumber: 'NOIR-2026-M8-D1',
      isGuest: true,
      guestToken: null,
      city: 'Bogotá',
      total: 80000,
      paymentMethod: 'CARD',
      products: [],
    },
    {
      _id: realIdDEmpty,
      orderNumber: 'NOIR-2026-M8-D2',
      isGuest: true,
      guestToken: '   ',
      city: 'Bogotá',
      total: 85000,
      paymentMethod: 'CARD',
      products: [],
    },
    {
      _id: realIdE,
      orderNumber: 'NOIR-2026-M8-E',
      isGuest: true,
      guestTokenHash: realHashE,
      city: 'Bogotá',
      total: 95000,
      paymentMethod: 'CARD',
      products: [],
    },
  ];

  const realOpLog = [];
  let failPhase1TargetId = null;

  const origCollFind = Order.collection.find;
  const origCollFindOne = Order.collection.findOne;
  const origCollUpdateOne = Order.collection.updateOne;

  Order.collection.find = (query = {}) => ({
    toArray: async () =>
      rawAtlasLikeCollection
        .filter((d) => {
          if (query.guestToken && query.guestToken.$exists) {
            return Object.prototype.hasOwnProperty.call(d, 'guestToken');
          }
          return true;
        })
        .map((d) => ({ ...d })),
  });

  Order.collection.findOne = async (filter = {}) => {
    const found = rawAtlasLikeCollection.find((d) => String(d._id) === String(filter._id));
    return found ? { ...found } : null;
  };

  Order.collection.updateOne = async (filter = {}, update = {}) => {
    realOpLog.push({ filter, update });
    const doc = rawAtlasLikeCollection.find((d) => String(d._id) === String(filter._id));
    if (!doc) return { modifiedCount: 0 };

    if (failPhase1TargetId && String(filter._id) === String(failPhase1TargetId) && update.$set) {
      return { modifiedCount: 0 };
    }

    if (filter.$or) {
      const hashEmpty =
        !Object.prototype.hasOwnProperty.call(doc, 'guestTokenHash') ||
        doc.guestTokenHash === null ||
        doc.guestTokenHash === '';
      if (!hashEmpty) return { modifiedCount: 0 };
    }

    if (filter.guestTokenHash && doc.guestTokenHash !== filter.guestTokenHash) {
      return { modifiedCount: 0 };
    }

    if (update.$set) {
      Object.assign(doc, update.$set);
    }
    if (update.$unset) {
      for (const key of Object.keys(update.$unset)) {
        delete doc[key];
      }
    }
    return { modifiedCount: 1 };
  };

  const realCapturedLogs = [];
  let realDryReport;
  let realRunReport;

  try {
    await test('13. Mongoose 8 real (Order): confirma strict mode sobre esquema y selecciona estrategia native-collection', () => {
      assert.strictEqual(Order.schema.path('guestToken'), undefined, 'OrderSchema no debe definir guestToken en texto plano');
      assert.ok(Order.schema.path('guestTokenHash'), 'OrderSchema debe definir guestTokenHash');

      // Confirmar por qué Mongoose strict:true descarta $unset sobre campo fuera de esquema
      const strictUpdateQuery = Order.updateOne({ _id: realIdA }, { $unset: { guestToken: '' } });
      assert.deepStrictEqual(
        strictUpdateQuery._castUpdate(strictUpdateQuery.getUpdate()),
        {},
        'Mongoose 8 strict:true descarta $unset sobre campo no declarado'
      );

      // Confirmar que migrateMongooseDatabase selecciona Order.collection (nativo)
      const resolvedStore = resolveLegacyOrderStore(Order);
      assert.strictEqual(resolvedStore.strategy, 'native-collection');
    });

    await test('14. Mongoose 8 real (Order): dryRun escanea legados sin ejecutar ninguna escritura', async () => {
      const opsBefore = realOpLog.length;
      realDryReport = await migrateMongooseDatabase(Order, { dryRun: true });
      assert.strictEqual(realDryReport.dryRun, true);
      assert.strictEqual(realDryReport.strategy, 'native-collection');
      assert.strictEqual(realDryReport.scanned, 5); // A, B1, B2, D_null, D_empty
      assert.strictEqual(realDryReport.pendingMigration, 1); // A
      assert.strictEqual(realDryReport.pendingCleanup, 1); // B1
      assert.strictEqual(realDryReport.conflicts.length, 1); // B2
      assert.strictEqual(realDryReport.skipped, 2); // D_null, D_empty
      assert.strictEqual(realDryReport.modified, 0);
      assert.strictEqual(realOpLog.length, opsBefore);
    });

    await test('15. Mongoose 8 real (Order): Escenario A escribe hash, verifica lectura, elimina texto plano e hidrata válido', async () => {
      const origLog2 = console.log;
      console.log = (...args) => realCapturedLogs.push(args.join(' '));
      try {
        realRunReport = await migrateMongooseDatabase(Order, { dryRun: false });
      } finally {
        console.log = origLog2;
      }

      assert.strictEqual(realRunReport.dryRun, false);
      assert.strictEqual(realRunReport.strategy, 'native-collection');
      assert.strictEqual(realRunReport.migrated, 1);
      assert.strictEqual(realRunReport.cleanedUp, 1);
      assert.strictEqual(realRunReport.modified, 2);
      assert.strictEqual(realRunReport.conflicts.length, 1);
      assert.strictEqual(realRunReport.errors.length, 0);

      // Verificar orden estricto Fase 1 ($set) -> Fase 2 ($unset)
      const opsA = realOpLog.filter((o) => String(o.filter._id) === String(realIdA));
      assert.strictEqual(opsA.length, 2);
      assert.strictEqual(opsA[0].update.$set.guestTokenHash, realHashA);
      assert.strictEqual(opsA[0].update.$unset, undefined);
      assert.strictEqual(opsA[1].update.$unset.guestToken, '');
      assert.strictEqual(opsA[1].filter.guestTokenHash, realHashA);

      // Verificar documento crudo resultante y compatibilidad real con Order.hydrate + verifyGuestTokenForOrder
      const rawDocA = rawAtlasLikeCollection.find((d) => String(d._id) === String(realIdA));
      assert.strictEqual(rawDocA.guestTokenHash, realHashA);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(rawDocA, 'guestToken'), false);

      const hydratedOrderA = Order.hydrate(rawDocA);
      const authOk = verifyGuestTokenForOrder({ headers: { 'x-guest-token': realTokenA } }, hydratedOrderA);
      assert.strictEqual(authOk.ok, true);
      const jsonA = hydratedOrderA.toJSON();
      assert.strictEqual(jsonA.guestToken, undefined);
      assert.strictEqual(jsonA.guestTokenHash, undefined);
    });

    await test('16. Mongoose 8 real (Order): si falla Fase 1 ($set), nunca elimina guestToken legado', async () => {
      rawAtlasLikeCollection.push({
        _id: realIdFail,
        orderNumber: 'NOIR-2026-M8-FAIL',
        isGuest: true,
        guestToken: realTokenFail,
        city: 'Bogotá',
        total: 100000,
        paymentMethod: 'CARD',
        products: [],
      });
      failPhase1TargetId = realIdFail;
      const opsBefore = realOpLog.length;

      const failRes = await migrateMongooseDatabase(Order, { dryRun: false });
      failPhase1TargetId = null;

      const failDoc = rawAtlasLikeCollection.find((d) => String(d._id) === String(realIdFail));
      assert.strictEqual(failDoc.guestToken, realTokenFail);
      assert.strictEqual(failDoc.guestTokenHash, undefined);
      assert.strictEqual(failRes.errors.length, 1);
      const failOps = realOpLog.slice(opsBefore).filter((o) => String(o.filter._id) === String(realIdFail));
      assert.strictEqual(failOps.length, 1, 'No debe ejecutar $unset si $set falló');
      rawAtlasLikeCollection.pop();
    });

    await test('17. Mongoose 8 real (Order): preserva hashes existentes (B1 limpia sin $set; B2 conflicto con 0 escrituras)', () => {
      const opsB1 = realOpLog.filter((o) => String(o.filter._id) === String(realIdB1));
      assert.strictEqual(opsB1.length, 1);
      assert.strictEqual(opsB1[0].update.$set, undefined);
      assert.strictEqual(opsB1[0].update.$unset.guestToken, '');

      const rawDocB1 = rawAtlasLikeCollection.find((d) => String(d._id) === String(realIdB1));
      assert.strictEqual(rawDocB1.guestTokenHash, realHashB1);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(rawDocB1, 'guestToken'), false);

      const opsB2 = realOpLog.filter((o) => String(o.filter._id) === String(realIdB2));
      assert.strictEqual(opsB2.length, 0);
      const rawDocB2 = rawAtlasLikeCollection.find((d) => String(d._id) === String(realIdB2));
      assert.strictEqual(rawDocB2.guestTokenHash, realOtherHashB2);
      assert.strictEqual(rawDocB2.guestToken, realTokenB2);
    });

    await test('18. Mongoose 8 real (Order): documentos sin token, nulos o vacíos (C/D) no se modifican ni generan hash', () => {
      for (const skippedId of [realIdC, realIdDNull, realIdDEmpty, realIdE]) {
        assert.strictEqual(
          realOpLog.filter((o) => String(o.filter._id) === String(skippedId)).length,
          0
        );
      }
      const rawDNull = rawAtlasLikeCollection.find((d) => String(d._id) === String(realIdDNull));
      const rawDEmpty = rawAtlasLikeCollection.find((d) => String(d._id) === String(realIdDEmpty));
      assert.strictEqual(rawDNull.guestTokenHash, undefined);
      assert.strictEqual(rawDEmpty.guestTokenHash, undefined);
    });

    await test('19. Mongoose 8 real (Order): segunda corrida es completamente idempotente (0 escrituras)', async () => {
      const opsBefore = realOpLog.length;
      const secondRealRun = await migrateMongooseDatabase(Order, { dryRun: false });
      assert.strictEqual(secondRealRun.migrated, 0);
      assert.strictEqual(secondRealRun.cleanedUp, 0);
      assert.strictEqual(secondRealRun.modified, 0);
      assert.strictEqual(secondRealRun.conflicts.length, 1);
      assert.strictEqual(realOpLog.length, opsBefore);
    });

    await test('20. Mongoose 8 real (Order): cero fuga de tokens o hashes en reportes ni logs', () => {
      const serialized = JSON.stringify({ realDryReport, realRunReport, realCapturedLogs });
      for (const secret of [
        realTokenA,
        realHashA,
        realTokenB1,
        realHashB1,
        realTokenB2,
        realOtherHashB2,
        realHashE,
        realTokenFail,
      ]) {
        assert.strictEqual(serialized.includes(secret), false);
      }
    });
  } finally {
    Order.collection.find = origCollFind;
    Order.collection.findOne = origCollFindOne;
    Order.collection.updateOne = origCollUpdateOne;
  }

  console.log('\n========================================================');
  console.log(`🏁 RESULTADOS: ${passed}/${total} pruebas de migración aprobadas.`);
  console.log('========================================================\n');
}

runMigrationTests();
