/**
 * NOIR Ecommerce — Product & Collection Utilities
 * Centralized, data-driven utilities for gender detection, currency, images, and category normalization.
 */

import { buildAssetUrl } from '../config/apiConfig';

/**
 * Detects product gender ('men', 'women', or 'unisex') from authentic product data.
 * Does not require MongoDB schema modification.
 */
export const getProductGender = (product) => {
  if (!product) return 'unisex';

  if (product.gender) {
    const g = String(product.gender).toLowerCase();
    if (g === 'men' || g === 'hombre') return 'men';
    if (g === 'women' || g === 'mujer') return 'women';
  }

  const name = (product.nombre || '').toLowerCase();
  const desc = (product.descripcion || '').toLowerCase();
  const cat = (product.categoria || '').toLowerCase();
  const combined = `${name} ${desc} ${cat}`;

  const hasMen = combined.includes('hombre') || combined.includes('men') || combined.includes('caballero');
  const hasWomen =
    combined.includes('mujer') ||
    combined.includes('women') ||
    combined.includes('dama') ||
    combined.includes('top ') ||
    name.startsWith('top') ||
    combined.includes('leggin') ||
    cat === 'short';

  if (hasMen && !hasWomen) return 'men';
  if (hasWomen && !hasMen) return 'women';

  // Conflict resolution: check name specifically
  if (name.includes('hombre')) return 'men';
  if (name.includes('mujer')) return 'women';

  return 'unisex';
};

/**
 * Formats Colombian Pesos (COP) currency without decimals.
 */
export const formatCOP = (price) => {
  if (typeof price !== 'number') {
    price = Number(price) || 0;
  }
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(price);
};

/**
 * Resolves single primary product image source safely with authentic server upload and local fallbacks.
 */
export const getImageSrc = (product) => {
  if (!product) return '/Img/foto.png';
  const imgRef = Array.isArray(product.imagen)
    ? product.imagen[0]
    : product.imagen || (Array.isArray(product.imagenes) ? product.imagenes[0] : product.imagenes);

  if (!imgRef) return '/Img/foto.png';
  if (imgRef.startsWith('http://') || imgRef.startsWith('https://')) return imgRef;
  if (imgRef.startsWith('/uploads/')) return buildAssetUrl(imgRef);
  if (imgRef.startsWith('uploads/')) return buildAssetUrl(imgRef);
  if (imgRef.startsWith('productos/')) return buildAssetUrl(`uploads/${imgRef}`);
  if (imgRef.startsWith('/')) return imgRef;
  return buildAssetUrl(`uploads/${imgRef}`);
};

/**
 * Resolves all product image sources safely with authentic server upload and local fallbacks.
 */
export const getProductImages = (product) => {
  if (!product) return ['/Img/foto.png'];
  const rawList = Array.isArray(product.imagen)
    ? product.imagen
    : product.imagen
    ? [product.imagen]
    : Array.isArray(product.imagenes)
    ? product.imagenes
    : product.imagenes
    ? [product.imagenes]
    : [];

  if (rawList.length === 0) return ['/Img/foto.png'];

  const normalized = rawList.map((imgRef) => {
    if (!imgRef) return '/Img/foto.png';
    if (imgRef.startsWith('http://') || imgRef.startsWith('https://')) return imgRef;
    if (imgRef.startsWith('/uploads/')) return buildAssetUrl(imgRef);
    if (imgRef.startsWith('uploads/')) return buildAssetUrl(imgRef);
    if (imgRef.startsWith('productos/')) return buildAssetUrl(`uploads/${imgRef}`);
    if (imgRef.startsWith('/')) return imgRef;
    return buildAssetUrl(`uploads/${imgRef}`);
  });

  return normalized.length > 0 ? normalized : ['/Img/foto.png'];
};

/**
 * Evaluates the commercial status of a product:
 * 'coming_soon' | 'preorder' | 'out_of_stock' | 'low_stock' | 'available'
 */
export const getProductStatus = (product) => {
  if (!product) return { status: 'out_of_stock', label: 'AGOTADO', canBuy: false };
  const price = Number(product.precio) || 0;
  const stock = typeof product.stock === 'number' ? product.stock : 0;
  const estado = (product.estado || '').toLowerCase().trim();

  if (product.preorden || estado === 'preorden') {
    return { status: 'preorder', label: 'PREORDEN', canBuy: false };
  }
  if (price === 0 || estado === 'proximamente') {
    return { status: 'coming_soon', label: 'PRÓXIMAMENTE', canBuy: false };
  }
  if (stock <= 0) {
    return { status: 'out_of_stock', label: 'AGOTADO', canBuy: false };
  }
  if (stock <= 3) {
    return { status: 'low_stock', label: 'ÚLTIMAS UNIDADES', canBuy: true, stock };
  }
  return { status: 'available', label: 'DISPONIBLE', canBuy: true, stock };
};

/**
 * Normalizes category label with capitalized first letter.
 */
export const normalizeCategory = (category) => {
  if (!category) return '';
  const trimmed = category.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
};

/**
 * Generates a stable composite key for cart items combining product ID, size, and color.
 * Guarantees that the same product in different sizes or colors forms independent cart lines.
 */
export const getCartItemKey = (product, selectedSize, selectedColor) => {
  if (!product) return '';
  const id = typeof product === 'string' ? product : (product._id || product.id || product.productId || '');
  const size = (selectedSize || product?.selectedSize || product?.talla || 'STD').toString().trim().toUpperCase();
  const color = (selectedColor || product?.selectedColor || product?.color || 'STD').toString().trim().toUpperCase();
  return `${id}_${size}_${color}`;
};
