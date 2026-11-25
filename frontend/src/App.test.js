import { render, screen } from '@testing-library/react';
import App from './App';
import { CartProvider } from './CartContext';

test('renders the NOIR ORIGEN collection on the home route', () => {
  render(
    <CartProvider>
      <App />
    </CartProvider>
  );

  expect(screen.getByRole('region', { name: /Colección NOIR ORIGEN/i })).toBeInTheDocument();
});
