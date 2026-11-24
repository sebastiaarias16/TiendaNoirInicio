import React from 'react';
import { motion } from 'framer-motion';

const BrandStatement = () => {
  return (
    <section
      id="brand-statement"
      style={{
        backgroundColor: 'var(--noir-deep-black)',
        borderTop: '1px solid var(--noir-border-subtle)',
        borderBottom: '1px solid var(--noir-border-subtle)',
        padding: 'clamp(70px, 9vw, 130px) var(--space-lg)',
        textAlign: 'center',
        position: 'relative',
        overflow: 'hidden',
      }}
      aria-label="Presentación y Filosofía de Marca NOIR"
    >
      <div
        style={{
          maxWidth: '940px',
          margin: '0 auto',
          position: 'relative',
          zIndex: 1,
        }}
      >
        {/* Panther Totem Emblem */}
        <motion.div
          initial={{ opacity: 0, scale: 0.85 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7 }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, rgba(198, 161, 91, 0.15) 0%, rgba(16, 24, 39, 0.4) 100%)',
            border: '1px solid var(--noir-gold-antique)',
            marginBottom: 'var(--space-md)',
            boxShadow: '0 0 24px rgba(198, 161, 91, 0.18)',
          }}
          aria-hidden="true"
        >
          {/* Stylized Panther Silhouette SVG */}
          <svg viewBox="0 0 32 32" width="30" height="30" fill="var(--noir-gold-antique)">
            <path d="M28.8 12.4c-.4-.9-1.2-1.7-2.1-2.2-1.1-.6-2.4-.8-3.6-.8-.7 0-1.4.1-2.1.3-.9-1.6-2.5-2.7-4.4-3-1.6-.2-3.2.3-4.4 1.4-1.2-.4-2.5-.5-3.8-.2-1.7.4-3.1 1.6-3.8 3.2-.8 1.8-.7 3.9.3 5.6.8 1.4 2.1 2.4 3.6 2.8.2.9.7 1.7 1.4 2.3.8.7 1.9 1.1 3 1.1h.4c.8 1.2 2 2.1 3.5 2.5 1.5.4 3.1.2 4.5-.6 1.3-.8 2.2-2.1 2.5-3.6.4-.3.9-.7 1.3-1.1 1.2-1.2 1.9-2.8 1.9-4.5 0-.9-.2-1.8-.6-2.7zm-4.3 4.2c-.4.4-.9.7-1.4.9-.3-.5-.7-.9-1.2-1.2-.2-.8-.7-1.4-1.3-1.8-.6-.4-1.4-.7-2.2-.7-.9 0-1.7.3-2.4.8-.4-.3-.9-.5-1.5-.5-.7 0-1.4.3-1.9.8-.6-.6-1.5-.9-2.4-.8-.8.1-1.6.6-2 1.3-.4-.5-1-.8-1.7-.8-.8 0-1.6.4-2.1 1-.4-.8-.4-1.8 0-2.6.4-.8 1.1-1.4 2-1.6.7-.1 1.4-.1 2 .2.5.3 1.1.3 1.6 0 .5-.3.8-.8.8-1.4 0-.8.4-1.5 1.1-1.9.7-.4 1.5-.4 2.2-.1.5.2 1 .2 1.5 0 .5-.2.8-.7.9-1.2.2-.9.9-1.6 1.8-1.8 1-.2 2 .1 2.7.8.4.4 1 .6 1.6.5.6-.1 1.1-.4 1.4-.9.6-.8 1.6-1.2 2.6-.9 1 .2 1.7 1 1.9 2 .1.6.5 1.1 1 1.4.6.3 1.2.3 1.8.1.6 0 1.2.1 1.7.4.4.2.8.6 1 1.1.2.5.3 1 .1 1.5-.1.8-.6 1.6-1.3 2.1z"/>
          </svg>
        </motion.div>

        <motion.span
          className="editorial-label"
          style={{
            marginBottom: 'var(--space-sm)',
            color: 'var(--noir-gold-antique)',
            letterSpacing: '0.22em',
            fontSize: '0.76rem',
            display: 'block',
          }}
          initial={{ opacity: 0, y: 15 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
        >
          THE PANTHER PHILOSOPHY &bull; IDENTITY & DISCIPLINE
        </motion.span>

        <motion.h2
          style={{
            fontSize: 'clamp(1.8rem, 4vw, 3.4rem)',
            fontWeight: 800,
            lineHeight: 1.1,
            letterSpacing: 'var(--tracking-tight)',
            color: 'var(--noir-text-primary)',
            textTransform: 'uppercase',
            margin: 'var(--space-sm) 0 var(--space-md)',
          }}
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, delay: 0.1 }}
        >
          LA FUERZA NACE EN EL SILENCIO.
          <br />
          <span style={{ color: 'var(--noir-gold-luminous)' }}>
            LA EVOLUCIÓN SE CONSTRUYE CON DISCIPLINA.
          </span>
        </motion.h2>

        <motion.p
          style={{
            maxWidth: '680px',
            margin: '0 auto var(--space-md)',
            fontSize: 'clamp(0.92rem, 1.3vw, 1.05rem)',
            color: 'var(--noir-text-secondary)',
            lineHeight: 1.7,
          }}
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, delay: 0.2 }}
        >
          Inspirados en la pantera —el tótem de la fuerza controlada, el sigilo y la presencia implacable—, en NOIR concebimos prendas deportivas de alta ingeniería que trascienden el gimnasio. No perseguimos tendencias pasajeras: perfeccionamos siluetas, costuras y estructuras pensadas para quienes eligen evolucionar sin atajos.
        </motion.p>
      </div>
    </section>
  );
};

export default BrandStatement;
