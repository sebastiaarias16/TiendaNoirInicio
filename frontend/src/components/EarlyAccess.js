import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiArrowRight } from 'react-icons/fi';

const EarlyAccess = () => {
  return (
    <section
      style={{
        padding: 'clamp(60px, 8vw, 100px) var(--space-lg)',
        backgroundColor: 'var(--noir-bg-primary)',
        borderTop: '1px solid var(--noir-border-subtle)',
      }}
      aria-label="Acceso prioritario a la cápsula NOIR ORIGEN"
    >
      <div
        className="container-editorial"
        style={{
          backgroundColor: 'var(--noir-bg-secondary)',
          border: '1px solid rgba(212, 175, 55, 0.25)',
          padding: 'clamp(40px, 6vw, 80px) clamp(24px, 5vw, 64px)',
          textAlign: 'center',
          maxWidth: '860px',
          margin: '0 auto',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '2px',
            background: 'linear-gradient(90deg, transparent, #d4af37, transparent)',
          }}
        />

        <motion.span
          className="editorial-label"
          style={{
            marginBottom: 'var(--space-sm)',
            color: '#d4af37',
            letterSpacing: '0.2em',
            fontWeight: 700,
            display: 'inline-block',
          }}
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
        >
          COMMUNITY &bull; NOIR FIRST ACCESS
        </motion.span>

        <motion.h2
          style={{
            fontSize: 'clamp(1.8rem, 4vw, 3.2rem)',
            fontWeight: 900,
            letterSpacing: 'var(--tracking-tight)',
            lineHeight: 1.05,
            margin: 'var(--space-sm) 0 var(--space-md)',
            textTransform: 'uppercase',
          }}
          initial={{ opacity: 0, y: 15 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
        >
          THE FIRST TO EVOLVE.
        </motion.h2>

        <motion.p
          style={{
            maxWidth: '620px',
            margin: '0 auto var(--space-xl)',
            fontSize: '0.94rem',
            color: 'var(--noir-text-secondary)',
            lineHeight: 1.65,
          }}
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
        >
          Asegura tu lugar en la lista preferencial antes del lanzamiento oficial de la primera colección <strong>NOIR ORIGEN</strong>.
          Disfruta de <strong>48 horas de acceso anticipado</strong>, prioridad de contacto al abrirse el drop, preferencia de talla registrada sujeta a disponibilidad, atención personalizada vía WhatsApp y reconocimiento honorífico como Founding Member.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          <Link
            to="/first-access"
            className="noir-btn noir-btn-primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '12px',
              padding: '16px 36px',
              backgroundColor: 'var(--noir-gold-antique)',
              color: '#080A0E',
              fontWeight: 800,
              fontSize: '0.88rem',
              letterSpacing: '0.14em',
              textDecoration: 'none',
              borderRadius: 0,
            }}
          >
            <span>REGISTRARME EN FIRST ACCESS // VIP</span>
            <FiArrowRight size={18} />
          </Link>
        </motion.div>

        <div
          style={{
            marginTop: '32px',
            display: 'flex',
            justifyContent: 'center',
            gap: '20px',
            fontSize: '0.74rem',
            color: 'var(--noir-gold-luminous)',
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            flexWrap: 'wrap',
          }}
        >
          <span>&bull; ACCESO ANTICIPADO 48H</span>
          <span>&bull; PRIORIDAD DE CONTACTO</span>
          <span>&bull; PREFERENCIA DE TALLA</span>
          <span>&bull; CONCIERGE WHATSAPP</span>
          <span>&bull; FOUNDING MEMBER</span>
        </div>
      </div>
    </section>
  );
};

export default EarlyAccess;
