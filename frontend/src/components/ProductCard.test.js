import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProductCard from './ProductCard';
import { getProductStatus, getProductImages } from '../utils/productUtils';

describe('ProductCard Component & Commercial Status', () => {
  const mockProduct = {
    _id: 'prod123',
    nombre: 'Camiseta Regular NOIR',
    precio: 89900,
    stock: 5,
    categoria: 'Camisetas',
    imagen: ['/uploads/img1.jpg', '/uploads/img2.jpg'],
    featured: true,
  };

  it('renders available product details with buy CTA', () => {
    const mockAddToCart = jest.fn();
    render(
      <MemoryRouter>
        <ProductCard product={mockProduct} addToCart={mockAddToCart} />
      </MemoryRouter>
    );

    expect(screen.getByText('Camiseta Regular NOIR')).toBeInTheDocument();
    expect(screen.getByText('DROP 01')).toBeInTheDocument();
    expect(screen.getByText('DISPONIBLE')).toBeInTheDocument();

    const addBtn = screen.getByRole('button', { name: /añadir camiseta regular noir al carrito/i });
    expect(addBtn).toBeEnabled();
    fireEvent.click(addBtn);
    expect(mockAddToCart).toHaveBeenCalled();
  });

  it('distinguishes out of stock products as AGOTADO and disables buy CTA', () => {
    const outOfStockProd = { ...mockProduct, stock: 0 };
    render(
      <MemoryRouter>
        <ProductCard product={outOfStockProd} addToCart={jest.fn()} />
      </MemoryRouter>
    );

    expect(screen.getAllByText('AGOTADO').length).toBeGreaterThan(0);
    const buyBtn = screen.getByRole('button', { name: /agotado/i });
    expect(buyBtn).toBeDisabled();
  });

  it('distinguishes coming soon products as PRÓXIMAMENTE when price is 0', () => {
    const comingSoonProd = { ...mockProduct, precio: 0, stock: 10 };
    render(
      <MemoryRouter>
        <ProductCard product={comingSoonProd} addToCart={jest.fn()} />
      </MemoryRouter>
    );

    expect(screen.getAllByText('PRÓXIMAMENTE').length).toBeGreaterThan(0);
    const buyBtn = screen.getByRole('button', { name: /próximamente/i });
    expect(buyBtn).toBeDisabled();
  });

  it('correctly cycles through multi-image gallery on arrow clicks', () => {
    render(
      <MemoryRouter>
        <ProductCard product={mockProduct} addToCart={jest.fn()} />
      </MemoryRouter>
    );

    const nextBtn = screen.getByLabelText(/siguiente imagen/i);
    expect(nextBtn).toBeInTheDocument();
    fireEvent.click(nextBtn);

    const prevBtn = screen.getByLabelText(/imagen anterior/i);
    expect(prevBtn).toBeInTheDocument();
    fireEvent.click(prevBtn);
  });
});

describe('productUtils Commercial Helpers', () => {
  it('correctly evaluates commercial status', () => {
    expect(getProductStatus({ precio: 0, stock: 5 }).status).toBe('coming_soon');
    expect(getProductStatus({ precio: 80000, stock: 0 }).status).toBe('out_of_stock');
    expect(getProductStatus({ precio: 80000, stock: 2 }).status).toBe('low_stock');
    expect(getProductStatus({ precio: 80000, stock: 10 }).status).toBe('available');
    expect(getProductStatus({ precio: 80000, stock: 10, preorden: true }).status).toBe('preorder');
  });

  it('normalizes multi-image lists safely', () => {
    const images = getProductImages({
      imagen: ['/uploads/test1.jpg', 'test2.jpg'],
    });
    expect(images.length).toBe(2);
    expect(images[0]).toContain('/uploads/test1.jpg');
  });
});
