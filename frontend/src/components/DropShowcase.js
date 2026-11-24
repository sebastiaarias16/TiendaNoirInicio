import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiArrowRight } from 'react-icons/fi';
import { getImageSrc } from '../utils/productUtils';

const ORIGEN_COLLECTION_PRODUCTS = [
  {
    code: 'NO-OR-001',
    name: 'Oversized Tee',
    category: 'Tops // Streetwear & Training',
    desc: 'Silueta amplia de corte drop-shoulder y caída estructurada de alta densidad. Diseñada para la transición fluida entre la exigencia del entrenamiento y la presencia urbana.',
    badge: 'COLLECTION 001',
    image: '/uploads/productos/hombre/camisa_oversize/Camisa_Overzise_Frontal_posterior1.jpg',
  },
  {
    code: 'NO-OR-002M',
    name: "Men's Training Shorts",
    category: 'Bottoms // Athletic Performance',
    desc: 'Pantaloneta técnica de entrenamiento atlético. Construcción ergonómica con soporte seguro en cintura para garantizar máxima amplitud de movimiento y resistencia en esfuerzo intenso.',
    badge: 'COLLECTION 001',
    image: '/uploads/productos/hombre/pantaloneta/pantaloneta_Frontal1.jpg',
  },
  {
    code: 'NO-OR-002W',
    name: "Women's Elite Leggings",
    category: 'Bottoms // High-Rise Sculpt',
    desc: 'Malla deportiva de pretina alta y compresión anatómica media-alta. Ajuste continuo que estiliza la figura y asegura cobertura opaca total durante cada movimiento técnico.',
    badge: 'COLLECTION 001',
    image: '/uploads/productos/mujer/leggings/legguins_Frontal1.jpg',
  },
];

const DropShowcase = () => {
  return (
    <section
      id="coleccion-origen"
      className="noir-section"
      style={{
        padding: 'clamp(70px, 9vw, 120px) var(--space-lg)',
        backgroundColor: 'var(--noir-night-blue)',
        borderBottom: '1px solid var(--noir-border-subtle)',
      }}
      aria-label="Colección NOIR ORIGEN"
    >
      <div className="container-wide">
        {/* Editorial Section Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            marginBottom: 'var(--space-2xl)',
            flexWrap: 'wrap',
            gap: 'var(--space-md)',
            borderBottom: '1px solid var(--noir-border-subtle)',
            paddingBottom: 'var(--space-md)',
          }}
        >
          <div>
            <span
              className="editorial-label"
              style={{ color: 'var(--noir-gold-antique)', letterSpacing: '0.22em' }}
            >
              COLLECTION 001 &bull; PRIMER LANZAMIENTO OFICIAL
            </span>
            <h2
              style={{
                fontSize: 'clamp(2rem, 4vw, 3rem)',
                fontWeight: 800,
                letterSpacing: 'var(--tracking-tight)',
                marginTop: '6px',
                color: 'var(--noir-text-primary)',
              }}
            >
              NOIR ORIGEN
            </h2>
          </div>

          <Link
            to="/first-access"
            className="btn-text"
            style={{
              fontSize: '0.84rem',
              fontWeight: 700,
              letterSpacing: 'var(--tracking-wider)',
              textTransform: 'uppercase',
              color: 'var(--noir-gold-antique)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            SOLICITAR ACCESO ANTICIPADO &rarr;
          </Link>
        </div>

        {/* 3 Origin Products Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 'clamp(24px, 3vw, 36px)',
          }}
        >
          {ORIGEN_COLLECTION_PRODUCTS.map((prod, index) => (
            <motion.article
              key={prod.code}
              initial={{ opacity: 0, y: 25 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: index * 0.15 }}
              style={{
                backgroundColor: 'var(--noir-deep-black)',
                border: '1px solid var(--noir-border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                position: 'relative',
              }}
            >
              {/* Product Badge */}
              <div
                style={{
                  position: 'absolute',
                  top: '14px',
                  left: '14px',
                  zIndex: 2,
                  backgroundColor: 'rgba(8, 10, 14, 0.85)',
                  border: '1px solid var(--noir-gold-antique)',
                  color: 'var(--noir-gold-antique)',
                  padding: '4px 10px',
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  letterSpacing: '0.12em',
                }}
              >
                {prod.code}
              </div>

              {/* Product Image Container */}
              <div
                style={{
                  aspectRatio: '4 / 5',
                  width: '100%',
                  backgroundColor: '#0c0f17',
                  overflow: 'hidden',
                  position: 'relative',
                }}
              >
                <img
                  src={getImageSrc({ imagen: prod.image })}
                  alt={prod.name}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    objectPosition: 'center top',
                    transition: 'transform 0.6s ease',
                  }}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = '/Img/foto.png';
                  }}
                />
              </div>

              {/* Product Content Details */}
              <div
                style={{
                  padding: '24px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <span
                    style={{
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      letterSpacing: '0.14em',
                      color: 'var(--noir-gold-antique)',
                      textTransform: 'uppercase',
                      display: 'block',
                      marginBottom: '6px',
                    }}
                  >
                    {prod.category}
                  </span>

                  <h3
                    style={{
                      fontSize: '1.25rem',
                      fontWeight: 800,
                      letterSpacing: 'var(--tracking-tight)',
                      color: 'var(--noir-text-primary)',
                      marginBottom: '10px',
                    }}
                  >
                    {prod.name}
                  </h3>

                  <p
                    style={{
                      fontSize: '0.88rem',
                      color: 'var(--noir-text-secondary)',
                      lineHeight: 1.6,
                      marginBottom: '20px',
                    }}
                  >
                    {prod.desc}
                  </p>
                </div>

                <div
                  style={{
                    borderTop: '1px solid var(--noir-border-subtle)',
                    paddingTop: '16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.76rem',
                      color: 'var(--noir-gold-luminous)',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                    }}
                  >
                    PREVENTA EXCLUSIVA
                  </span>

                  <Link
                    to="/first-access"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      color: 'var(--noir-text-primary)',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      letterSpacing: '0.1em',
                      textDecoration: 'none',
                    }}
                  >
                    <span>FIRST ACCESS</span>
                    <FiArrowRight size={14} color="var(--noir-gold-antique)" />
                  </Link>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
};

export default DropShowcase;
