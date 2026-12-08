import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import Orders from './Orders';
import * as api from '../api/api';

jest.mock('axios');
jest.mock('../api/api', () => ({
  downloadInvoicePdf: jest.fn(),
}));

describe('Orders — Manejo visible de errores en consulta y descarga de factura', () => {
  let consoleErrorSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  test('muestra error visible cuando falla la consulta del historial de órdenes', async () => {
    localStorage.setItem('user', JSON.stringify({ _id: '6745a999c3d4e5f601234901', name: 'Camila' }));
    localStorage.setItem('token', 'expired_jwt_token');

    axios.get.mockRejectedValueOnce({
      response: { status: 401, data: { error: 'Token de sesión inválido o expirado.' } },
    });

    render(
      <MemoryRouter>
        <Orders />
      </MemoryRouter>
    );

    expect(await screen.findByText(/NO PUDIMOS CARGAR TUS ÓRDENES/i)).toBeInTheDocument();
    expect(screen.getByText(/Token de sesión inválido o expirado/i)).toBeInTheDocument();
  });

  test('muestra error visible cuando falla la descarga autenticada de factura PDF', async () => {
    localStorage.setItem('user', JSON.stringify({ _id: '6745a999c3d4e5f601234901', name: 'Camila' }));
    localStorage.setItem('token', 'valid_jwt_token');

    axios.get.mockResolvedValueOnce({
      data: [
        {
          _id: '6745a999c3d4e5f601234910',
          orderNumber: 'NOIR-2026-000010',
          createdAt: '2026-12-01T12:00:00.000Z',
          total: 89900,
          paymentMethod: 'CARD',
          paymentProvider: 'WOMPI',
          paymentStatus: 'APPROVED',
          orderStatus: 'CONFIRMED',
          city: 'Bogotá',
          items: [{ nombre: 'Camiseta NOIR', cantidad: 1, talla: 'M', color: 'Negro', precio: 89900 }],
        },
      ],
    });
    api.downloadInvoicePdf.mockRejectedValueOnce(
      new Error('El archivo PDF de la factura aún no se encuentra disponible.')
    );

    render(
      <MemoryRouter>
        <Orders />
      </MemoryRouter>
    );

    const dlBtn = await screen.findByRole('button', { name: /Descargar Factura/i });
    fireEvent.click(dlBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /El archivo PDF de la factura aún no se encuentra disponible/i
    );
  });
});
