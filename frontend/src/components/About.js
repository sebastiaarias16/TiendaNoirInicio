import React from 'react';
import { motion } from 'framer-motion';
import { FiArrowRight } from 'react-icons/fi';
import { Link } from 'react-router-dom';

const About = () => {
  return (
    <section
      id="the-build"
      style={{
        backgroundColor: 'var(--noir-deep-black)',
        borderTop: '1px solid var(--noir-border-subtle)',
        borderBottom: '1px solid var(--noir-border-subtle)',
        padding: 'clamp(70px, 9vw, 130px) var(--space-lg)',
        position: 'relative',
        overflow: 'hidden',
      }}
      aria-label="The Build — Historia de los Fundadores y Construcción de NOIR"
    >
      <div className="container-wide">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: 'clamp(36px, 5vw, 64px)',
            alignItems: 'center',
          }}
        >
          {/* Narrative Column */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8 }}
          >
            <span
              className="editorial-label"
              style={{
                color: 'var(--noir-gold-antique)',
                letterSpacing: '0.22em',
                fontSize: '0.76rem',
                display: 'block',
                marginBottom: '12px',
              }}
            >
              THE BUILD &bull; DETRÁS DE NOIR
            </span>

            <h2
              style={{
                fontSize: 'clamp(2rem, 4.2vw, 3.2rem)',
                fontWeight: 800,
                letterSpacing: 'var(--tracking-tight)',
                color: 'var(--noir-text-primary)',
                textTransform: 'uppercase',
                lineHeight: 1.1,
                marginBottom: '24px',
              }}
            >
              FORJADO EN LA DISCIPLINA.
              <br />
              <span style={{ color: 'var(--noir-gold-luminous)' }}>
                DISEÑADO SIN ATAJOS.
              </span>
            </h2>

            <p
              style={{
                fontSize: 'clamp(0.92rem, 1.2vw, 1.02rem)',
                color: 'var(--noir-text-secondary)',
                lineHeight: 1.7,
                marginBottom: '18px',
              }}
            >
              NOIR nace en Bogotá de una obsesión compartida entre atletas y diseñadores: la convicción de que la indumentaria de alto rendimiento no debe comprometer la sobriedad, la presencia ni la arquitectura estética.
            </p>

            <p
              style={{
                fontSize: 'clamp(0.92rem, 1.2vw, 1.02rem)',
                color: 'var(--noir-text-secondary)',
                lineHeight: 1.7,
                marginBottom: '32px',
              }}
            >
              Cada silueta de <strong>NOIR ORIGEN — COLLECTION 001</strong> fue concebida desde el patronaje cero, testeada bajo esfuerzo real en entrenamientos de alta intensidad y ajustada milímetro a milímetro. Creemos en producir con propósito y en construir una comunidad que entiende que la evolución se forja a diario.
            </p>

            {/* Founder Note Box */}
            <div
              style={{
                borderLeft: '2px solid var(--noir-gold-antique)',
                paddingLeft: '20px',
                marginBottom: '32px',
              }}
            >
              <p
                style={{
                  fontSize: '0.88rem',
                  fontStyle: 'italic',
                  color: 'var(--noir-gold-luminous)',
                  lineHeight: 1.6,
                  margin: 0,
                }}
              >
                &ldquo;No diseñamos para satisfacer tendencias efímeras ni algoritmos masivos. Diseñamos armaduras para quienes han hecho de la disciplina su forma de vida.&rdquo;
              </p>
              <span
                style={{
                  display: 'block',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  letterSpacing: '0.14em',
                  color: 'var(--noir-text-muted)',
                  marginTop: '8px',
                  textTransform: 'uppercase',
                }}
              >
                — Atelier & Fundadores NOIR &bull; Bogotá, Colombia
              </span>
            </div>

            <Link
              to="/first-access"
              className="noir-btn noir-btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                borderColor: 'var(--noir-gold-antique)',
                color: 'var(--noir-gold-antique)',
                padding: '14px 28px',
                fontSize: '0.82rem',
                fontWeight: 700,
                letterSpacing: '0.12em',
              }}
            >
              <span>UNIRSE A LA COMUNIDAD FIRST ACCESS</span>
              <FiArrowRight size={16} />
            </Link>
          </motion.div>

          {/* Visual Column */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8, delay: 0.2 }}
            style={{
              position: 'relative',
            }}
          >
            <div
              style={{
                position: 'relative',
                border: '1px solid var(--noir-border-subtle)',
                overflow: 'hidden',
                backgroundColor: 'var(--noir-night-blue)',
                boxShadow: '0 20px 40px rgba(0,0,0,0.6)',
              }}
            >
              <img
                src="/Img/imageaboutNoir.jpg"
                alt="Atelier y confección NOIR"
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  filter: 'grayscale(25%) contrast(108%)',
                  objectFit: 'cover',
                  aspectRatio: '4 / 5',
                }}
              />

              {/* Decorative Corner Badge */}
              <div
                style={{
                  position: 'absolute',
                  bottom: '16px',
                  right: '16px',
                  background: 'rgba(8, 10, 14, 0.9)',
                  border: '1px solid var(--noir-gold-antique)',
                  padding: '8px 14px',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  letterSpacing: '0.16em',
                  color: 'var(--noir-gold-antique)',
                  textTransform: 'uppercase',
                }}
              >
                THE ARCHITECTURE OF MOVEMENT
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

export default About;
