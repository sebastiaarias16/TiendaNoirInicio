// routes/invoiceRoutes.js
const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const Order = require('../models/Order');
const User = require('../models/User');
const generateInvoicePDF = require('../utils/generateInvoicePDF');
const sendInvoiceEmail = require('../utils/sendInvoiceEmail');
const {
  URL_TOKEN_FORBIDDEN_MESSAGE,
  hasUrlTokenParam,
  authorizeOrderAccess,
} = require('../utils/orderAuthorization');

const INVOICES_DIR = path.resolve(__dirname, '../invoices');
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

/**
 * Resuelve de forma segura la ruta física del PDF exclusivamente a partir de un ObjectId válido.
 * Impide path traversal y cualquier manipulación de nombre de archivo.
 */
function resolveSafeInvoicePath(orderId) {
  const idStr = String(orderId || '');
  if (!OBJECT_ID_REGEX.test(idStr)) {
    return null;
  }

  const fileName = `factura-${idStr}.pdf`;
  const resolvedPath = path.resolve(INVOICES_DIR, fileName);

  // Defensa en profundidad: confirmar que la ruta resuelta permanece dentro de INVOICES_DIR
  if (!resolvedPath.startsWith(INVOICES_DIR + path.sep)) {
    return null;
  }

  return { fileName, resolvedPath };
}

function buildSafeAttachmentFilename(order) {
  const rawLabel = (order && (order.orderNumber || String(order._id))) || 'NOIR';
  const safeLabel = String(rawLabel).replace(/[^A-Za-z0-9_-]/g, '');
  return `factura-${safeLabel || 'NOIR'}.pdf`;
}

/**
 * 📌 GET /api/invoice/generate-invoice/:orderId
 * Genera la factura PDF en disco (y envía correo si aplica) únicamente para solicitantes autorizados.
 * No expone rutas internas del servidor ni rutas estáticas públicas.
 */
router.get('/generate-invoice/:orderId', async (req, res) => {
  try {
    // 1. RECHAZO ABSOLUTO: Si req.query contiene la propiedad 'token', rechazar de inmediato
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    const { orderId } = req.params;
    const safePath = resolveSafeInvoicePath(orderId);
    if (!safePath) {
      return res.status(400).json({ error: 'Identificador de orden inválido.' });
    }

    const order = await Order.findById(orderId).populate('products.productId');
    if (!order) return res.status(404).json({ error: 'Orden no encontrada.' });

    // 2. Autorización unificada:
    // - Órdenes de invitado: exclusivamente cabecera X-Guest-Token (o admin).
    // - Órdenes de usuario registrado: Bearer JWT del propietario (o admin).
    const authResult = await authorizeOrderAccess(req, order);
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }

    // 3. Resolver datos del cliente según tipo de orden (Invitado vs Registrado)
    let customerName = order.customerName || 'Cliente NOIR';
    let customerEmail = order.customerEmail || '';
    let customerAddress = order.shippingAddress || 'Bogotá D.C.';
    let customerCity = order.city || 'Bogotá';

    if (!order.isGuest && order.userId) {
      const user = await User.findById(order.userId);
      if (user) {
        customerName = user.name || customerName;
        customerEmail = user.email || customerEmail;
        customerAddress = user.address || customerAddress;
      }
    }

    // 4. Datos autoritativos para la factura
    const orderData = {
      orderId: order._id,
      orderNumber: order.orderNumber,
      customerName,
      customerEmail,
      customerAddress,
      customerCity,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      paidAt: order.paidAt,
      items: (order.products || []).map((p) => ({
        name: p.nombre || p.productId?.nombre || 'Prenda NOIR',
        size: p.talla || '-',
        color: p.color || '-',
        quantity: p.quantity,
        price: p.unitPrice || p.productId?.precio || 0,
      })),
      subtotal: order.subtotal || order.total,
      shipping: order.shippingCost || 0,
      total: order.total,
    };

    // 5. Asegurar existencia del directorio de facturas y generar PDF en ruta canónica segura
    if (!fs.existsSync(INVOICES_DIR)) {
      fs.mkdirSync(INVOICES_DIR, { recursive: true });
    }

    const orderSafePath = resolveSafeInvoicePath(order._id);
    if (!orderSafePath) {
      return res.status(500).json({ error: 'No fue posible preparar el archivo de factura.' });
    }

    await generateInvoicePDF(orderData, orderSafePath.resolvedPath);

    let emailDispatched = false;
    if (customerEmail) {
      try {
        await sendInvoiceEmail(customerEmail, customerName, orderSafePath.resolvedPath);
        emailDispatched = true;
      } catch (_) {
        // Fallo de SMTP nunca debe invalidar el PDF generado ni bloquear la descarga autenticada
        console.warn('⚠️ Factura PDF generada, pero el envío por correo no estuvo disponible.');
      }
    }

    return res.json({
      message: emailDispatched
        ? 'Factura generada y enviada al correo.'
        : 'Factura PDF generada y disponible para descarga.',
      downloadEndpoint: `/api/invoice/download/${order._id}`,
    });
  } catch (error) {
    console.error('❌ Error en generate-invoice:', error.message);
    return res.status(500).json({ error: 'Error al generar o enviar la factura.' });
  }
});

/**
 * 📌 GET /api/invoice/download/:orderId
 * Descarga autenticada del PDF de factura correspondiente a la orden autorizada.
 * - Exige X-Guest-Token (invitado), Bearer JWT propietario (registrado) o JWT admin.
 * - Bloquea path traversal, nombres manipulados y fuga de rutas internas.
 * - Devuelve Content-Type: application/pdf y Content-Disposition: attachment.
 */
router.get('/download/:orderId', async (req, res) => {
  try {
    if (hasUrlTokenParam(req)) {
      return res.status(400).json({ error: URL_TOKEN_FORBIDDEN_MESSAGE });
    }

    const { orderId } = req.params;
    const requestedSafePath = resolveSafeInvoicePath(orderId);
    if (!requestedSafePath) {
      return res.status(400).json({ error: 'Identificador de orden o ruta de factura inválida.' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ error: 'Orden no encontrada.' });
    }

    const authResult = await authorizeOrderAccess(req, order);
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }

    // Confirmar estrictamente que el archivo solicitado corresponde a la orden autorizada
    const authorizedSafePath = resolveSafeInvoicePath(order._id);
    if (!authorizedSafePath || authorizedSafePath.resolvedPath !== requestedSafePath.resolvedPath) {
      return res.status(403).json({ error: 'El archivo solicitado no corresponde a la orden autorizada.' });
    }

    // Verificar existencia física controlada sin revelar rutas del servidor
    let stats = null;
    try {
      stats = fs.statSync(authorizedSafePath.resolvedPath);
    } catch (_) {
      stats = null;
    }

    if (!stats || !stats.isFile()) {
      return res.status(404).json({
        error: 'El archivo PDF de la factura aún no se encuentra disponible para esta orden.',
      });
    }

    const attachmentFilename = buildSafeAttachmentFilename(order);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${attachmentFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    const stream = fs.createReadStream(authorizedSafePath.resolvedPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Error al leer el archivo PDF de la factura.' });
      } else {
        res.end();
      }
    });

    return stream.pipe(res);
  } catch (error) {
    console.error('❌ Error en download invoice:', error.message);
    return res.status(500).json({ error: 'Error interno al descargar la factura.' });
  }
});

// Rechazar cualquier intento de segmentos adicionales o path traversal en /download/*
router.get('/download/*', (req, res) => {
  return res.status(400).json({ error: 'Ruta de descarga de factura inválida.' });
});

module.exports = router;
