import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CartProvider } from './CartContext';
import { validateApiConfig } from './config/apiConfig';
import ConfigErrorScreen from './components/ConfigErrorScreen';
import './index.css';

const root = ReactDOM.createRoot(document.getElementById('root'));

const config = validateApiConfig();
if (!config.valid) {
  root.render(<ConfigErrorScreen error={config.error} details={config.details} />);
} else {
  root.render(
    <CartProvider>
      <App />
    </CartProvider>
  );
}
