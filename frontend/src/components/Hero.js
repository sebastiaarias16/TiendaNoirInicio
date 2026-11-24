import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import fondo1 from '../assets/Fondo1.png';
import fondo2 from '../assets/fondo2.png';
import fondo3 from '../assets/fondo3.png';
import '../styles/hero.css';

const slides = [
  {
    image: fondo1,
    label: 'NOIR ORIGEN &bull; COLLECTION 001',
    subtitle: 'Rendimiento anatómico y presencia en cada movimiento.',
  },
  {
    image: fondo2,
    label: 'DISCIPLINA &bull; EVOLUCIÓN CONSTANTE',
    subtitle: 'Prendas atléticas de alta ingeniería estructuradas para resistir la máxima intensidad.',
  },
  {
    image: fondo3,
    label: 'THE NEW STANDARD &bull; BOGOTÁ, COLOMBIA',
    subtitle: 'Diseñado para atletas y líderes que evolucionan sin atajos.',
  },
];

const Hero = () => {
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % slides.length);
    }, 6500);
    return () => clearInterval(timer);
  }, []);

  const scrollToColeccionOrigen = (e) => {
    e.preventDefault();
    const target = document.getElementById('coleccion-origen');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <section className="noir-hero" aria-label="Campaña principal NOIR">
      {/* Background Slides with AnimatePresence for smooth crossfade without repaint */}
      <div className="hero-background-wrapper">
        <AnimatePresence mode="sync">
          <motion.div
            key={currentSlide}
            className="hero-slide-bg"
            style={{ backgroundImage: `url(${slides[currentSlide].image})` }}
            initial={{ opacity: 0, scale: 1.02 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
          />
        </AnimatePresence>
        <div className="hero-vignette-overlay" />
      </div>

      {/* Hero Content */}
      <div className="hero-content-container">
        <motion.div
          className="hero-inner-content"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.0, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
        >
          {/* Brand Emblem / Logotype Badge */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '16px' }}>
            <img
              src="/Img/logo.svg"
              alt="NOIR Emblem"
              style={{ height: '32px', width: 'auto', filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.6))' }}
            />
            <span
              className="editorial-label hero-category-label"
              style={{ margin: 0, color: 'var(--noir-gold-antique)', letterSpacing: '0.22em', fontSize: '0.78rem' }}
              dangerouslySetInnerHTML={{ __html: slides[currentSlide].label }}
            />
          </div>

          <h1 className="hero-headline">
            NOIR
            <span className="hero-headline-sub" style={{ color: 'var(--noir-gold-antique)' }}>
              EVOLUTION IS DISCIPLINE.
            </span>
          </h1>

          <p className="hero-statement" style={{ color: 'var(--noir-text-secondary)', lineHeight: 1.6, maxWidth: '620px' }}>
            Ropa deportiva de alta ingeniería y siluetas streetwear contemporáneas. Confección de precisión en Bogotá para quienes transforman la disciplina en su único estándar.
          </p>

          <div className="hero-actions">
            <a
              href="#coleccion-origen"
              onClick={scrollToColeccionOrigen}
              className="noir-btn noir-btn-primary hero-btn-main"
              style={{ backgroundColor: 'var(--noir-gold-antique)', color: '#080A0E', fontWeight: 800 }}
            >
              DESCUBRIR ORIGEN
            </a>
            <Link
              to="/first-access"
              className="noir-btn noir-btn-secondary hero-btn-secondary"
              style={{ borderColor: 'var(--noir-gold-antique)', color: 'var(--noir-gold-luminous)' }}
            >
              FIRST ACCESS // VIP
            </Link>
          </div>
        </motion.div>

        {/* Minimal Slide Indicators */}
        <div className="hero-slide-indicators" aria-hidden="true">
          {slides.map((_, index) => (
            <button
              key={index}
              type="button"
              className={`slide-indicator-dash ${index === currentSlide ? 'active' : ''}`}
              onClick={() => setCurrentSlide(index)}
              aria-label={`Ver diapositiva ${index + 1}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export default Hero;