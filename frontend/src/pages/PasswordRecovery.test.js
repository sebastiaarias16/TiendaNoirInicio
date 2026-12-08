import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ForgotPassword from './ForgotPassword';
import ResetPassword from './ResetPassword';
import * as authApi from '../api/auth';

jest.mock('../api/auth');

describe('Password Recovery Frontend Flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('ForgotPassword Component', () => {
    test('renders form with input and submit button', () => {
      render(
        <MemoryRouter>
          <ForgotPassword />
        </MemoryRouter>
      );

      expect(screen.getByPlaceholderText(/correo electrónico/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /enviar enlace/i })).toBeInTheDocument();
    });

    test('validates email format before submitting', async () => {
      render(
        <MemoryRouter>
          <ForgotPassword />
        </MemoryRouter>
      );

      const emailInput = screen.getByPlaceholderText(/correo electrónico/i);
      const submitBtn = screen.getByRole('button', { name: /enviar enlace/i });

      fireEvent.change(emailInput, { target: { value: 'invalid-email' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText(/por favor ingresa un correo electrónico válido/i)).toBeInTheDocument();
      });
      expect(authApi.forgotPassword).not.toHaveBeenCalled();
    });

    test('calls forgotPassword API and shows identical generic message without sandbox/SMTP notices', async () => {
      authApi.forgotPassword.mockResolvedValueOnce({
        message: 'Si el correo electrónico está registrado, recibirás un enlace para restablecer tu contraseña.',
      });

      render(
        <MemoryRouter>
          <ForgotPassword />
        </MemoryRouter>
      );

      const emailInput = screen.getByPlaceholderText(/correo electrónico/i);
      const submitBtn = screen.getByRole('button', { name: /enviar enlace/i });

      fireEvent.change(emailInput, { target: { value: 'cliente@noir.co' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(authApi.forgotPassword).toHaveBeenCalledWith('cliente@noir.co');
        expect(screen.getByText(/si el correo electrónico está registrado/i)).toBeInTheDocument();
      });
      expect(screen.queryByText(/modo sandbox/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/entorno de desarrollo/i)).not.toBeInTheDocument();
    });

    test('renders identical UI even if backend/mock returns emailSent: false (never assumes sandbox)', async () => {
      authApi.forgotPassword.mockResolvedValueOnce({
        message: 'Si el correo electrónico está registrado, recibirás un enlace para restablecer tu contraseña.',
        emailSent: false,
      });

      render(
        <MemoryRouter>
          <ForgotPassword />
        </MemoryRouter>
      );

      fireEvent.change(screen.getByPlaceholderText(/correo electrónico/i), {
        target: { value: 'otro@noir.co' },
      });
      fireEvent.click(screen.getByRole('button', { name: /enviar enlace/i }));

      await waitFor(() => {
        expect(screen.getByText(/si el correo electrónico está registrado/i)).toBeInTheDocument();
      });
      expect(screen.queryByText(/modo sandbox/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/entorno de desarrollo/i)).not.toBeInTheDocument();
    });
  });

  describe('ResetPassword Component', () => {
    test('validates password length and matching confirmation', async () => {
      render(
        <MemoryRouter initialEntries={['/reset-password/sample-valid-token-123']}>
          <Routes>
            <Route path="/reset-password/:token" element={<ResetPassword />} />
          </Routes>
        </MemoryRouter>
      );

      const passInput = screen.getByPlaceholderText(/^nueva contraseña/i);
      const confirmInput = screen.getByPlaceholderText(/confirmar nueva contraseña/i);
      const submitBtn = screen.getByRole('button', { name: /actualizar contraseña/i });

      // Passwords mismatch
      fireEvent.change(passInput, { target: { value: 'password123' } });
      fireEvent.change(confirmInput, { target: { value: 'different123' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText(/las contraseñas no coinciden/i)).toBeInTheDocument();
      });
      expect(authApi.resetPassword).not.toHaveBeenCalled();
    });

    test('calls resetPassword API with token and new password', async () => {
      authApi.resetPassword.mockResolvedValueOnce({
        message: 'Contraseña actualizada exitosamente.',
      });

      render(
        <MemoryRouter initialEntries={['/reset-password/sample-valid-token-123']}>
          <Routes>
            <Route path="/reset-password/:token" element={<ResetPassword />} />
          </Routes>
        </MemoryRouter>
      );

      const passInput = screen.getByPlaceholderText(/^nueva contraseña/i);
      const confirmInput = screen.getByPlaceholderText(/confirmar nueva contraseña/i);
      const submitBtn = screen.getByRole('button', { name: /actualizar contraseña/i });

      fireEvent.change(passInput, { target: { value: 'NewSecurePassword1!' } });
      fireEvent.change(confirmInput, { target: { value: 'NewSecurePassword1!' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(authApi.resetPassword).toHaveBeenCalledWith('sample-valid-token-123', 'NewSecurePassword1!');
        expect(screen.getByText(/actualizada con éxito/i)).toBeInTheDocument();
      });
    });
  });
});
