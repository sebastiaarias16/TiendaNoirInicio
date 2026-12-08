import {
  normalizeBackendUrl,
  isLocalhost,
  validateApiConfig,
  getBackendUrl,
  getApiBaseUrl,
  buildApiUrl,
  buildAssetUrl,
  setApiConfigOverride,
  resetApiConfigOverride,
} from './apiConfig';

describe('Centralized apiConfig Unit Tests', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
    resetApiConfigOverride();
  });

  afterAll(() => {
    process.env = originalEnv;
    resetApiConfigOverride();
  });

  describe('normalizeBackendUrl', () => {
    test('removes trailing slashes', () => {
      expect(normalizeBackendUrl('https://noir-api.onrender.com/')).toBe('https://noir-api.onrender.com');
      expect(normalizeBackendUrl('https://noir-api.onrender.com///')).toBe('https://noir-api.onrender.com');
    });

    test('strips trailing /api to prevent duplication', () => {
      expect(normalizeBackendUrl('https://noir-api.onrender.com/api')).toBe('https://noir-api.onrender.com');
      expect(normalizeBackendUrl('https://noir-api.onrender.com/api/')).toBe('https://noir-api.onrender.com');
    });

    test('trims surrounding whitespace', () => {
      expect(normalizeBackendUrl('  https://noir-api.onrender.com  ')).toBe('https://noir-api.onrender.com');
    });

    test('handles empty or non-string inputs safely', () => {
      expect(normalizeBackendUrl('')).toBe('');
      expect(normalizeBackendUrl(null)).toBe('');
      expect(normalizeBackendUrl(undefined)).toBe('');
    });
  });

  describe('isLocalhost', () => {
    test('identifies localhost variants', () => {
      expect(isLocalhost('http://localhost:3000')).toBe(true);
      expect(isLocalhost('http://127.0.0.1:3000')).toBe(true);
      expect(isLocalhost('http://0.0.0.0:8000')).toBe(true);
      expect(isLocalhost('localhost:3000')).toBe(true);
    });

    test('identifies non-localhost domains', () => {
      expect(isLocalhost('https://noir-api.onrender.com')).toBe(false);
      expect(isLocalhost('https://tiendanoir.com')).toBe(false);
    });
  });

  describe('validateApiConfig healthcheck', () => {
    test('Production: reports invalid when REACT_APP_BACKEND_URL is missing', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.REACT_APP_BACKEND_URL;

      const check = validateApiConfig();
      expect(check.valid).toBe(false);
      expect(check.error).toMatch(/ausente en producción/i);
      expect(check.details).toMatch(/bloqueado por seguridad/i);
    });

    test('Production: reports invalid when REACT_APP_BACKEND_URL is localhost', () => {
      process.env.NODE_ENV = 'production';
      process.env.REACT_APP_BACKEND_URL = 'http://localhost:3000';

      const check = validateApiConfig();
      expect(check.valid).toBe(false);
      expect(check.error).toMatch(/insegura/i);
      expect(check.details).toMatch(/localhost/i);
    });

    test('Production: reports valid when a valid production URL is configured', () => {
      process.env.NODE_ENV = 'production';
      process.env.REACT_APP_BACKEND_URL = 'https://noir-backend.onrender.com/';

      const check = validateApiConfig();
      expect(check.valid).toBe(true);
      expect(check.url).toBe('https://noir-backend.onrender.com');
      expect(check.error).toBeNull();
    });

    test('Development: reports invalid when URL is missing and local fallback not enabled', () => {
      process.env.NODE_ENV = 'development';
      delete process.env.REACT_APP_BACKEND_URL;
      delete process.env.REACT_APP_ENABLE_LOCAL_FALLBACK;

      const check = validateApiConfig();
      expect(check.valid).toBe(false);
      expect(check.error).toMatch(/requerida en desarrollo/i);
    });

    test('Development: reports valid when local fallback is explicitly true', () => {
      process.env.NODE_ENV = 'development';
      delete process.env.REACT_APP_BACKEND_URL;
      process.env.REACT_APP_ENABLE_LOCAL_FALLBACK = 'true';

      const check = validateApiConfig();
      expect(check.valid).toBe(true);
      expect(check.url).toBe('http://localhost:3000');
    });
  });

  describe('buildApiUrl endpoint construction', () => {
    beforeEach(() => {
      setApiConfigOverride('https://noir-api.onrender.com');
    });

    test('builds clean /api path from clean endpoint', () => {
      expect(buildApiUrl('/products')).toBe('https://noir-api.onrender.com/api/products');
      expect(buildApiUrl('products')).toBe('https://noir-api.onrender.com/api/products');
    });

    test('prevents double /api when path already has /api prefix', () => {
      expect(buildApiUrl('/api/products')).toBe('https://noir-api.onrender.com/api/products');
      expect(buildApiUrl('api/products')).toBe('https://noir-api.onrender.com/api/products');
      expect(buildApiUrl('/api/auth/verify/token123')).toBe('https://noir-api.onrender.com/api/auth/verify/token123');
    });

    test('builds base API url if path is empty', () => {
      expect(buildApiUrl('')).toBe('https://noir-api.onrender.com/api');
      expect(buildApiUrl()).toBe('https://noir-api.onrender.com/api');
    });

    test('returns external URLs directly', () => {
      expect(buildApiUrl('https://wompi.co/v1/tx')).toBe('https://wompi.co/v1/tx');
    });
  });

  describe('buildAssetUrl exact route resolutions', () => {
    beforeEach(() => {
      setApiConfigOverride('https://noir-api.onrender.com');
    });

    test('resolves /uploads/marketing/IMGMUJER.jpg against backend root', () => {
      expect(buildAssetUrl('/uploads/marketing/IMGMUJER.jpg')).toBe(
        'https://noir-api.onrender.com/uploads/marketing/IMGMUJER.jpg'
      );
    });

    test('resolves /uploads/img.jpg against backend root', () => {
      expect(buildAssetUrl('/uploads/img.jpg')).toBe('https://noir-api.onrender.com/uploads/img.jpg');
    });

    test('resolves uploads/img.jpg against backend root', () => {
      expect(buildAssetUrl('uploads/img.jpg')).toBe('https://noir-api.onrender.com/uploads/img.jpg');
    });

    test('resolves uploads/productos/img.jpg against backend root', () => {
      expect(buildAssetUrl('uploads/productos/img.jpg')).toBe(
        'https://noir-api.onrender.com/uploads/productos/img.jpg'
      );
    });

    test('resolves productos/hoodie-noir.jpg into /uploads/productos/ against backend root without /api prefix', () => {
      expect(buildAssetUrl('productos/hoodie-noir.jpg')).toBe(
        'https://noir-api.onrender.com/uploads/productos/hoodie-noir.jpg'
      );
    });

    test('preserves /Img/foto.png as frontend public path without backend prefix', () => {
      expect(buildAssetUrl('/Img/foto.png')).toBe('/Img/foto.png');
      expect(buildAssetUrl('Img/foto.png')).toBe('/Img/foto.png');
    });

    test('preserves /assets/example.png as frontend public path without backend prefix', () => {
      expect(buildAssetUrl('/assets/example.png')).toBe('/assets/example.png');
      expect(buildAssetUrl('assets/example.png')).toBe('/assets/example.png');
    });

    test('returns external HTTPS URLs intact as-is', () => {
      expect(buildAssetUrl('https://dominio-externo.com/imagen.jpg')).toBe(
        'https://dominio-externo.com/imagen.jpg'
      );
    });

    test('handles empty or null asset input safely', () => {
      expect(buildAssetUrl('')).toBe('');
      expect(buildAssetUrl(null)).toBe('');
      expect(buildAssetUrl(undefined)).toBe('');
    });
  });

  describe('Module Import Safety (No crash on import when env is missing)', () => {
    test('importing GenderSplit and Products in production without REACT_APP_BACKEND_URL does not crash', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.REACT_APP_BACKEND_URL;

      expect(() => {
        require('../components/GenderSplit');
      }).not.toThrow();

      expect(() => {
        require('../pages/Products');
      }).not.toThrow();
    });
  });
});
