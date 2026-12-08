import React, { StrictMode } from 'react';
import { render, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PaymentStatus from './PaymentStatus';
import { CartProvider, CartContext } from '../CartContext';
import * as api from '../api/api';

jest.mock('../api/api', () => ({
  getPaymentStatus: jest.fn(),
  getPaymentStatusByReference: jest.fn(),
  getPaymentStatusByTransactionId: jest.fn(),
  downloadInvoicePdf: jest.fn(),
}));

const SAMPLE_CART_ITEM = {
  _id: '6745a1b2c3d4e5f601234501',
  nombre: 'Camiseta Hombre',
  precio: 89900,
  stock: 10,
  selectedSize: 'M',
  selectedColor: 'Negro',
  quantity: 1,
  cartKey: '6745a1b2c3d4e5f601234501_M_Negro',
};

describe('PaymentStatus — Estabilidad de efectos y limpieza controlada del carrito', () => {
  let consoleErrorSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  test('1. Orden APPROVED: limpia el carrito una sola vez y no dispara Maximum update depth exceeded', async () => {
    localStorage.setItem('cartItems', JSON.stringify([SAMPLE_CART_ITEM]));
    const clearCartSpy = jest.fn();

    api.getPaymentStatusByReference.mockResolvedValue({
      orderId: '6745a888c3d4e5f601234801',
      orderNumber: 'NOIR-2026-8001',
      paymentStatus: 'APPROVED',
      orderStatus: 'CONFIRMED',
      paymentMethod: 'CARD',
      paymentProvider: 'WOMPI',
      paymentReference: 'REF-APPROVED-1',
      total: 89900,
    });

    const { findByText } = render(
      <CartContext.Provider value={{ clearCart: clearCartSpy }}>
        <MemoryRouter initialEntries={['/payment/status?reference=REF-APPROVED-1']}>
          <Routes>
            <Route path="/payment/status" element={<PaymentStatus />} />
          </Routes>
        </MemoryRouter>
      </CartContext.Provider>
    );

    expect(await findByText(/PAGO APROBADO EXITOSAMENTE/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(clearCartSpy).toHaveBeenCalledTimes(1);
    });

    const maxDepthErrors = consoleErrorSpy.mock.calls.filter((call) =>
      String(call[0] || '').includes('Maximum update depth exceeded')
    );
    expect(maxDepthErrors).toHaveLength(0);
  });

  test('2. Orden PENDING: conserva el carrito intacto sin llamar clearCart', async () => {
    const clearCartSpy = jest.fn();

    api.getPaymentStatusByReference.mockResolvedValue({
      orderId: '6745a888c3d4e5f601234802',
      orderNumber: 'NOIR-2026-8002',
      paymentStatus: 'PENDING',
      orderStatus: 'PENDING_PAYMENT',
      paymentMethod: 'NEQUI',
      paymentProvider: 'WOMPI',
      paymentReference: 'REF-PENDING-1',
      total: 89900,
    });

    const { findByText } = render(
      <CartContext.Provider value={{ clearCart: clearCartSpy }}>
        <MemoryRouter initialEntries={['/payment/status?reference=REF-PENDING-1']}>
          <Routes>
            <Route path="/payment/status" element={<PaymentStatus />} />
          </Routes>
        </MemoryRouter>
      </CartContext.Provider>
    );

    expect(await findByText(/PAGO EN PROCESO DE VALIDACIÓN/i)).toBeInTheDocument();
    expect(clearCartSpy).not.toHaveBeenCalled();
  });

  test('3. Orden DECLINED: conserva el carrito intacto sin llamar clearCart', async () => {
    const clearCartSpy = jest.fn();

    api.getPaymentStatusByReference.mockResolvedValue({
      orderId: '6745a888c3d4e5f601234803',
      orderNumber: 'NOIR-2026-8003',
      paymentStatus: 'DECLINED',
      orderStatus: 'CANCELLED',
      paymentMethod: 'CARD',
      paymentProvider: 'WOMPI',
      paymentReference: 'REF-DECLINED-1',
      total: 89900,
    });

    const { findByText } = render(
      <CartContext.Provider value={{ clearCart: clearCartSpy }}>
        <MemoryRouter initialEntries={['/payment/status?reference=REF-DECLINED-1']}>
          <Routes>
            <Route path="/payment/status" element={<PaymentStatus />} />
          </Routes>
        </MemoryRouter>
      </CartContext.Provider>
    );

    expect(await findByText(/PAGO NO COMPLETADO/i)).toBeInTheDocument();
    expect(clearCartSpy).not.toHaveBeenCalled();
  });

  test('4. Orden EXPIRED: conserva el carrito intacto sin llamar clearCart', async () => {
    const clearCartSpy = jest.fn();

    api.getPaymentStatusByReference.mockResolvedValue({
      orderId: '6745a888c3d4e5f601234804',
      orderNumber: 'NOIR-2026-8004',
      paymentStatus: 'EXPIRED',
      orderStatus: 'CANCELLED',
      paymentMethod: 'CARD',
      paymentProvider: 'WOMPI',
      paymentReference: 'REF-EXPIRED-1',
      total: 89900,
    });

    const { findByText } = render(
      <CartContext.Provider value={{ clearCart: clearCartSpy }}>
        <MemoryRouter initialEntries={['/payment/status?reference=REF-EXPIRED-1']}>
          <Routes>
            <Route path="/payment/status" element={<PaymentStatus />} />
          </Routes>
        </MemoryRouter>
      </CartContext.Provider>
    );

    expect(await findByText(/PAGO NO COMPLETADO/i)).toBeInTheDocument();
    expect(clearCartSpy).not.toHaveBeenCalled();
  });

  test('5. Re-renderizados adicionales y StrictMode con CartProvider real: sin bucles ni duplicación', async () => {
    localStorage.setItem('cartItems', JSON.stringify([SAMPLE_CART_ITEM]));

    api.getPaymentStatusByReference.mockResolvedValue({
      orderId: '6745a888c3d4e5f601234805',
      orderNumber: 'NOIR-2026-8005',
      paymentStatus: 'APPROVED',
      orderStatus: 'CONFIRMED',
      paymentMethod: 'CARD',
      paymentProvider: 'WOMPI',
      paymentReference: 'REF-STRICT-1',
      total: 89900,
    });

    const { findByText, rerender } = render(
      <StrictMode>
        <CartProvider>
          <MemoryRouter initialEntries={['/payment/status?reference=REF-STRICT-1']}>
            <Routes>
              <Route path="/payment/status" element={<PaymentStatus />} />
            </Routes>
          </MemoryRouter>
        </CartProvider>
      </StrictMode>
    );

    expect(await findByText(/PAGO APROBADO EXITOSAMENTE/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem('cartItems') || '[]')).toHaveLength(0);
    });

    // Forzar re-render adicional
    rerender(
      <StrictMode>
        <CartProvider>
          <MemoryRouter initialEntries={['/payment/status?reference=REF-STRICT-1']}>
            <Routes>
              <Route path="/payment/status" element={<PaymentStatus />} />
            </Routes>
          </MemoryRouter>
        </CartProvider>
      </StrictMode>
    );

    const maxDepthErrors = consoleErrorSpy.mock.calls.filter((call) =>
      String(call[0] || '').includes('Maximum update depth exceeded')
    );
    expect(maxDepthErrors).toHaveLength(0);
  });

  test('6. Cambio entre órdenes: limpia cada orden APPROVED una sola vez y respeta PENDING', async () => {
    const clearCartSpy = jest.fn();
    let navigateFn = null;

    api.getPaymentStatusByReference.mockImplementation(async (ref) => {
      if (ref === 'REF-ORD-A') {
        return {
          orderId: '6745a888c3d4e5f601234811',
          orderNumber: 'NOIR-2026-A',
          paymentStatus: 'APPROVED',
          orderStatus: 'CONFIRMED',
          paymentMethod: 'CARD',
          paymentProvider: 'WOMPI',
          paymentReference: 'REF-ORD-A',
          total: 89900,
        };
      }
      if (ref === 'REF-ORD-B') {
        return {
          orderId: '6745a888c3d4e5f601234812',
          orderNumber: 'NOIR-2026-B',
          paymentStatus: 'PENDING',
          orderStatus: 'PENDING_PAYMENT',
          paymentMethod: 'NEQUI',
          paymentProvider: 'WOMPI',
          paymentReference: 'REF-ORD-B',
          total: 99900,
        };
      }
      return {
        orderId: '6745a888c3d4e5f601234813',
        orderNumber: 'NOIR-2026-C',
        paymentStatus: 'APPROVED',
        orderStatus: 'CONFIRMED',
        paymentMethod: 'CARD',
        paymentProvider: 'WOMPI',
        paymentReference: 'REF-ORD-C',
        total: 129900,
      };
    });

    const { useNavigate } = require('react-router-dom');
    const NavHelper = () => {
      navigateFn = useNavigate();
      return null;
    };

    const { findByText, findAllByText } = render(
      <CartContext.Provider value={{ clearCart: clearCartSpy }}>
        <MemoryRouter initialEntries={['/payment/status?reference=REF-ORD-A']}>
          <NavHelper />
          <Routes>
            <Route path="/payment/status" element={<PaymentStatus />} />
          </Routes>
        </MemoryRouter>
      </CartContext.Provider>
    );

    expect((await findAllByText(/NOIR-2026-A/i)).length).toBeGreaterThan(0);
    await waitFor(() => expect(clearCartSpy).toHaveBeenCalledTimes(1));

    // Cambiar a Orden B (PENDING): NO debe volver a limpiar
    await act(async () => {
      navigateFn('/payment/status?reference=REF-ORD-B');
    });
    expect(await findByText(/PAGO EN PROCESO DE VALIDACIÓN/i)).toBeInTheDocument();
    expect(clearCartSpy).toHaveBeenCalledTimes(1);

    // Cambiar a Orden C (APPROVED distinta): limpia exactamente una vez más (total 2)
    await act(async () => {
      navigateFn('/payment/status?reference=REF-ORD-C');
    });
    expect((await findAllByText(/NOIR-2026-C/i)).length).toBeGreaterThan(0);
    await waitFor(() => expect(clearCartSpy).toHaveBeenCalledTimes(2));
  });

  test('7. Muestra etiqueta exacta del método de pago (Bre-B no se etiqueta como Wompi)', async () => {
    const clearCartSpy = jest.fn();

    api.getPaymentStatus.mockResolvedValueOnce({
      orderId: '6745a888c3d4e5f601234820',
      orderNumber: 'NOIR-2026-BREB',
      paymentStatus: 'APPROVED',
      orderStatus: 'CONFIRMED',
      paymentMethod: 'BREB',
      paymentProvider: 'MANUAL_BREB',
      total: 120000,
    });

    const { findByText, queryByText } = render(
      <CartContext.Provider value={{ clearCart: clearCartSpy }}>
        <MemoryRouter initialEntries={['/payment/status?orderId=6745a888c3d4e5f601234820']}>
          <Routes>
            <Route path="/payment/status" element={<PaymentStatus />} />
          </Routes>
        </MemoryRouter>
      </CartContext.Provider>
    );

    expect(await findByText('Bre-B / Llave')).toBeInTheDocument();
    expect(queryByText(/BREB \(Wompi\)/i)).not.toBeInTheDocument();
  });
});
