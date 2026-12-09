const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');

const Order = require('../models/Order');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const {
  getWompiConfig,
  validateWompiCheckoutCredentials,
  generateIntegritySignature,
  verifyWebhookChecksum,
  fetchTransactionFromWompi,
  buildWebCheckoutUrl,
} = require('../services/wompiService');
const { releaseOrderStock } = require('../services/stockService');
const generateInvoicePDF = require('../utils/generateInvoicePDF');
const sendInvoiceEmail = require('../utils/sendInvoiceEmail');
const {
  URL_TOKEN_FORBIDDEN_MESSAGE,
  hasUrlTokenParam,
  authorizeOrderAccess,
} = require('../utils/orderAuthorization');

const WOMPI_ALLOWED_PAYMENT_METHODS = new Set(['CARD', 'NEQUI']);

function buildPaymentStatusPayload(order, includePii, fallbackTxId = undefined) {
  const basePayload = {
    orderId: order._id,
    orderNumber: order.orderNumber,
    total: order.total,
    subtotal: order.subtotal,
    shippingCost: order.shippingCost,
    city: order.city,
    paymentMethod: order.paymentMethod,
    paymentProvider: order.paymentProvider,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    paymentReference: order.paymentReference,
    paymentTransactionId: order.paymentTransactionId || fallbackTxId,
    paymentStatusMessage: order.paymentStatusMessage,
    paidAt: order.paidAt,
    paymentExpiresAt: order.paymentExpiresAt,
    brebReference: order.brebReference,
    requiresManualReview: Boolean(
      order.paymentMetadata &&
        order.paymentMetadata.lateApprovalReview &&
        order.paymentMetadata.lateApprovalReview.requiresManualReview
    ),
  };

  if (includePii) {
    basePayload.customerName = order.customerName;
    basePayload.customerEmail = order.customerEmail;
    basePayload.phone = order.phone;
    basePayload.shippingAddress = order.shippingAddress;
  }

  return basePayload;
}

/**
 * Atomically transitions an unpaid expired order to EXPIRED / CANCELLED and releases stock once.
 */
async function expireOrderAtomically(order, reason) {
  if (!order || !order._id) return order;
  const now = new Date();
  const expiredOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      paymentStatus: { $in: ['PENDING', 'PROCESSING'] },
      orderStatus: 'PENDING_PAYMENT',
    },
    {
      $set: {
        paymentStatus: 'EXPIRED',
        orderStatus: 'CANCELLED',
        paymentUpdatedAt: now,
        paymentStatusMessage: 'Tiempo límite de pago expirado. Inventario liberado.',
      },
      $push: {
        paymentAuditTrail: {
          eventType: 'PAYMENT_EXPIRED',
          provider: order.paymentProvider || 'WOMPI',
          reference: order.paymentReference || order.orderNumber,
          oldStatus: order.paymentStatus,
          newStatus: 'EXPIRED',
          timestamp: now,
          details: { reason },
        },
      },
    },
    { new: true }
  );

  if (expiredOrder) {
    await releaseOrderStock(expiredOrder, reason);
    return expiredOrder;
  }

  return (await Order.findById(order._id)) || order;
}

/**
 * Helper to trigger invoice generation and dispatch confirmation email
 * Only called when payment is genuinely and authoritatively APPROVED.
 */
async function processApprovedOrderSideEffects(order) {
  try {
    const invoicesDir = path.join(__dirname, '../invoices');
    if (!fs.existsSync(invoicesDir)) {
      fs.mkdirSync(invoicesDir, { recursive: true });
    }
    const invoicePath = path.join(invoicesDir, `factura-${order._id}.pdf`);

    const invoicePayload = {
      orderId: order._id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      customerAddress: order.shippingAddress || 'Bogotá D.C.',
      customerCity: order.city || 'Bogotá',
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      paidAt: order.paidAt,
      items: order.products.map((p) => ({
        name: p.nombre || 'Prenda NOIR',
        size: p.talla || 'M',
        color: p.color || 'Negro',
        quantity: p.quantity,
        price: p.unitPrice || 0,
      })),
      subtotal: order.subtotal || order.total,
      shipping: order.shippingCost || 0,
      total: order.total,
    };

    await generateInvoicePDF(invoicePayload, invoicePath);

    if (order.customerEmail) {
      await sendInvoiceEmail(
        order.customerEmail,
        order.customerName || 'Cliente NOIR',
        invoicePath
      );
    }
  } catch (err) {
    console.warn('⚠️ Advertencia: No se pudo generar/enviar factura en modo desarrollo:', err.message);
  }
}

/**
 * 📌 POST /api/payments/wompi/create
 * Prepares a Wompi transaction for an existing valid order.
 * Generates unique payment reference and integrity signature.
 * NEVER accepts amount, price, or stock from the client.
 */
router.post('/wompi/create', async (req, res) => {
  try {
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    // Extraer únicamente orderId; ignorar userId, montos, moneda o referencias enviadas por el cliente
    const { orderId } = req.body;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ error: 'Identificador de orden inválido.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ error: 'Orden no encontrada en el sistema.' });
    }

    // Autorización estricta: propietario JWT (registrado), X-Guest-Token (invitado) o admin
    const authResult = await authorizeOrderAccess(req, order);
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }

    // Restringir creación de pagos Wompi únicamente a métodos admitidos (CARD, NEQUI)
    const normalizedOrderMethod = String(order.paymentMethod || '').trim().toUpperCase();
    if (!WOMPI_ALLOWED_PAYMENT_METHODS.has(normalizedOrderMethod)) {
      return res.status(400).json({
        error: 'El método de pago de esta orden no admite procesamiento mediante Wompi.',
      });
    }

    // Check if already paid
    if (order.paymentStatus === 'APPROVED' || order.orderStatus === 'CONFIRMED') {
      return res.status(400).json({
        error: 'Esta orden ya fue confirmada y pagada previamente.',
        alreadyPaid: true,
        orderNumber: order.orderNumber,
      });
    }

    // Check if stock was already released, order cancelled, or payment expired
    if (order.stockReleased || order.orderStatus === 'CANCELLED' || order.paymentStatus === 'EXPIRED') {
      return res.status(409).json({
        error: 'El inventario de esta orden fue liberado tras un intento fallido o expirado. Por favor genera una nueva orden desde el carrito.',
        stockReleased: true,
      });
    }

    // Check if expired
    if (order.paymentExpiresAt && new Date() > new Date(order.paymentExpiresAt)) {
      await expireOrderAtomically(order, 'EXPIRED_ON_PAYMENT_INIT');
      return res.status(409).json({
        error: 'El inventario de esta orden fue liberado tras un intento fallido o expirado. Por favor genera una nueva orden desde el carrito.',
        expired: true,
      });
    }

    // Validar credenciales de integridad ANTES de modificar o persistir la orden
    const config = getWompiConfig();
    const credsCheck = validateWompiCheckoutCredentials(config);
    if (!credsCheck.valid) {
      return res.status(500).json({ error: credsCheck.error });
    }

    const amountInCents = Math.round(Number(order.total) * 100);
    const currency = 'COP';

    // Generate unique payment reference: NOIR-YYYY-XXXXXX-TIMESTAMP
    const uniqueRef = `${order.orderNumber || `NOIR-${String(order._id).slice(-6).toUpperCase()}`}-${Date.now()}`;
    const integritySignature = generateIntegritySignature(uniqueRef, amountInCents, currency);
    if (!integritySignature) {
      return res.status(500).json({
        error: 'No fue posible generar la firma de integridad de Wompi.',
      });
    }

    const frontendBase = process.env.FRONTEND_URL || 'http://localhost:3000';
    const redirectUrl = `${frontendBase}/payment/status?reference=${uniqueRef}`;

    // Update order with reference and provider metadata
    order.paymentReference = uniqueRef;
    order.paymentProvider = 'WOMPI';
    order.paymentAmount = order.total;
    order.paymentCurrency = currency;
    order.paymentCreatedAt = new Date();
    order.paymentAuditTrail.push({
      eventType: 'WOMPI_TRANSACTION_PREPARED',
      provider: 'WOMPI',
      reference: uniqueRef,
      oldStatus: order.paymentStatus,
      newStatus: 'PENDING',
      timestamp: new Date(),
      details: { amountInCents, currency },
    });

    await order.save();

    const webCheckoutUrl = buildWebCheckoutUrl({
      publicKey: config.publicKey,
      reference: uniqueRef,
      amountInCents,
      currency,
      integritySignature,
      redirectUrl,
    });

    console.log(`💳 Transacción Wompi preparada para orden ${order.orderNumber}. Ref: ${uniqueRef}`);

    // Return ONLY safe public parameters to browser
    return res.json({
      publicKey: config.publicKey,
      currency,
      amountInCents,
      reference: uniqueRef,
      signature: integritySignature,
      redirectUrl,
      webCheckoutUrl,
      orderNumber: order.orderNumber,
      orderId: order._id,
      customerEmail: order.customerEmail,
      customerName: order.customerName,
      customerPhone: order.phone,
    });
  } catch (error) {
    console.error('❌ Error creando pago Wompi:', error.message);
    return res.status(500).json({ error: 'Error interno al preparar la pasarela de pago.' });
  }
});

/**
 * Validates authoritative Wompi transaction fields strictly against the stored NOIR order.
 * Checks transactionId, exact paymentReference, exact amount_in_cents, and currency COP.
 */
function validateAuthoritativeWompiTx(order, authoritativeTx, expectedTransactionId = null) {
  if (!order || !authoritativeTx || typeof authoritativeTx !== 'object') {
    return { valid: false, reason: 'Transacción autoritativa ausente o inválida.' };
  }

  const txId = authoritativeTx.id ? String(authoritativeTx.id).trim() : '';
  const txReference = authoritativeTx.reference ? String(authoritativeTx.reference).trim() : '';
  const txCurrency = authoritativeTx.currency ? String(authoritativeTx.currency).trim().toUpperCase() : '';
  const txAmount = Number(authoritativeTx.amount_in_cents);
  const expectedAmount = Math.round(Number(order.total) * 100);

  if (!txId) {
    return { valid: false, reason: 'Identificador de transacción Wompi ausente.' };
  }

  if (expectedTransactionId && txId !== String(expectedTransactionId).trim()) {
    return {
      valid: false,
      reason: 'Discrepancia en el identificador de transacción de Wompi.',
      details: { expectedTxId: String(expectedTransactionId), receivedTxId: txId },
    };
  }

  if (!order.paymentReference || txReference !== order.paymentReference) {
    return {
      valid: false,
      reason: 'Discrepancia en la referencia de pago de la orden.',
      details: { expectedReference: order.paymentReference, receivedReference: txReference },
    };
  }

  if (!Number.isFinite(txAmount) || txAmount !== expectedAmount) {
    return {
      valid: false,
      reason: 'Discrepancia en el monto de la transacción.',
      details: { expectedAmount, receivedAmount: txAmount },
    };
  }

  if (txCurrency !== 'COP') {
    return {
      valid: false,
      reason: 'Discrepancia en la moneda de la transacción (se exige COP).',
      details: { expectedCurrency: 'COP', receivedCurrency: txCurrency },
    };
  }

  return {
    valid: true,
    txId,
    txReference,
    txCurrency,
    txAmount,
    txStatus: String(authoritativeTx.status || '').trim().toUpperCase(),
    methodType: authoritativeTx.payment_method_type,
    statusMessage: authoritativeTx.status_message,
  };
}

/**
 * Unified atomic state machine for Wompi transactions (shared by webhook and browser return sync).
 * Guarantees:
 *  - Atomic conditional transitions so concurrent webhook + browser return NEVER duplicate approval/invoice/email.
 *  - Late APPROVED after cancellation or stock release is NEVER silently confirmed; flagged for manual review.
 *  - Terminal states (APPROVED, DECLINED, FAILED, VOIDED, EXPIRED, CANCELLED) cannot be downgraded by late events.
 *  - Atomic stock release executes at most once.
 */
async function applyAuthoritativeWompiTransaction(
  order,
  authoritativeTx,
  { source = 'WEBHOOK', expectedTransactionId = null } = {}
) {
  const validation = validateAuthoritativeWompiTx(order, authoritativeTx, expectedTransactionId);
  const now = new Date();

  if (!validation.valid) {
    console.warn(`🚨 Integridad Wompi rechazada (${source}): ${validation.reason}`);
    if (source === 'WEBHOOK' && order && order._id) {
      await Order.updateOne(
        { _id: order._id },
        {
          $push: {
            paymentAuditTrail: {
              eventType: 'WEBHOOK_INTEGRITY_MISMATCH_REJECTED',
              provider: 'WOMPI',
              transactionId: expectedTransactionId || (authoritativeTx && authoritativeTx.id) || null,
              reference: (authoritativeTx && authoritativeTx.reference) || order.paymentReference,
              timestamp: now,
              details: { reason: validation.reason, ...(validation.details || {}) },
            },
          },
        }
      );
    }
    return {
      ok: false,
      outcome: 'INTEGRITY_MISMATCH',
      error: validation.reason,
      order,
    };
  }

  const { txId, txReference, txCurrency, txAmount, txStatus, methodType, statusMessage } = validation;

  // -------------------------------------------------------------------------
  // 1. APPROVED: Atomic transition ONLY from active, reserved, non-cancelled state
  // -------------------------------------------------------------------------
  if (txStatus === 'APPROVED') {
    const approvedOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        paymentStatus: { $in: ['PENDING', 'PROCESSING'] },
        orderStatus: { $nin: ['CONFIRMED', 'CANCELLED', 'SHIPPED', 'DELIVERED'] },
        stockReserved: true,
        stockReleased: false,
      },
      {
        $set: {
          paymentStatus: 'APPROVED',
          orderStatus: 'CONFIRMED',
          paymentTransactionId: txId,
          paymentMethodType: methodType || order.paymentMethod,
          paidAt: now,
          paymentUpdatedAt: now,
          paymentStatusMessage: 'Transacción aprobada por Wompi.',
        },
        $push: {
          paymentAuditTrail: {
            eventType: source === 'WEBHOOK' ? 'PAYMENT_APPROVED' : 'PAYMENT_APPROVED_SYNC',
            provider: 'WOMPI',
            transactionId: txId,
            reference: txReference,
            oldStatus: order.paymentStatus,
            newStatus: 'APPROVED',
            timestamp: now,
            details: { methodType, amountInCents: txAmount, currency: txCurrency, source },
          },
        },
      },
      { new: true }
    );

    if (approvedOrder) {
      // Only the single caller that wins the atomic claim triggers invoice & email side effects
      await processApprovedOrderSideEffects(approvedOrder);
      console.log(`✅ Orden ${approvedOrder.orderNumber} confirmada y pagada atómicamente vía Wompi (${source}).`);
      return { ok: true, outcome: 'APPROVED', order: approvedOrder };
    }

    const freshOrder = (await Order.findById(order._id)) || order;

    if (freshOrder.paymentStatus === 'APPROVED') {
      console.log(`ℹ️ Orden ${freshOrder.orderNumber} ya se encuentra APPROVED. Respuesta idempotente (${source}).`);
      return { ok: true, outcome: 'ALREADY_APPROVED', order: freshOrder };
    }

    // Late approval after cancellation, expiration, or stock release:
    // NEVER confirm silently and NEVER trigger invoice/confirmation email.
    const lateReviewPayload = {
      requiresManualReview: true,
      reason: 'APPROVED_AFTER_STOCK_RELEASE_OR_CANCELLATION',
      transactionId: txId,
      reference: txReference,
      amountInCents: txAmount,
      currency: txCurrency,
      detectedAt: now,
      previousPaymentStatus: freshOrder.paymentStatus,
      previousOrderStatus: freshOrder.orderStatus,
      source,
    };

    const flaggedOrder = await Order.findOneAndUpdate(
      {
        _id: freshOrder._id,
        paymentStatus: { $ne: 'APPROVED' },
        orderStatus: { $ne: 'CONFIRMED' },
        'paymentMetadata.lateApprovalReview.transactionId': { $ne: txId },
      },
      {
        $set: {
          paymentTransactionId: txId,
          paymentUpdatedAt: now,
          paymentStatusMessage:
            'Pago aprobado tardíamente tras cancelación o liberación de inventario. Requiere revisión manual para re-asignación o reembolso.',
          'paymentMetadata.lateApprovalReview': lateReviewPayload,
        },
        $push: {
          paymentAuditTrail: {
            eventType: 'LATE_PAYMENT_APPROVED_REQUIRES_MANUAL_REVIEW',
            provider: 'WOMPI',
            transactionId: txId,
            reference: txReference,
            oldStatus: freshOrder.paymentStatus,
            newStatus: freshOrder.paymentStatus,
            timestamp: now,
            details: {
              stockReleased: freshOrder.stockReleased,
              stockReserved: freshOrder.stockReserved,
              orderStatus: freshOrder.orderStatus,
              amountInCents: txAmount,
              source,
            },
          },
        },
      },
      { new: true }
    );

    const finalReviewOrder = flaggedOrder || (await Order.findById(freshOrder._id)) || freshOrder;
    console.warn(
      `⚠️ Pago tardío APPROVED detectado en orden ${finalReviewOrder.orderNumber} (estado=${finalReviewOrder.paymentStatus}/${finalReviewOrder.orderStatus}, stockReleased=${finalReviewOrder.stockReleased}). Marcado para revisión manual.`
    );
    return {
      ok: true,
      outcome: 'LATE_APPROVAL_REQUIRES_REVIEW',
      requiresManualReview: true,
      order: finalReviewOrder,
    };
  }

  // -------------------------------------------------------------------------
  // 2. DECLINED / ERROR / VOIDED: Atomic transition ONLY from active states
  // -------------------------------------------------------------------------
  if (txStatus === 'DECLINED' || txStatus === 'ERROR' || txStatus === 'VOIDED') {
    const targetFailureStatus = txStatus === 'DECLINED' ? 'DECLINED' : 'FAILED';
    const failedOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        paymentStatus: { $in: ['PENDING', 'PROCESSING'] },
        orderStatus: { $nin: ['CONFIRMED', 'CANCELLED', 'SHIPPED', 'DELIVERED'] },
      },
      {
        $set: {
          paymentStatus: targetFailureStatus,
          paymentTransactionId: txId,
          paymentStatusMessage: statusMessage || 'Pago no aprobado por la entidad financiera.',
          paymentUpdatedAt: now,
        },
        $push: {
          paymentAuditTrail: {
            eventType: source === 'WEBHOOK' ? `PAYMENT_${txStatus}` : `PAYMENT_${txStatus}_SYNC`,
            provider: 'WOMPI',
            transactionId: txId,
            reference: txReference,
            oldStatus: order.paymentStatus,
            newStatus: targetFailureStatus,
            timestamp: now,
            details: { statusMessage, source },
          },
        },
      },
      { new: true }
    );

    if (failedOrder) {
      await releaseOrderStock(failedOrder, `WOMPI_${txStatus}`);
      console.log(`❌ Orden ${failedOrder.orderNumber}: Pago ${txStatus}. Stock reintegrado atómicamente.`);
      return { ok: true, outcome: targetFailureStatus, order: failedOrder };
    }

    const freshOrder = (await Order.findById(order._id)) || order;
    return { ok: true, outcome: 'IGNORED_TERMINAL', order: freshOrder };
  }

  // -------------------------------------------------------------------------
  // 3. PENDING: Atomic transition ONLY from PENDING -> PROCESSING (never downgrades terminal states)
  // -------------------------------------------------------------------------
  if (txStatus === 'PENDING') {
    const processingOrder = await Order.findOneAndUpdate(
      {
        _id: order._id,
        paymentStatus: 'PENDING',
        orderStatus: 'PENDING_PAYMENT',
        stockReleased: false,
      },
      {
        $set: {
          paymentStatus: 'PROCESSING',
          paymentTransactionId: txId,
          paymentUpdatedAt: now,
        },
        $push: {
          paymentAuditTrail: {
            eventType: source === 'WEBHOOK' ? 'PAYMENT_PENDING' : 'PAYMENT_PENDING_SYNC',
            provider: 'WOMPI',
            transactionId: txId,
            reference: txReference,
            oldStatus: 'PENDING',
            newStatus: 'PROCESSING',
            timestamp: now,
            details: { source },
          },
        },
      },
      { new: true }
    );

    if (processingOrder) {
      console.log(`⏳ Orden ${processingOrder.orderNumber}: Transacción en procesamiento por la red.`);
      return { ok: true, outcome: 'PROCESSING', order: processingOrder };
    }

    const freshOrder = (await Order.findById(order._id)) || order;
    return { ok: true, outcome: 'IGNORED_LATE_PENDING', order: freshOrder };
  }

  return { ok: true, outcome: 'IGNORED_UNHANDLED_STATUS', order };
}

/**
 * 📌 POST /api/payments/wompi/webhook
 * Handles transaction.updated events sent by Wompi.
 * Enforces checksum signature verification (timingSafeEqual), event filtering,
 * authoritative server-side Wompi verification, and atomic idempotent transitions.
 */
router.post('/wompi/webhook', async (req, res) => {
  try {
    const eventBody = req.body;

    if (!eventBody || typeof eventBody !== 'object' || !eventBody.event || !eventBody.data) {
      return res.status(400).json({ error: 'Estructura del webhook no reconocida.' });
    }

    // 1. Verify webhook signature / checksum BEFORE processing or ignoring any event
    const checksumResult = verifyWebhookChecksum(eventBody);
    if (!checksumResult.valid) {
      console.warn('🚨 Webhook rechazado por firma inválida:', checksumResult.error);
      return res.status(401).json({ error: 'Firma de autenticidad del webhook inválida.' });
    }

    // 2. Ignore valid non-transaction events with HTTP 200 to prevent unnecessary Wompi retries
    if (eventBody.event !== 'transaction.updated') {
      return res.status(200).json({
        message: 'Evento válido ignorado (tipo de evento no procesado).',
        ignored: true,
        event: eventBody.event,
      });
    }

    const tx = eventBody.data.transaction;
    if (!tx || typeof tx !== 'object' || !tx.id || !tx.reference) {
      return res.status(400).json({ error: 'Datos de transacción incompletos en el webhook.' });
    }

    const { id: transactionId, status: transactionStatus, reference } = tx;
    console.log(`🔔 Webhook Wompi recibido: Evento=${eventBody.event}, TxId=${transactionId}, Ref=${reference}, Status=${transactionStatus}`);

    // 3. Locate the corresponding NOIR order
    const order = await Order.findOne({ paymentReference: reference });
    if (!order) {
      console.warn(`⚠️ Orden NOIR no encontrada para la referencia ${reference}`);
      return res.status(404).json({ error: 'Orden no encontrada para la referencia provista.' });
    }

    // 4. Verify transaction authoritatively against Wompi API when private key is configured
    const config = getWompiConfig();
    let authoritativeTx = tx;
    if (config.privateKey) {
      const verifiedTx = await fetchTransactionFromWompi(transactionId);
      if (!verifiedTx) {
        return res.status(502).json({
          error: 'No fue posible verificar autoritativamente la transacción con Wompi. Reintentar.',
        });
      }
      authoritativeTx = verifiedTx;
    }

    // 5. Apply atomic, idempotent state transition
    const result = await applyAuthoritativeWompiTransaction(order, authoritativeTx, {
      source: 'WEBHOOK',
      expectedTransactionId: transactionId,
    });

    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }

    const finalOrder = result.order;
    if (result.outcome === 'ALREADY_APPROVED') {
      return res.status(200).json({
        message: 'Evento recibido e ignorado por idempotencia (orden ya aprobada).',
        alreadyApproved: true,
        orderNumber: finalOrder.orderNumber,
        paymentStatus: finalOrder.paymentStatus,
        orderStatus: finalOrder.orderStatus,
      });
    }

    if (result.outcome === 'LATE_APPROVAL_REQUIRES_REVIEW') {
      return res.status(200).json({
        message: 'Pago aprobado tardíamente registrado para revisión manual (inventario ya liberado o orden cancelada).',
        requiresManualReview: true,
        orderNumber: finalOrder.orderNumber,
        paymentStatus: finalOrder.paymentStatus,
        orderStatus: finalOrder.orderStatus,
      });
    }

    return res.status(200).json({
      message: 'Webhook procesado exitosamente',
      outcome: result.outcome,
      orderNumber: finalOrder.orderNumber,
      paymentStatus: finalOrder.paymentStatus,
      orderStatus: finalOrder.orderStatus,
    });
  } catch (error) {
    console.error('❌ Error procesando webhook de Wompi:', error.message);
    return res.status(500).json({ error: 'Error interno al procesar webhook.' });
  }
});

/**
 * 📌 GET /api/payments/:orderId
 * Authoritatively retrieves payment and order status for checkout status screens.
 */
router.get('/:orderId', async (req, res) => {
  try {
    // Rechazo absoluto de credenciales en parámetros URL
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    const { orderId } = req.params;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ error: 'ID de orden inválido.' });
    }

    const order = await Order.findById(orderId).populate('products.productId', 'nombre precio imagen');
    if (!order) {
      return res.status(404).json({ error: 'Orden no encontrada.' });
    }

    // Autorización estricta: X-Guest-Token para invitados, Bearer JWT del propietario (o admin) para registrados
    const authResult = await authorizeOrderAccess(req, order);
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }

    // Check expiration on access (atomic to prevent race with simultaneous Wompi approval)
    let currentOrder = order;
    if (
      currentOrder.paymentStatus === 'PENDING' &&
      currentOrder.paymentExpiresAt &&
      new Date() > new Date(currentOrder.paymentExpiresAt)
    ) {
      currentOrder = await expireOrderAtomically(currentOrder, 'EXPIRED_ON_STATUS_CHECK');
    }

    return res.json({
      orderId: currentOrder._id,
      orderNumber: currentOrder.orderNumber,
      total: currentOrder.total,
      subtotal: currentOrder.subtotal,
      shippingCost: currentOrder.shippingCost,
      city: currentOrder.city,
      customerName: currentOrder.customerName,
      customerEmail: currentOrder.customerEmail,
      phone: currentOrder.phone,
      shippingAddress: currentOrder.shippingAddress,
      paymentMethod: currentOrder.paymentMethod,
      paymentProvider: currentOrder.paymentProvider,
      paymentStatus: currentOrder.paymentStatus,
      orderStatus: currentOrder.orderStatus,
      paymentReference: currentOrder.paymentReference,
      paymentTransactionId: currentOrder.paymentTransactionId,
      paymentStatusMessage: currentOrder.paymentStatusMessage,
      paidAt: currentOrder.paidAt,
      paymentExpiresAt: currentOrder.paymentExpiresAt,
      brebReference: currentOrder.brebReference,
      requiresManualReview: Boolean(
        currentOrder.paymentMetadata &&
          currentOrder.paymentMetadata.lateApprovalReview &&
          currentOrder.paymentMetadata.lateApprovalReview.requiresManualReview
      ),
      items: (currentOrder.products || []).map((p) => ({
        productId: p.productId?._id || p.productId,
        nombre: p.nombre || p.productId?.nombre || 'Prenda NOIR',
        cantidad: p.quantity,
        talla: p.talla,
        color: p.color,
        precio: p.unitPrice,
        subtotal: p.lineTotal,
      })),
    });
  } catch (error) {
    console.error('❌ Error consultando pago por orden:', error.message);
    return res.status(500).json({ error: 'Error al consultar estado de la orden.' });
  }
});

/**
 * Authoritative synchronization helper: queries Wompi transaction and updates order state
 * through the same atomic state machine used by the webhook.
 */
async function syncOrderWithWompiTx(order, wompiTx, expectedTransactionId = null) {
  if (!order || !wompiTx) return order;
  const result = await applyAuthoritativeWompiTransaction(order, wompiTx, {
    source: 'SYNC',
    expectedTransactionId: expectedTransactionId || wompiTx.id || null,
  });
  return result.order || order;
}

/**
 * 📌 GET /api/payments/status/by-reference/:reference
 * Looks up order status by Wompi payment reference.
 * Optionally synchronizes with Wompi if transactionId is passed via query.
 */
router.get('/status/by-reference/:reference', async (req, res) => {
  try {
    // Rechazo absoluto de credenciales en parámetros URL
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    const { reference } = req.params;
    if (!reference) {
      return res.status(400).json({ error: 'Referencia requerida.' });
    }

    let order = await Order.findOne({ paymentReference: reference });
    if (!order) {
      return res.status(404).json({ error: 'No se encontró una orden con dicha referencia.' });
    }

    // If transactionId query param provided and order not yet approved, sync with Wompi
    const queryTxId = req.query.id || req.query.transactionId || order.paymentTransactionId;
    if (queryTxId && order.paymentStatus !== 'APPROVED') {
      const wompiTx = await fetchTransactionFromWompi(queryTxId);
      if (wompiTx) {
        order = await syncOrderWithWompiTx(order, wompiTx, queryTxId);
      }
    }

    // Mantener compatibilidad con redirección Wompi: PII solo se entrega si el solicitante está autorizado
    const authResult = await authorizeOrderAccess(req, order);
    return res.json(buildPaymentStatusPayload(order, authResult.ok));
  } catch (error) {
    console.error('❌ Error consultando pago por referencia:', error.message);
    return res.status(500).json({ error: 'Error al consultar estado por referencia.' });
  }
});

/**
 * 📌 GET /api/payments/status/by-transaction/:transactionId
 * Looks up order status by Wompi transaction ID and authoritatively synchronizes with Wompi API.
 */
router.get('/status/by-transaction/:transactionId', async (req, res) => {
  try {
    // Rechazo absoluto de credenciales en parámetros URL
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    const { transactionId } = req.params;
    if (!transactionId) {
      return res.status(400).json({ error: 'ID de transacción requerido.' });
    }

    let order = await Order.findOne({ paymentTransactionId: transactionId });
    let wompiTx = null;

    // Fetch fresh status from Wompi if order is not found or not yet approved
    if (!order || order.paymentStatus !== 'APPROVED') {
      wompiTx = await fetchTransactionFromWompi(transactionId);
      if (wompiTx && wompiTx.reference) {
        if (!order) {
          order = await Order.findOne({ paymentReference: wompiTx.reference });
        }
        if (order) {
          order = await syncOrderWithWompiTx(order, wompiTx, transactionId);
        }
      }
    }

    if (!order) {
      return res.status(404).json({ error: 'No se encontró una orden con dicha transacción.' });
    }

    // Mantener compatibilidad con redirección Wompi: PII solo se entrega si el solicitante está autorizado
    const authResult = await authorizeOrderAccess(req, order);
    return res.json(buildPaymentStatusPayload(order, authResult.ok, transactionId));
  } catch (error) {
    console.error('❌ Error consultando pago por transacción:', error.message);
    return res.status(500).json({ error: 'Error al consultar estado por transacción.' });
  }
});

/**
 * 📌 POST /api/payments/breb/submit-proof
 * Submits transfer voucher or transaction reference for manual Bre-B review.
 * Does NOT set APPROVED (preserves security and human verification).
 */
router.post('/breb/submit-proof', async (req, res) => {
  try {
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    // Extraer únicamente campos permitidos; nunca confiar en userId del body
    const { orderId, brebReference, brebProof } = req.body;

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ error: 'Identificador de orden inválido.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ error: 'Orden no encontrada.' });
    }

    // Autorización estricta sobre la orden (propietario JWT, invitado X-Guest-Token o admin)
    const authResult = await authorizeOrderAccess(req, order);
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }

    if (order.paymentStatus === 'APPROVED' || order.orderStatus === 'CONFIRMED') {
      return res.status(400).json({ error: 'Esta orden ya fue aprobada y pagada.' });
    }

    if (order.stockReleased || order.orderStatus === 'CANCELLED' || order.paymentStatus === 'EXPIRED') {
      return res.status(409).json({
        error: 'Esta orden fue cancelada o expiró y no admite nuevos comprobantes.',
      });
    }

    if (order.paymentMethod !== 'BREB') {
      return res.status(400).json({
        error: 'El comprobante Bre-B solo aplica para órdenes creadas con método de pago Bre-B.',
      });
    }

    const cleanRef = typeof brebReference === 'string' ? brebReference.trim() : '';
    const cleanProof = typeof brebProof === 'string' ? brebProof.trim() : '';
    if (!cleanRef) {
      return res.status(400).json({ error: 'La referencia del comprobante Bre-B es obligatoria.' });
    }

    // Evitar duplicaciones de comprobantes sobre la misma orden
    const hasExistingProof =
      Boolean(order.brebReference && String(order.brebReference).trim()) ||
      (Array.isArray(order.paymentAuditTrail) &&
        order.paymentAuditTrail.some((ev) => ev && ev.eventType === 'BREB_PROOF_SUBMITTED'));
    if (hasExistingProof) {
      return res.status(409).json({
        error: 'Ya existe un comprobante Bre-B registrado para esta orden en proceso de verificación.',
        duplicate: true,
      });
    }

    order.paymentMethod = 'BREB';
    order.paymentProvider = 'MANUAL_BREB';
    order.paymentStatus = 'PENDING';
    order.orderStatus = 'PENDING_PAYMENT';
    order.brebReference = cleanRef;
    order.brebProof = cleanProof;
    order.paymentUpdatedAt = new Date();

    order.paymentAuditTrail.push({
      eventType: 'BREB_PROOF_SUBMITTED',
      provider: 'MANUAL_BREB',
      reference: order.orderNumber,
      oldStatus: order.paymentStatus,
      newStatus: 'PENDING',
      timestamp: new Date(),
      details: { brebReference: cleanRef, brebProof: cleanProof, submittedBy: authResult.mode },
    });

    await order.save();

    console.log(`📲 Comprobante Bre-B recibido para orden ${order.orderNumber}.`);

    return res.json({
      message: 'Comprobante recibido exitosamente. Tu orden se encuentra en proceso de verificación por nuestro equipo.',
      orderNumber: order.orderNumber,
      orderId: order._id,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
    });
  } catch (error) {
    console.error('❌ Error recibiendo comprobante Bre-B:', error.message);
    return res.status(500).json({ error: 'Error al registrar comprobante Bre-B.' });
  }
});

/**
 * 📌 POST /api/payments/breb/verify/:orderId
 * Administrative verification endpoint to confirm or decline manual Bre-B payments.
 * Protected with authMiddleware and admin authorization check.
 */
router.post('/breb/verify/:orderId', authMiddleware, async (req, res) => {
  try {
    // Rechazo absoluto de credenciales en parámetros URL
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    const { orderId } = req.params;
    const { approved, notes } = req.body;

    // 1. Authorize: Verify requesting user is admin
    const adminUser = await User.findById(req.user);
    const isAdmin =
      adminUser &&
      (adminUser.role === 'admin' ||
        adminUser.isAdmin === true ||
        (process.env.ADMIN_EMAIL && adminUser.email === process.env.ADMIN_EMAIL));

    if (!isAdmin) {
      return res.status(403).json({
        error: 'Acceso denegado: Privilegios de administrador requeridos para verificar pagos.',
      });
    }

    if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ error: 'Identificador de orden inválido.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ error: 'Orden no encontrada.' });
    }

    // 2. Validate payment method is BREB
    if (order.paymentMethod !== 'BREB') {
      return res.status(400).json({
        error: 'La orden no corresponde al método de pago manual Bre-B.',
      });
    }

    // 3. Prevent duplicate approval or altering already confirmed orders
    if (order.paymentStatus === 'APPROVED' || order.orderStatus === 'CONFIRMED') {
      return res.status(400).json({
        error: 'Esta orden ya fue aprobada y confirmada previamente.',
        alreadyApproved: true,
      });
    }

    // 4. Must be in PENDING or PROCESSING state
    if (order.paymentStatus !== 'PENDING' && order.paymentStatus !== 'PROCESSING') {
      return res.status(400).json({
        error: `No se puede verificar una orden en estado ${order.paymentStatus}.`,
      });
    }

    if (approved) {
      order.paymentStatus = 'APPROVED';
      order.orderStatus = 'CONFIRMED';
      order.brebVerifiedAt = new Date();
      order.brebVerifiedBy = adminUser._id;
      order.paidAt = new Date();
      order.paymentStatusMessage = notes || 'Pago verificado manualmente mediante Bre-B.';

      order.paymentAuditTrail.push({
        eventType: 'BREB_PAYMENT_VERIFIED_APPROVED',
        provider: 'MANUAL_BREB',
        reference: order.orderNumber,
        oldStatus: 'PENDING',
        newStatus: 'APPROVED',
        timestamp: new Date(),
        details: { notes, adminUserId: adminUser._id },
      });

      await order.save();
      await processApprovedOrderSideEffects(order);

      return res.json({
        message: '✅ Pago Bre-B aprobado exitosamente.',
        orderNumber: order.orderNumber,
        paymentStatus: order.paymentStatus,
      });
    } else {
      order.paymentStatus = 'DECLINED';
      order.paymentStatusMessage = notes || 'Comprobante Bre-B no verificado o inválido.';
      await releaseOrderStock(order, 'BREB_REJECTED_MANUAL');

      order.paymentAuditTrail.push({
        eventType: 'BREB_PAYMENT_VERIFIED_DECLINED',
        provider: 'MANUAL_BREB',
        reference: order.orderNumber,
        oldStatus: 'PENDING',
        newStatus: 'DECLINED',
        timestamp: new Date(),
        details: { notes, adminUserId: adminUser._id },
      });

      await order.save();

      return res.json({
        message: '❌ Pago Bre-B marcado como no aprobado. Stock compensado.',
        orderNumber: order.orderNumber,
        paymentStatus: order.paymentStatus,
      });
    }
  } catch (error) {
    console.error('❌ Error verificando orden Bre-B:', error.message);
    return res.status(500).json({ error: 'Error al verificar orden Bre-B.' });
  }
});

module.exports = router;
