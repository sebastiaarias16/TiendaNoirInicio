import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Checkout from './Checkout';
import { CartContext } from '../CartContext';
import * as api from '../api/api';
import * as authApi from '../api/auth';

jest.mock('../api/api', () => ({
  createOrder: jest.fn(),
  createWompiPayment: jest.fn(),
  submitBrebProof: jest.fn(),
  downloadInvoicePdf: jest.fn(),
}));

jest.mock('../api/auth', () => ({
  getUser: jest.fn(),
}));

const SAMPLE_CART_ITEM = {
  _id: '6745a1b2c3d4e5f601234501',
  nombre: 'Camiseta Hombre NOIR',
  precio: 89900,
  stock: 10,
  selectedSize: 'M',
  selectedColor: 'Negro',
  quantity: 1,
  cartKey: '6745a1b2c3d4e5f601234501_M_NEGRO',
};

const BREB_ORDER_RESPONSE = {
  order: {
    _id: '6745a999c3d4e5f601234950',
    orderNumber: 'NOIR-2026-BREB01',
    customerName: 'Laura Invitada',
    total: 89900,
    paymentMethod: 'BREB',
    paymentStatus: 'PENDING',
    orderStatus: 'PENDING_PAYMENT',
  },
  guestToken: 'a'.repeat(64),
};

async function reachBrebProofScreen() {
  const clearCart = jest.fn();
  const cartValue = {
    cartItems: [SAMPLE_CART_ITEM],
    clearCart,
    removeFromCart: jest.fn(),
    incrementQuantity: jest.fn(),
    decrementQuantity: jest.fn(),
    subtotal: 89900,
  };

  render(
    <CartContext.Provider value={cartValue}>
      <MemoryRouter initialEntries={['/checkout']}>
        <Routes>
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/payment/pending" element={<div data-testid="pending-screen">PANTALLA PENDIENTE BRE-B</div>} />
        </Routes>
      </MemoryRouter>
    </CartContext.Provider>
  );

  // Completar formulario de invitado y elegir método BREB
  fireEvent.change(screen.getByLabelText(/Nombre Completo/i), { target: { value: 'Laura Invitada' } });
  fireEvent.change(screen.getByLabelText(/Correo Electrónico/i), { target: { value: 'laura@noir.test' } });
  fireEvent.change(screen.getByLabelText(/Teléfono/i), { target: { value: '3124252861' } });
  fireEvent.change(screen.getByLabelText(/Dirección de Entrega Exacta/i), {
    target: { value: 'Carrera 15 # 85 - 20' },
  });

  const brebRadio = document.querySelector('input[type="radio"][value="BREB"]');
  expect(brebRadio).toBeTruthy();
  fireEvent.click(brebRadio);

  const formEl = document.getElementById('checkout-order-form');
  fireEvent.submit(formEl);

  await screen.findByText(/TRANSFERENCIA INMEDIATA/i);
}

describe('Checkout — Flujo de comprobante Bre-B', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    authApi.getUser.mockResolvedValue(null);
    api.createOrder.mockResolvedValue(BREB_ORDER_RESPONSE);
  });

  test('1. Referencia vacía: bloquea envío, muestra error obligatorio y no navega', async () => {
    await reachBrebProofScreen();

    const submitBtn = screen.getByRole('button', { name: /YA REALICÉ LA TRANSFERENCIA/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(/es obligatorio/i);
    expect(api.submitBrebProof).not.toHaveBeenCalled();
    expect(screen.queryByTestId('pending-screen')).not.toBeInTheDocument();
  });

  test('2. Referencia válida: envía comprobante al backend con guestToken y navega a /payment/pending', async () => {
    api.submitBrebProof.mockResolvedValueOnce({
      message: 'Comprobante recibido exitosamente.',
      paymentStatus: 'PENDING',
    });

    await reachBrebProofScreen();

    const refInput = screen.getByLabelText(/Número de Aprobación \/ Comprobante/i);
    fireEvent.change(refInput, { target: { value: '  BREB-84920492  ' } });
    fireEvent.click(screen.getByRole('button', { name: /YA REALICÉ LA TRANSFERENCIA/i }));

    await waitFor(() => {
      expect(api.submitBrebProof).toHaveBeenCalledTimes(1);
    });
    expect(api.submitBrebProof).toHaveBeenCalledWith({
      orderId: BREB_ORDER_RESPONSE.order._id,
      brebReference: 'BREB-84920492',
      brebProof: 'Transferencia realizada mediante Llave Bre-B oficial',
      guestToken: BREB_ORDER_RESPONSE.guestToken,
    });

    expect(await screen.findByTestId('pending-screen')).toBeInTheDocument();
  });

  test('3. Error HTTP del servidor: muestra error en pantalla, no navega y permite corregir y reenviar', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    api.submitBrebProof
      .mockRejectedValueOnce({
        response: {
          status: 409,
          data: { error: 'Ya existe un comprobante Bre-B registrado para esta orden.' },
        },
      })
      .mockResolvedValueOnce({
        message: 'Comprobante recibido exitosamente.',
        paymentStatus: 'PENDING',
      });

    try {
      await reachBrebProofScreen();

      const refInput = screen.getByLabelText(/Número de Aprobación \/ Comprobante/i);
      fireEvent.change(refInput, { target: { value: 'REF-ERR-01' } });
      fireEvent.click(screen.getByRole('button', { name: /YA REALICÉ LA TRANSFERENCIA/i }));

      // Muestra el error exacto del servidor y NO navega
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /Ya existe un comprobante Bre-B registrado para esta orden/i
      );
      expect(screen.queryByTestId('pending-screen')).not.toBeInTheDocument();
      // Conserva el valor del formulario para que el usuario pueda corregirlo
      expect(refInput.value).toBe('REF-ERR-01');

      // El usuario corrige y reenvía
      fireEvent.change(refInput, { target: { value: 'REF-OK-02' } });
      fireEvent.click(screen.getByRole('button', { name: /YA REALICÉ LA TRANSFERENCIA/i }));

      expect(await screen.findByTestId('pending-screen')).toBeInTheDocument();
      expect(api.submitBrebProof).toHaveBeenCalledTimes(2);
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  test('4. Doble envío: múltiples clics rápidos solo envían una petición al backend', async () => {
    let resolveSubmit;
    api.submitBrebProof.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve;
        })
    );

    await reachBrebProofScreen();

    const refInput = screen.getByLabelText(/Número de Aprobación \/ Comprobante/i);
    fireEvent.change(refInput, { target: { value: 'REF-UNIQUE-999' } });

    const submitBtn = screen.getByRole('button', { name: /YA REALICÉ LA TRANSFERENCIA/i });
    const brebForm = submitBtn.closest('form');

    // Simular doble clic / doble submit inmediato antes de resolverse la promesa
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    fireEvent.submit(brebForm);

    expect(api.submitBrebProof).toHaveBeenCalledTimes(1);
    expect(submitBtn).toBeDisabled();

    resolveSubmit({ message: 'OK', paymentStatus: 'PENDING' });
    expect(await screen.findByTestId('pending-screen')).toBeInTheDocument();
  });
});
