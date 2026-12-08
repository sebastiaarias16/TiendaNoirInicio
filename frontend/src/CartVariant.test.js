import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { CartProvider, useCart } from './CartContext';

const TestCartComponent = () => {
  const {
    cartItems,
    addToCart,
    updateCartItemVariant,
    incrementQuantity,
    subtotal,
  } = useCart();

  return (
    <div>
      <div data-testid="cart-count">{cartItems.length}</div>
      <div data-testid="subtotal">{subtotal}</div>
      <ul>
        {cartItems.map((item) => (
          <li key={item.cartKey} data-testid={`item-${item.cartKey}`}>
            <span data-testid={`name-${item.cartKey}`}>{item.nombre}</span>
            <span data-testid={`size-${item.cartKey}`}>{item.selectedSize}</span>
            <span data-testid={`color-${item.cartKey}`}>{item.selectedColor}</span>
            <span data-testid={`qty-${item.cartKey}`}>{item.quantity}</span>
            <button
              data-testid={`change-size-${item.cartKey}`}
              onClick={() => updateCartItemVariant(item.cartKey, 'L', item.selectedColor)}
            >
              Change to L
            </button>
            <button
              data-testid={`change-color-${item.cartKey}`}
              onClick={() => updateCartItemVariant(item.cartKey, item.selectedSize, 'Blanco')}
            >
              Change to Blanco
            </button>
          </li>
        ))}
      </ul>
      <button
        data-testid="add-btn"
        onClick={() =>
          addToCart(
            {
              _id: 'prod1',
              nombre: 'Camiseta NOIR',
              precio: 90000,
              stock: 5,
              tallas: ['M', 'L'],
              colores: ['Negro', 'Blanco'],
            },
            2,
            'M',
            'Negro'
          )
        }
      >
        Add Item
      </button>
    </div>
  );
};

describe('Cart Variant Editing & Consolidation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('adds item with initial variant and recalculates subtotal', () => {
    render(
      <CartProvider>
        <TestCartComponent />
      </CartProvider>
    );

    act(() => {
      screen.getByTestId('add-btn').click();
    });

    expect(screen.getByTestId('cart-count').textContent).toBe('1');
    expect(screen.getByTestId('subtotal').textContent).toBe('180000'); // 90000 * 2
    expect(screen.getByTestId('size-prod1_M_NEGRO').textContent).toBe('M');
    expect(screen.getByTestId('color-prod1_M_NEGRO').textContent).toBe('Negro');
  });

  it('updates size smoothly and maintains quantity', () => {
    render(
      <CartProvider>
        <TestCartComponent />
      </CartProvider>
    );

    act(() => {
      screen.getByTestId('add-btn').click();
    });

    // Change variant to L
    act(() => {
      screen.getByTestId('change-size-prod1_M_NEGRO').click();
    });

    expect(screen.getByTestId('cart-count').textContent).toBe('1');
    expect(screen.getByTestId('size-prod1_L_NEGRO').textContent).toBe('L');
    expect(screen.getByTestId('qty-prod1_L_NEGRO').textContent).toBe('2');
  });

  it('updates color smoothly and keeps subtotal in sync', () => {
    render(
      <CartProvider>
        <TestCartComponent />
      </CartProvider>
    );

    act(() => {
      screen.getByTestId('add-btn').click();
    });

    act(() => {
      screen.getByTestId('change-color-prod1_M_NEGRO').click();
    });

    expect(screen.getByTestId('cart-count').textContent).toBe('1');
    expect(screen.getByTestId('color-prod1_M_BLANCO').textContent).toBe('Blanco');
    expect(screen.getByTestId('subtotal').textContent).toBe('180000');
  });

  it('consolidates duplicate variants when changing to a variant that already exists in cart', () => {
    let contextMethods;
    const Harness = () => {
      contextMethods = useCart();
      return null;
    };

    render(
      <CartProvider>
        <Harness />
      </CartProvider>
    );

    const product = {
      _id: 'prod1',
      nombre: 'Camiseta NOIR',
      precio: 100000,
      stock: 5,
      tallas: ['M', 'L'],
      colores: ['Negro'],
    };

    // Add 2 of size M
    act(() => {
      contextMethods.addToCart(product, 2, 'M', 'Negro');
    });

    // Add 1 of size L
    act(() => {
      contextMethods.addToCart(product, 1, 'L', 'Negro');
    });

    expect(contextMethods.cartItems.length).toBe(2);

    // Switch size M to size L -> Should consolidate into single line of 3 items
    act(() => {
      contextMethods.updateCartItemVariant('prod1_M_NEGRO', 'L', 'Negro');
    });

    expect(contextMethods.cartItems.length).toBe(1);
    expect(contextMethods.cartItems[0].selectedSize).toBe('L');
    expect(contextMethods.cartItems[0].quantity).toBe(3); // 2 + 1
    expect(contextMethods.subtotal).toBe(300000);
  });

  it('clamps consolidated quantities to maxStock when merging', () => {
    let contextMethods;
    const Harness = () => {
      contextMethods = useCart();
      return null;
    };

    render(
      <CartProvider>
        <Harness />
      </CartProvider>
    );

    const product = {
      _id: 'prod1',
      nombre: 'Camiseta NOIR',
      precio: 100000,
      stock: 3, // only 3 available
      tallas: ['M', 'L'],
      colores: ['Negro'],
    };

    act(() => {
      contextMethods.addToCart(product, 2, 'M', 'Negro');
      contextMethods.addToCart(product, 2, 'L', 'Negro');
    });

    expect(contextMethods.cartItems.length).toBe(2);

    // Merging 2 + 2 = 4, but stock is 3 -> Should clamp to 3
    act(() => {
      contextMethods.updateCartItemVariant('prod1_M_NEGRO', 'L', 'Negro');
    });

    expect(contextMethods.cartItems.length).toBe(1);
    expect(contextMethods.cartItems[0].quantity).toBe(3);
  });

  it('persists cart changes to localStorage', () => {
    let contextMethods;
    const Harness = () => {
      contextMethods = useCart();
      return null;
    };

    render(
      <CartProvider>
        <Harness />
      </CartProvider>
    );

    const product = {
      _id: 'prod1',
      nombre: 'Camiseta NOIR',
      precio: 80000,
      stock: 10,
    };

    act(() => {
      contextMethods.addToCart(product, 1, 'M', 'Negro');
    });

    const stored = JSON.parse(localStorage.getItem('cartItems'));
    expect(Array.isArray(stored)).toBe(true);
    expect(stored.length).toBe(1);
    expect(stored[0].selectedSize).toBe('M');
  });
});
