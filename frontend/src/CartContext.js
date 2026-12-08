import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getCartItemKey } from './utils/productUtils';

export const CartContext = createContext();

export const useCart = () => useContext(CartContext);

/**
 * Normalizes legacy or raw cart items into the robust composite key structure.
 * Guarantees no data loss for users who already have items in localStorage.
 */
const normalizeCartItem = (item) => {
  if (!item) return null;
  const tallas = Array.isArray(item.tallas) && item.tallas.length > 0
    ? item.tallas
    : (item.talla ? [item.talla] : ['S', 'M', 'L']);

  const colores = Array.isArray(item.colores) && item.colores.length > 0
    ? item.colores
    : (item.color ? [item.color] : ['Negro']);

  const selectedSize = (
    item.selectedSize ||
    item.talla ||
    tallas[0] ||
    'M'
  ).toString().trim().toUpperCase();

  const selectedColor = (
    item.selectedColor ||
    item.color ||
    colores[0] ||
    'Negro'
  ).toString().trim();

  const cartKey = item.cartKey || getCartItemKey(item, selectedSize, selectedColor);
  const quantity = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;

  return {
    ...item,
    tallas,
    colores,
    selectedSize,
    selectedColor,
    cartKey,
    quantity,
  };
};

export const CartProvider = ({ children }) => {
  const [cartItems, setCartItems] = useState([]);
  const [isCartDrawerOpen, setIsCartDrawerOpen] = useState(false);

  // Load and normalize from localStorage upon mount
  useEffect(() => {
    try {
      const savedCart = JSON.parse(localStorage.getItem('cartItems'));
      if (Array.isArray(savedCart)) {
        const normalized = savedCart.map(normalizeCartItem).filter(Boolean);
        setCartItems(normalized);
      }
    } catch (error) {
      console.error('Error cargando carrito desde localStorage:', error);
    }
  }, []);

  // Save to localStorage whenever cartItems changes
  useEffect(() => {
    try {
      localStorage.setItem('cartItems', JSON.stringify(cartItems));
    } catch (error) {
      console.error('Error guardando carrito en localStorage:', error);
    }
  }, [cartItems]);

  const openCartDrawer = useCallback(() => setIsCartDrawerOpen(true), []);
  const closeCartDrawer = useCallback(() => setIsCartDrawerOpen(false), []);

  /**
   * Adds an item to the cart using its composite key (_id + selectedSize + selectedColor).
   * Same product in different variants creates independent lines.
   */
  const addToCart = (product, quantityToAdd = 1, sizeOverride = null, colorOverride = null) => {
    if (!product) return;

    const tallas = Array.isArray(product.tallas) && product.tallas.length > 0
      ? product.tallas
      : (product.talla ? [product.talla] : ['S', 'M', 'L']);

    const colores = Array.isArray(product.colores) && product.colores.length > 0
      ? product.colores
      : (product.color ? [product.color] : ['Negro']);

    const size = (
      sizeOverride ||
      product.selectedSize ||
      product.talla ||
      tallas[0] ||
      'M'
    ).toString().trim().toUpperCase();

    const color = (
      colorOverride ||
      product.selectedColor ||
      product.color ||
      colores[0] ||
      'Negro'
    ).toString().trim();

    const key = getCartItemKey(product, size, color);
    const qty = typeof quantityToAdd === 'number' && quantityToAdd > 0 ? quantityToAdd : 1;
    const maxStock = typeof product.stock === 'number' ? product.stock : 999;

    setCartItems(prevItems => {
      const existingIndex = prevItems.findIndex(item => item.cartKey === key || item._id === key);

      if (existingIndex > -1) {
        return prevItems.map((item, index) => {
          if (index === existingIndex) {
            const newQty = Math.min(item.quantity + qty, maxStock);
            return {
              ...item,
              tallas,
              colores,
              quantity: newQty,
              selectedSize: size,
              selectedColor: color,
              cartKey: key,
            };
          }
          return item;
        });
      } else {
        const initialQty = Math.min(qty, maxStock);
        const newItem = {
          ...product,
          tallas,
          colores,
          selectedSize: size,
          selectedColor: color,
          cartKey: key,
          quantity: initialQty,
        };
        return [...prevItems, newItem];
      }
    });

    setIsCartDrawerOpen(true);
  };

  /**
   * Removes an item by composite cartKey or fallback _id.
   */
  const removeFromCart = (cartKeyOrId) => {
    setCartItems(prev => prev.filter(item => item.cartKey !== cartKeyOrId && item._id !== cartKeyOrId));
  };

  /**
   * Increments item quantity respecting stock limits.
   */
  const incrementQuantity = (cartKeyOrId) => {
    setCartItems(prev =>
      prev.map(item => {
        if (item.cartKey === cartKeyOrId || item._id === cartKeyOrId) {
          const maxStock = typeof item.stock === 'number' ? item.stock : 999;
          const nextQty = Math.min(item.quantity + 1, maxStock);
          return { ...item, quantity: nextQty };
        }
        return item;
      })
    );
  };

  /**
   * Decrements item quantity with floor at 1.
   */
  const decrementQuantity = (cartKeyOrId) => {
    setCartItems(prev =>
      prev.map(item => {
        if (item.cartKey === cartKeyOrId || item._id === cartKeyOrId) {
          return { ...item, quantity: Math.max(item.quantity - 1, 1) };
        }
        return item;
      })
    );
  };

  /**
   * Directly updates quantity with validation.
   */
  const updateQuantity = (cartKeyOrId, newQuantity) => {
    const qty = parseInt(newQuantity, 10);
    if (isNaN(qty) || qty < 1) return;

    setCartItems(prev =>
      prev.map(item => {
        if (item.cartKey === cartKeyOrId || item._id === cartKeyOrId) {
          const maxStock = typeof item.stock === 'number' ? item.stock : 999;
          return { ...item, quantity: Math.min(qty, maxStock) };
        }
        return item;
      })
    );
  };

  /**
   * Updates an item's selected variant (size and/or color).
   * Validates against available options and stock.
   * If target variant already exists in the cart, consolidates the lines up to maxStock.
   */
  const updateCartItemVariant = (oldCartKey, newSize, newColor) => {
    setCartItems(prev => {
      const itemToUpdate = prev.find(item => item.cartKey === oldCartKey || item._id === oldCartKey);
      if (!itemToUpdate) return prev;

      // Validate new size is allowed
      let size = itemToUpdate.selectedSize;
      if (newSize) {
        const candidateSize = newSize.toString().trim().toUpperCase();
        if (Array.isArray(itemToUpdate.tallas) && itemToUpdate.tallas.length > 0) {
          if (itemToUpdate.tallas.includes(candidateSize)) {
            size = candidateSize;
          }
        } else {
          size = candidateSize;
        }
      }

      // Validate new color is allowed
      let color = itemToUpdate.selectedColor;
      if (newColor) {
        const candidateColor = newColor.toString().trim();
        if (Array.isArray(itemToUpdate.colores) && itemToUpdate.colores.length > 0) {
          if (itemToUpdate.colores.includes(candidateColor)) {
            color = candidateColor;
          }
        } else {
          color = candidateColor;
        }
      }

      const newKey = getCartItemKey(itemToUpdate, size, color);

      // If unchanged, return prev
      if (newKey === itemToUpdate.cartKey) return prev;

      const maxStock = typeof itemToUpdate.stock === 'number' ? itemToUpdate.stock : 999;

      // If another line in the cart already has this exact target variant:
      const existingTargetIndex = prev.findIndex(item => item.cartKey === newKey);
      if (existingTargetIndex > -1) {
        return prev
          .filter(item => item.cartKey !== itemToUpdate.cartKey)
          .map(item => {
            if (item.cartKey === newKey) {
              const mergedQuantity = Math.min(item.quantity + itemToUpdate.quantity, maxStock);
              return {
                ...item,
                quantity: mergedQuantity,
              };
            }
            return item;
          });
      }

      // Otherwise, update the current line in-place with the new variant and new cartKey
      return prev.map(item => {
        if (item.cartKey === itemToUpdate.cartKey) {
          return {
            ...item,
            selectedSize: size,
            selectedColor: color,
            cartKey: newKey,
            quantity: Math.min(item.quantity, maxStock),
          };
        }
        return item;
      });
    });
  };

  const clearCart = useCallback(() => {
    setCartItems((prev) => (prev.length === 0 ? prev : []));
  }, []);

  // Calculated totals
  const subtotal = cartItems.reduce(
    (acc, item) => acc + (Number(item.precio) || 0) * (item.quantity || 1),
    0
  );
  const itemCount = cartItems.reduce((acc, item) => acc + (item.quantity || 1), 0);

  return (
    <CartContext.Provider
      value={{
        cartItems,
        setCartItems,
        addToCart,
        removeFromCart,
        incrementQuantity,
        decrementQuantity,
        updateQuantity,
        updateCartItemVariant,
        clearCart,
        subtotal,
        itemCount,
        isCartDrawerOpen,
        openCartDrawer,
        closeCartDrawer,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};
