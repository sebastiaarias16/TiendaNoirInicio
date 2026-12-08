import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';
import { formatCOP, getImageSrc, getProductImages, getProductStatus } from '../utils/productUtils';
import '../styles/productCard.css';

const ProductCard = ({ product, addToCart }) => {
  const [added, setAdded] = useState(false);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const images = getProductImages(product);
  const commercialStatus = getProductStatus(product);

  // Link directly to the Product Detail route
  const productDetailUrl = product?._id ? `/products/${product._id}` : '/products';

  // Determine displayed image:
  // On desktop hover, show the secondary angle if multiple images exist and user hasn't explicitly navigated
  const displayIndex = isHovered && images.length > 1 && currentImageIndex === 0
    ? 1
    : currentImageIndex;
  const currentImage = images[displayIndex] || getImageSrc(product);

  const handlePrevImage = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrentImageIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  const handleNextImage = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrentImageIndex((prev) => (prev + 1) % images.length);
  };

  const handleDotClick = (e, idx) => {
    e.preventDefault();
    e.stopPropagation();
    setCurrentImageIndex(idx);
  };

  const handleAdd = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!addToCart || !commercialStatus.canBuy) return;

    // Attach first available size and color as safe defaults
    const itemToAdd = {
      ...product,
      selectedSize: product.tallas && product.tallas.length > 0 ? product.tallas[0] : (product.talla || 'M'),
      selectedColor: product.colores && product.colores.length > 0 ? product.colores[0] : (product.color || 'Negro'),
    };

    addToCart(itemToAdd);
    setAdded(true);
    setTimeout(() => setAdded(false), 1600);
  };

  return (
    <article className="product-card" data-product-id={product?._id}>
      <Link
        to={productDetailUrl}
        className="product-card-media"
        aria-label={`Ver detalles de ${product.nombre}`}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <img
          src={currentImage}
          alt={product.nombre}
          loading="lazy"
          onError={(e) => {
            e.target.onerror = null;
            e.target.src = '/Img/foto.png';
          }}
        />

        {/* Commercial Badges */}
        {commercialStatus.status === 'coming_soon' && (
          <span className="product-card-badge badge-proximamente">PRÓXIMAMENTE</span>
        )}
        {commercialStatus.status === 'preorder' && (
          <span className="product-card-badge badge-preorden">PREORDEN</span>
        )}
        {commercialStatus.status === 'out_of_stock' && (
          <span className="product-card-badge badge-agotado">AGOTADO</span>
        )}
        {commercialStatus.status === 'low_stock' && (
          <span className="product-card-badge low-stock">ÚLTIMAS UNIDADES</span>
        )}
        {commercialStatus.status === 'available' && product.featured && (
          <span className="product-card-badge">DROP 01</span>
        )}

        {/* Subtle Gallery Navigation Arrows (if multiple images exist) */}
        {images.length > 1 && (
          <div className="product-card-gallery-controls" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="card-gallery-arrow prev"
              onClick={handlePrevImage}
              aria-label={`Imagen anterior de ${product.nombre}`}
            >
              <FiChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="card-gallery-arrow next"
              onClick={handleNextImage}
              aria-label={`Siguiente imagen de ${product.nombre}`}
            >
              <FiChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Subtle Dots Indicators */}
        {images.length > 1 && (
          <div className="product-card-dots" onClick={(e) => e.stopPropagation()}>
            {images.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`card-dot ${idx === displayIndex ? 'active' : ''}`}
                onClick={(e) => handleDotClick(e, idx)}
                aria-label={`Ir a imagen ${idx + 1}`}
              />
            ))}
          </div>
        )}
      </Link>

      <div className="product-card-details">
        <div>
          <span className="product-card-category">{product.categoria || 'NOIR APPAREL'}</span>
          <h3 className="product-card-title">
            <Link to={productDetailUrl} className="product-card-title-link">
              {product.nombre}
            </Link>
          </h3>
          {product.descripcion && (
            <p className="product-card-description">{product.descripcion}</p>
          )}
        </div>

        <div className="product-card-meta">
          <div className="product-card-price">
            {commercialStatus.status === 'coming_soon' || commercialStatus.status === 'preorder' ? (
              <span className="product-card-price-soon">{commercialStatus.label}</span>
            ) : (
              <>
                {formatCOP(product.precio)}
                <span className="product-card-currency">COP</span>
              </>
            )}
          </div>
          <span
            style={{
              fontSize: '0.7rem',
              color: commercialStatus.canBuy ? 'var(--noir-text-muted)' : '#ff8a80',
              letterSpacing: '0.04em',
            }}
          >
            {commercialStatus.label}
          </span>
        </div>

        <div className="product-card-actions">
          {!commercialStatus.canBuy ? (
            <button
              type="button"
              className="btn btn-card-add btn-disabled"
              disabled
              aria-label={`${product.nombre} — ${commercialStatus.label}`}
            >
              {commercialStatus.label}
            </button>
          ) : (
            <button
              type="button"
              className={`btn btn-card-add ${added ? 'btn-accent' : ''}`}
              onClick={handleAdd}
              aria-label={`Añadir ${product.nombre} al carrito`}
            >
              {added ? 'Añadido ✓' : 'Añadir al Carrito'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
};

export default ProductCard;
