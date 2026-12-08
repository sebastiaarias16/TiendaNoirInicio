import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Verify from './Verify';
import { setApiConfigOverride, resetApiConfigOverride } from '../config/apiConfig';

jest.mock('axios');

describe('Verify Component Unit Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setApiConfigOverride('https://noir-api.onrender.com');
  });

  afterAll(() => {
    resetApiConfigOverride();
  });

  test('does not make an axios call if token is missing or undefined string', async () => {
    render(
      <MemoryRouter initialEntries={['/verify/undefined']}>
        <Routes>
          <Route path="/verify/:token" element={<Verify />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Token de verificación no proporcionado/i)).toBeInTheDocument();
    });

    expect(axios.get).not.toHaveBeenCalled();
  });

  test('calls centralized API URL with valid token', async () => {
    axios.get.mockResolvedValueOnce({
      data: { message: 'Cuenta verificada exitosamente.' },
    });

    render(
      <MemoryRouter initialEntries={['/verify/valid-jwt-token-123']}>
        <Routes>
          <Route path="/verify/:token" element={<Verify />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledTimes(1);
    });

    const requestedUrl = axios.get.mock.calls[0][0];
    expect(requestedUrl).toBe('https://noir-api.onrender.com/api/auth/verify/valid-jwt-token-123');
    expect(requestedUrl).not.toContain('undefined');
    expect(requestedUrl).not.toContain('localhost');

    await waitFor(() => {
      expect(screen.getByText('Cuenta verificada exitosamente.')).toBeInTheDocument();
    });
  });

  test('handles verification failure message correctly', async () => {
    axios.get.mockRejectedValueOnce({
      response: { data: { error: 'Token inválido o expirado.' } },
    });

    render(
      <MemoryRouter initialEntries={['/verify/expired-token']}>
        <Routes>
          <Route path="/verify/:token" element={<Verify />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Token inválido o expirado.')).toBeInTheDocument();
    });
  });
});
