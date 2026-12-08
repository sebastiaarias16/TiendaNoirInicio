import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * ScrollToTop Component
 * Ensures page scrolls smoothly to the top whenever the pathname or search parameters change,
 * providing seamless navigation across Home, Men, Women, Collections, and Product Detail.
 */
const ScrollToTop = () => {
  const { pathname, search } = useLocation();

  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({
          top: 0,
          left: 0,
          behavior: 'instant',
        });
      } catch {
        try {
          window.scrollTo(0, 0);
        } catch {
          // Fallback for environments where scrollTo throws or is not implemented
        }
      }
    }
  }, [pathname, search]);

  return null;
};

export default ScrollToTop;
