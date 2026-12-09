const Product = require('../models/Product');
const Order = require('../models/Order');

/**
 * NOIR Stock Service
 * Provides atomic, idempotent inventory reservation and safe compensation/release.
 * Guarantees zero negative stock, zero overselling, and zero double-release.
 */

/**
 * Atomically reserves stock for a list of authoritative products.
 * Uses conditional atomic updates ({ stock: { $gte: quantity } }).
 * If any item fails, automatically rolls back all previously decremented items.
 */
async function reserveStock(authoritativeProducts) {
  const decrementedProducts = [];

  for (const item of authoritativeProducts) {
    const updated = await Product.findOneAndUpdate(
      { _id: item.productId, stock: { $gte: item.quantity } },
      { $inc: { stock: -item.quantity } },
      { new: true }
    );

    if (!updated) {
      // Rollback previous decrements in this transaction
      for (const rollback of decrementedProducts) {
        await Product.findByIdAndUpdate(rollback.productId, {
          $inc: { stock: rollback.quantity },
        });
      }

      return {
        success: false,
        failedItem: item,
      };
    }

    decrementedProducts.push(item);
  }

  return {
    success: true,
    decrementedProducts,
  };
}

/**
 * Atomically and idempotently releases reserved stock back into available inventory
 * for cancelled, declined, or expired orders.
 * Uses a conditional atomic findOneAndUpdate claim so concurrent requests can NEVER
 * increment inventory twice or release stock for an APPROVED / CONFIRMED order.
 */
async function releaseOrderStock(order, reason = 'PAYMENT_FAILED_OR_EXPIRED') {
  if (!order || !order._id) return false;

  // Fast-path guard in memory before DB round-trip
  if (order.stockReleased || !order.stockReserved) {
    return false;
  }

  // Atomic conditional claim in MongoDB: only one concurrent caller can win this update
  const claimedOrder = await Order.findOneAndUpdate(
    {
      _id: order._id,
      stockReserved: true,
      stockReleased: false,
      paymentStatus: { $ne: 'APPROVED' },
      orderStatus: { $ne: 'CONFIRMED' },
    },
    {
      $set: {
        stockReleased: true,
        stockReserved: false,
      },
      $push: {
        paymentAuditTrail: {
          eventType: 'STOCK_COMPENSATION_RELEASED',
          provider: order.paymentProvider || 'NONE',
          reference: order.paymentReference || order.orderNumber,
          timestamp: new Date(),
          details: { reason },
        },
      },
    },
    { new: true }
  );

  if (!claimedOrder) {
    return false;
  }

  const productsToRelease = Array.isArray(claimedOrder.products)
    ? claimedOrder.products
    : Array.isArray(order.products)
      ? order.products
      : [];

  for (const item of productsToRelease) {
    const pid = item.productId?._id || item.productId;
    const qty = Number(item.quantity) || 1;
    if (!pid || qty <= 0) continue;

    await Product.findByIdAndUpdate(pid, {
      $inc: { stock: qty },
    });
  }

  // Keep caller's in-memory reference aligned with atomic persisted flags
  order.stockReleased = true;
  order.stockReserved = false;

  return true;
}

module.exports = {
  reserveStock,
  releaseOrderStock,
};
