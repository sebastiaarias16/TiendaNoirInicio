/**
 * NOIR APPAREL — Script de Migración Controlada de GuestTokens
 * Migra tokens legados en texto plano a hashes SHA-256 (guestTokenHash)
 * y elimina de forma segura el campo guestToken en texto plano únicamente
 * después de confirmar la persistencia y validez criptográfica del hash.
 *
 * Reglas de seguridad:
 * - NO se ejecuta automáticamente contra producción ni Atlas.
 * - NUNCA sobrescribe un guestTokenHash válido existente.
 * - NUNCA genera hashes a partir de valores nulos o vacíos.
 * - Elimina guestToken SOLO tras confirmar el guardado exitoso del hash.
 * - NUNCA imprime tokens ni hashes en consola ni en reportes.
 * - Idempotente y con modo dry-run verificable.
 */

const crypto = require('crypto');

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

function isValidSha256Hex(value) {
  return typeof value === 'string' && SHA256_HEX_REGEX.test(value.trim());
}

function sha256Hex(rawValue) {
  return crypto.createHash('sha256').update(rawValue).digest('hex');
}

function hashesEqual(hashA, hashB) {
  if (!isValidSha256Hex(hashA) || !isValidSha256Hex(hashB)) {
    return false;
  }
  const bufA = Buffer.from(hashA.trim().toLowerCase(), 'hex');
  const bufB = Buffer.from(hashB.trim().toLowerCase(), 'hex');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Clasifica un documento de orden para migración sin alterar su contenido.
 * Escenarios:
 *  - A: guestToken válido (no vacío) y sin guestTokenHash válido -> 'MIGRATE'
 *  - B1: guestToken válido y guestTokenHash válido coincidente -> 'CLEANUP_ONLY'
 *  - B2: guestToken válido y guestTokenHash válido NO coincidente -> 'CONFLICT'
 *  - C: sin propiedad guestToken -> 'SKIP_NO_TOKEN'
 *  - D: guestToken null / vacío / no string -> 'SKIP_NULL_OR_EMPTY'
 *  - E: ya migrado (tiene guestTokenHash válido y no tiene guestToken) -> 'SKIP_ALREADY_MIGRATED'
 */
function classifyOrderDocument(order) {
  const source = order && typeof order === 'object' && order._doc && typeof order._doc === 'object'
    ? order._doc
    : order;
  const hasGuestTokenProp = Boolean(source && Object.prototype.hasOwnProperty.call(source, 'guestToken'));
  const rawToken = source && typeof source.guestToken === 'string' ? source.guestToken.trim() : '';
  const hasUsablePlainToken = rawToken.length > 0;
  const hasValidHash = Boolean(source && isValidSha256Hex(source.guestTokenHash));

  if (!hasGuestTokenProp || source.guestToken === undefined) {
    return hasValidHash ? 'SKIP_ALREADY_MIGRATED' : 'SKIP_NO_TOKEN';
  }

  if (source.guestToken === null || !hasUsablePlainToken) {
    return 'SKIP_NULL_OR_EMPTY';
  }

  if (!hasValidHash) {
    return 'MIGRATE';
  }

  const expectedHash = sha256Hex(rawToken);
  if (hashesEqual(source.guestTokenHash, expectedHash)) {
    return 'CLEANUP_ONLY';
  }

  return 'CONFLICT';
}

/**
 * Función pura de migración para almacenes en memoria / pruebas controladas.
 * Aplica los escenarios A, B (B1/B2), C, D y E de forma estricta e idempotente.
 *
 * @param {Array<Object>} ordersList Lista de documentos de orden en memoria
 * @param {Object} options Opciones ({ dryRun: boolean })
 * @returns {Promise<{ scanned: number, migrated: number, cleanedUp: number, skipped: number, conflicts: Array, errors: Array, dryRun: boolean }>}
 */
async function migrateGuestOrders(ordersList, options = { dryRun: false }) {
  const dryRun = Boolean(options && options.dryRun);
  let scanned = 0;
  let migrated = 0;
  let cleanedUp = 0;
  let skipped = 0;
  const conflicts = [];
  const errors = [];

  for (const order of ordersList) {
    scanned++;
    const classification = classifyOrderDocument(order);

    if (classification === 'MIGRATE') {
      if (dryRun) {
        migrated++;
        continue;
      }

      const rawToken = order.guestToken.trim();
      const computedHash = sha256Hex(rawToken);

      // Paso 1: Guardar el hash SHA-256 primero
      order.guestTokenHash = computedHash;

      // Paso 2: Verificación estricta del hash guardado antes de eliminar el token legado
      const verificationHash = sha256Hex(rawToken);
      if (hashesEqual(order.guestTokenHash, verificationHash)) {
        // Paso 3: Eliminar el campo en texto plano solo después de confirmar el hash
        delete order.guestToken;
        migrated++;
      } else {
        errors.push({
          orderId: order._id,
          error: 'Fallo de verificación de integridad criptográfica en la migración',
        });
      }
    } else if (classification === 'CLEANUP_ONLY') {
      // Escenario B1: Ya tiene un guestTokenHash válido coincidente; NO se sobrescribe el hash.
      if (dryRun) {
        cleanedUp++;
        continue;
      }
      delete order.guestToken;
      cleanedUp++;
    } else if (classification === 'CONFLICT') {
      // Escenario B2: Tiene un guestTokenHash válido que NO coincide con guestToken.
      // No se sobrescribe el hash válido ni se eliminan datos automáticamente.
      conflicts.push({
        orderId: order._id,
        reason: 'guestTokenHash válido existente no coincide con SHA-256(guestToken); preservado sin sobrescribir.',
      });
    } else {
      // Escenarios C, D y E: Sin cambios
      skipped++;
    }
  }

  return {
    scanned,
    migrated,
    cleanedUp,
    skipped,
    conflicts,
    errors,
    dryRun,
  };
}

/**
 * Resuelve el adaptador de acceso crudo para soportar Mongoose 8 con strict: true.
 * Como el campo legado `guestToken` ya no forma parte de OrderSchema:
 *  - Se prioriza `OrderModel.collection` (driver nativo MongoDB) para leer el campo legado
 *    sin ocultamiento por hidratación y ejecutar `$unset: { guestToken: '' }` sin que
 *    Mongoose strict mode lo descarte.
 *  - Si el modelo pasado es un stub ligero sin `.collection`, recurre a `.lean()` + `{ strict: false }`.
 */
function resolveLegacyOrderStore(OrderModel) {
  const hasNativeCollection =
    OrderModel &&
    OrderModel.collection &&
    typeof OrderModel.collection.find === 'function' &&
    typeof OrderModel.collection.findOne === 'function' &&
    typeof OrderModel.collection.updateOne === 'function';

  if (hasNativeCollection) {
    return {
      strategy: 'native-collection',
      async findLegacyCandidates() {
        const cursor = OrderModel.collection.find(
          { guestToken: { $exists: true } },
          { projection: { _id: 1, guestToken: 1, guestTokenHash: 1 } }
        );
        return typeof cursor.toArray === 'function' ? cursor.toArray() : cursor;
      },
      async findHashById(id) {
        return OrderModel.collection.findOne(
          { _id: id },
          { projection: { _id: 1, guestTokenHash: 1 } }
        );
      },
      async updateOne(filter, update) {
        return OrderModel.collection.updateOne(filter, update);
      },
    };
  }

  return {
    strategy: 'mongoose-unstrict',
    async findLegacyCandidates() {
      let query = OrderModel.find({ guestToken: { $exists: true } });
      if (typeof query.setOptions === 'function') {
        query = query.setOptions({ strictQuery: false });
      }
      if (typeof query.select === 'function') {
        query = query.select('_id guestToken guestTokenHash');
      }
      if (typeof query.lean === 'function') {
        query = query.lean();
      }
      return typeof query.exec === 'function' ? query.exec() : query;
    },
    async findHashById(id) {
      let query = OrderModel.findById(id);
      if (typeof query.select === 'function') {
        query = query.select('_id guestTokenHash');
      }
      if (typeof query.lean === 'function') {
        query = query.lean();
      }
      return typeof query.exec === 'function' ? query.exec() : query;
    },
    async updateOne(filter, update) {
      return OrderModel.updateOne(filter, update, { strict: false });
    },
  };
}

/**
 * Operación de migración segura para colecciones Mongoose 8 / MongoDB.
 * Ejecuta dos fases verificadas por documento usando `Order.collection` (evitando
 * el filtrado de `strict: true` sobre el campo legado `guestToken` retirado del esquema):
 *  - Fase 1 (solo escenario A): $set { guestTokenHash } con filtro condicional
 *    que impide sobrescribir un hash válido existente.
 *  - Verificación: re-consulta el documento para confirmar que el hash quedó persistido.
 *  - Fase 2 (escenario A verificado y escenario B1): $unset { guestToken } con filtro
 *    que exige que guestTokenHash coincida exactamente en base de datos.
 *
 * Nunca imprime tokens ni hashes en consola ni en el reporte.
 * Requiere respaldo previo y autorización expresa antes de ejecutarse con dryRun: false.
 *
 * @param {Object} OrderModel Modelo de Mongoose
 * @param {Object} options Opciones ({ dryRun: boolean })
 * @returns {Promise<{ scanned: number, migrated: number, cleanedUp: number, skipped: number, conflicts: Array, errors: Array, modified: number, dryRun: boolean, strategy: string, message: string }>}
 */
async function migrateMongooseDatabase(OrderModel, options = { dryRun: true }) {
  const hasNativeCollection =
    OrderModel &&
    OrderModel.collection &&
    typeof OrderModel.collection.find === 'function' &&
    typeof OrderModel.collection.findOne === 'function' &&
    typeof OrderModel.collection.updateOne === 'function';

  if (!OrderModel || (!hasNativeCollection && typeof OrderModel.find !== 'function')) {
    throw new Error('Modelo Mongoose Order inválido.');
  }

  const store = resolveLegacyOrderStore(OrderModel);
  const dryRun = options && typeof options.dryRun === 'boolean' ? options.dryRun : true;

  // Filtrar documentos que tengan el campo legado guestToken (incluye nulos para contabilizar skip seguro)
  const candidateDocs = await store.findLegacyCandidates();
  const scanned = Array.isArray(candidateDocs) ? candidateDocs.length : 0;

  let pendingMigration = 0;
  let pendingCleanup = 0;
  let skipped = 0;
  const conflicts = [];
  const errors = [];

  const toMigrate = [];
  const toCleanupOnly = [];

  for (const doc of candidateDocs || []) {
    const classification = classifyOrderDocument(doc);
    if (classification === 'MIGRATE') {
      pendingMigration++;
      toMigrate.push(doc);
    } else if (classification === 'CLEANUP_ONLY') {
      pendingCleanup++;
      toCleanupOnly.push(doc);
    } else if (classification === 'CONFLICT') {
      conflicts.push({
        orderId: doc._id,
        reason: 'guestTokenHash válido existente no coincide con SHA-256(guestToken); preservado sin sobrescribir.',
      });
    } else {
      skipped++;
    }
  }

  if (dryRun || (toMigrate.length === 0 && toCleanupOnly.length === 0)) {
    return {
      scanned,
      pendingMigration,
      pendingCleanup,
      migrated: 0,
      cleanedUp: 0,
      skipped,
      conflicts,
      errors,
      modified: 0,
      dryRun,
      strategy: store.strategy,
      message: dryRun
        ? `[DRY-RUN] Escaneados: ${scanned}. Pendientes migración: ${pendingMigration}. Pendientes limpieza: ${pendingCleanup}. Omitidos: ${skipped}. Conflictos: ${conflicts.length}. No se realizaron cambios.`
        : 'No hay órdenes legadas pendientes de migración.',
    };
  }

  let migrated = 0;
  let cleanedUp = 0;

  // Fase 1 + Verificación + Fase 2 para escenario A (sin hash previo)
  for (const doc of toMigrate) {
    const rawToken = doc.guestToken.trim();
    const computedHash = sha256Hex(rawToken);

    // Fase 1: Guardar hash SIN sobrescribir nunca un hash existente
    const setResult = await store.updateOne(
      {
        _id: doc._id,
        $or: [
          { guestTokenHash: { $exists: false } },
          { guestTokenHash: null },
          { guestTokenHash: '' },
        ],
      },
      {
        $set: { guestTokenHash: computedHash },
      }
    );

    if (!setResult || (setResult.modifiedCount || 0) !== 1) {
      errors.push({
        orderId: doc._id,
        error: 'No se pudo confirmar la escritura del hash (posible modificación concurrente). Token legado conservado.',
      });
      continue;
    }

    // Verificación explícita de lectura antes de eliminar el token legado
    const persisted = await store.findHashById(doc._id);
    if (!persisted || !hashesEqual(persisted.guestTokenHash, computedHash)) {
      errors.push({
        orderId: doc._id,
        error: 'Verificación de lectura post-escritura fallida. Token legado conservado por seguridad.',
      });
      continue;
    }

    // Fase 2: Eliminar guestToken solo si el hash verificado coincide exactamente en BD
    const unsetResult = await store.updateOne(
      {
        _id: doc._id,
        guestTokenHash: computedHash,
      },
      {
        $unset: { guestToken: '' },
      }
    );

    if (unsetResult && (unsetResult.modifiedCount || 0) === 1) {
      migrated++;
    } else {
      errors.push({
        orderId: doc._id,
        error: 'El hash fue guardado pero no se confirmó la eliminación del campo legado.',
      });
    }
  }

  // Limpieza exclusiva para escenario B1 (ya tenía hash válido coincidente, NO se sobrescribe)
  for (const doc of toCleanupOnly) {
    const existingHash = doc.guestTokenHash.trim();
    const unsetResult = await store.updateOne(
      {
        _id: doc._id,
        guestTokenHash: existingHash,
      },
      {
        $unset: { guestToken: '' },
      }
    );

    if (unsetResult && (unsetResult.modifiedCount || 0) === 1) {
      cleanedUp++;
    }
  }

  const modified = migrated + cleanedUp;
  return {
    scanned,
    pendingMigration,
    pendingCleanup,
    migrated,
    cleanedUp,
    skipped,
    conflicts,
    errors,
    modified,
    dryRun: false,
    strategy: store.strategy,
    message: `Migración completada: ${migrated} migrados a SHA-256, ${cleanedUp} limpiados sin sobrescribir hash, ${skipped} omitidos, ${conflicts.length} conflictos, ${errors.length} errores.`,
  };
}

module.exports = {
  isValidSha256Hex,
  classifyOrderDocument,
  resolveLegacyOrderStore,
  migrateGuestOrders,
  migrateMongooseDatabase,
};
