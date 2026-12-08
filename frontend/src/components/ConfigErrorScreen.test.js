import React from 'react';
import { render, screen } from '@testing-library/react';
import ConfigErrorScreen from './ConfigErrorScreen';

describe('ConfigErrorScreen Component', () => {
  test('renders visible error heading and diagnostic details without white screen', () => {
    render(
      <ConfigErrorScreen
        error="Configuración de conexión ausente en producción"
        details="REACT_APP_BACKEND_URL no está configurada en producción."
      />
    );

    expect(screen.getByText(/Configuración de conexión ausente en producción/i)).toBeInTheDocument();
    expect(screen.getByText(/REACT_APP_BACKEND_URL no está configurada en producción/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reintentar conexión/i })).toBeInTheDocument();
  });
});
