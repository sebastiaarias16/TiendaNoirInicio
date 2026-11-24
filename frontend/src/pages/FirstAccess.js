import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { FiCheck, FiArrowRight, FiShield, FiX, FiCheckCircle } from 'react-icons/fi';
import { FaWhatsapp } from 'react-icons/fa';
import { registerVipLead } from '../api/vipApi';
import { getImageSrc } from '../utils/productUtils';
import '../styles/firstAccess.css';

const CAPSULE_PRODUCTS = [
  {
    code: 'NO-OR-001',
    name: 'NO-OR-001 Oversized Tee',
    category: 'Tops // Streetwear',
    specs: 'Heavyweight French Terry 240 GSM • Drop-shoulder estructurado • Cuello rib de 1.25" reforzado • Tratamiento pre-encogido.',
    badge: 'FIRST RUN LIMITED',
    image: '/uploads/productos/hombre/camisa_oversize/Camisa_Overzise_Frontal_posterior1.jpg',
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    code: 'NO-OR-002M',
    name: "NO-OR-002M Men's Training Shorts",
    category: 'Bottoms // Athletic Performance',
    specs: 'Tejido técnico transpirable de secado rápido • Pretina ergonómica con cordón de ajuste • Bolsillos laterales y corte de movilidad profunda.',
    badge: 'ATHLETIC TRAINING',
    image: '/uploads/productos/hombre/pantaloneta/pantaloneta_Frontal1.jpg',
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    code: 'NO-OR-002W',
    name: 'NO-OR-002W Legging Elite Women',
    category: 'Bottoms // High-Rise Sculpt',
    specs: 'Compresión media-alta de alta densidad • Banda de cintura Zero-Slip • Tejido opaco 100% anti-transparencia • Efecto moldeador continuo.',
    badge: 'SCULPT & HOLD TECHNOLOGY',
    image: '/uploads/productos/mujer/leggings/legguins_Frontal1.jpg',
    sizes: ['XS', 'S', 'M', 'L'],
  },
];

const VIP_BENEFITS = [
  {
    num: '01',
    title: 'Acceso Anticipado 48H',
    desc: 'Acceso anticipado de 48 horas a la tienda privada antes de la apertura general al público.',
  },
  {
    num: '02',
    title: 'Prioridad de Contacto',
    desc: 'Notificación y enlace directo de acceso al drop antes que el público general, según tu orden de registro.',
  },
  {
    num: '03',
    title: 'Preferencia de Talla',
    desc: 'Preferencia de talla registrada para la confección del tiraje, sin garantía de disponibilidad en caso de agotamiento de stock.',
  },
  {
    num: '04',
    title: 'Atención por WhatsApp',
    desc: 'Atención personalizada por WhatsApp para resolver dudas sobre confección, fit y despacho de tu orden.',
  },
  {
    num: '05',
    title: 'Founding Member',
    desc: 'Reconocimiento honorífico como Founding Member del lanzamiento inaugural de la primera cápsula oficial NOIR ORIGEN.',
  },
];

const FirstAccess = () => {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [selectedProducts, setSelectedProducts] = useState(['NO-OR-001 Oversized Tee']);
  const [productSizes, setProductSizes] = useState({
    'NO-OR-001 Oversized Tee': 'M',
    "NO-OR-002M Men's Training Shorts": 'M',
    'NO-OR-002W Legging Elite Women': 'S',
  });
  const [purchaseIntent, setPurchaseIntent] = useState('acceso_anticipado');
  const [dataProcessingConsent, setDataProcessingConsent] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedData, setSubmittedData] = useState(null);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);

  // Toggle selección de prendas de la cápsula
  const toggleProduct = (productName) => {
    setSelectedProducts((prev) => {
      if (prev.includes(productName)) {
        if (prev.length === 1) return prev; // Mantener al menos 1
        return prev.filter((p) => p !== productName);
      }
      return [...prev, productName];
    });
  };

  const scrollToForm = () => {
    const el = document.getElementById('first-access-form');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    // Validaciones en cliente
    if (!fullName || fullName.trim().length < 3) {
      setErrorMsg('Por favor ingresa tu nombre completo (mínimo 3 caracteres).');
      return;
    }

    const cleanPhoneDigits = phone.replace(/\D/g, '');
    const isValidColPhone =
      (cleanPhoneDigits.length === 10 && cleanPhoneDigits.startsWith('3')) ||
      (cleanPhoneDigits.length === 12 && cleanPhoneDigits.startsWith('573'));

    if (!isValidColPhone) {
      setErrorMsg('Por favor ingresa un número de teléfono celular colombiano válido (ej: 300 123 4567).');
      return;
    }

    if (!city || city.trim().length < 2) {
      setErrorMsg('Por favor indica tu ciudad de residencia.');
      return;
    }

    if (!selectedProducts || selectedProducts.length === 0) {
      setErrorMsg('Debes seleccionar al menos una prenda de interés de la cápsula.');
      return;
    }

    if (!dataProcessingConsent) {
      setErrorMsg('Debes autorizar el tratamiento de datos personales conforme a la Ley 1581 de 2012 para registrarte en la lista VIP.');
      return;
    }

    setLoading(true);

    try {
      const formattedSizes = selectedProducts.map(
        (p) => `${p}: ${productSizes[p] || 'M'}`
      );

      const payload = {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        city: city.trim(),
        interestedProducts: selectedProducts,
        sizes: formattedSizes,
        purchaseIntent,
        dataProcessingConsent: true,
        marketingConsent,
      };

      const response = await registerVipLead(payload);
      setSubmittedData({
        ...response.lead,
        message: response.message,
        updated: response.updated,
      });
      window.scrollTo({ top: 120, behavior: 'smooth' });
    } catch (err) {
      setErrorMsg(err.message || 'Error al enviar el registro. Por favor verifica tus datos e intenta nuevamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="noir-first-access-page">
      {/* SECTION A: HERO */}
      <section className="first-access-hero" aria-label="Introducción NOIR First Access">
        <div className="container-editorial">
          <div className="first-access-badge-pill">
            <span className="pulse-dot" />
            NOIR FIRST ACCESS &bull; CAPSULE 01
          </div>

          <h1>THE FIRST TO EVOLVE.</h1>

          <p className="hero-sub">
            Acceso prioritario a la primera cápsula oficial de <strong>NOIR ORIGEN</strong>.
            Cupos estrictamente limitados para miembros fundadores en Colombia.
          </p>

          {!submittedData && (
            <button
              type="button"
              className="first-access-hero-cta"
              onClick={scrollToForm}
              aria-label="Ir al formulario de registro VIP"
            >
              <span>JOIN THE LIST</span>
              <FiArrowRight size={18} />
            </button>
          )}

          <div className="first-access-meta-bar">
            <span>&bull; BOGOTÁ &bull; COLOMBIA</span>
            <span>&bull; FIRST RUN NUMERADO</span>
            <span>&bull; 48H WINDOW</span>
          </div>
        </div>
      </section>

      {/* CONFIRMATION VIEW (SECTION G) OR INTERACTIVE REGISTRATION FLOW */}
      {submittedData ? (
        <section className="first-access-section" aria-label="Confirmación de Registro VIP">
          <div className="first-access-confirmation-view">
            <div className="confirm-icon-ring">
              <FiCheckCircle size={36} />
            </div>

            <h2>WELCOME TO NOIR FIRST ACCESS.</h2>
            <p className="confirm-sub">YA ERES PARTE DEL COMIENZO.</p>

            <div className="confirm-details-box">
              <div className="confirm-detail-row">
                <span className="confirm-detail-label">Titular Registrado</span>
                <span className="confirm-detail-value">{submittedData.fullName}</span>
              </div>
              <div className="confirm-detail-row">
                <span className="confirm-detail-label">Línea de Contacto</span>
                <span className="confirm-detail-value">{submittedData.phone}</span>
              </div>
              <div className="confirm-detail-row">
                <span className="confirm-detail-label">Prendas Reservadas</span>
                <span className="confirm-detail-value">
                  {submittedData.interestedProducts?.join(' • ') || 'Cápsula NOIR ORIGEN'}
                </span>
              </div>
              <div className="confirm-detail-row">
                <span className="confirm-detail-label">Estado</span>
                <span className="confirm-detail-value" style={{ color: '#d4af37' }}>
                  {submittedData.updated ? 'PREFERENCIAS ACTUALIZADAS' : 'RESERVA CONFIRMADA'}
                </span>
              </div>
            </div>

            <p style={{ fontSize: '0.88rem', color: 'rgba(255, 255, 255, 0.7)', marginBottom: '28px', lineHeight: 1.6 }}>
              Te notificaremos con prioridad 48 horas antes del lanzamiento oficial para que accedas a la preventa anticipada y elijas tu talla preferida según disponibilidad.
            </p>

            <div className="confirm-actions">
              {submittedData.marketingConsent && (
                <a
                  href={`https://wa.me/573124252861?text=Hola%20NOIR,%20acabo%20de%20registrarme%20en%20FIRST%20ACCESS%20para%20la%20c%C3%A1psula%20NOIR%20ORIGEN.%20Mi%20nombre%20es%20${encodeURIComponent(submittedData.fullName)}.`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="confirm-whatsapp-btn"
                >
                  <FaWhatsapp size={20} />
                  <span>CONECTAR POR WHATSAPP CON EL ATELIER</span>
                </a>
              )}

              <Link to="/products" className="confirm-nav-btn">
                EXPLORAR CATÁLOGO DISPONIBLE
              </Link>

              <Link to="/" className="confirm-nav-btn" style={{ border: 'none', color: 'rgba(255,255,255,0.5)' }}>
                VOLVER AL INICIO
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* SECTION B: CAPSULE PRESENTATION */}
          <section className="first-access-section" aria-label="Presentación de la Cápsula NOIR ORIGEN">
            <div className="container-wide">
              <div className="section-header-editorial">
                <span className="section-label-gold">THE NOIR ORIGEN CAPSULE</span>
                <h2>FIRST CAPSULE RUN</h2>
                <p>
                  Tres siluetas esenciales concebidas para la transición fluida entre el entrenamiento de alto rendimiento y el streetwear contemporáneo.
                  Haz clic en las prendas para agregarlas a tus preferencias prioritarias.
                </p>
              </div>

              <div className="capsule-cards-grid">
                {CAPSULE_PRODUCTS.map((prod) => {
                  const isSelected = selectedProducts.includes(prod.name);
                  return (
                    <article
                      key={prod.code}
                      className={`capsule-card ${isSelected ? 'selected' : ''}`}
                      onClick={() => toggleProduct(prod.name)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          toggleProduct(prod.name);
                        }
                      }}
                      aria-pressed={isSelected}
                    >
                      <div className="capsule-img-wrapper">
                        <img
                          src={getImageSrc({ imagen: prod.image })}
                          alt={prod.name}
                          loading="lazy"
                        />
                        <span className="capsule-badge-tag">{prod.badge}</span>
                        <div className="capsule-select-overlay">
                          {isSelected && <FiCheck size={18} strokeWidth={3} />}
                        </div>
                      </div>

                      <div className="capsule-info">
                        <span className="capsule-code">{prod.code}</span>
                        <h3 className="capsule-title">{prod.name}</h3>
                        <p className="capsule-specs">{prod.specs}</p>
                        <button
                          type="button"
                          className="capsule-select-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleProduct(prod.name);
                          }}
                        >
                          {isSelected ? '✓ SELECCIONADA EN TU LISTA' : '+ AGREGAR A INTERÉS'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>

          {/* SECTION C: VIP BENEFITS */}
          <section className="first-access-section" aria-label="Beneficios Exclusivos VIP">
            <div className="container-wide">
              <div className="section-header-editorial">
                <span className="section-label-gold">PRIVILEGIOS RESERVADOS</span>
                <h2>MORE THAN ACCESS. YOU BELONG HERE.</h2>
                <p>
                  Ser parte de NOIR FIRST ACCESS no es solo una lista de espera. Es el acceso prioritario al lanzamiento inaugural de nuestra marca.
                </p>
              </div>

              <div className="vip-benefits-grid">
                {VIP_BENEFITS.map((b) => (
                  <div key={b.num} className="benefit-card">
                    <span className="benefit-num">NOIR // {b.num}</span>
                    <h3 className="benefit-title">{b.title}</h3>
                    <p className="benefit-desc">{b.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* SECTION D, E, F: REGISTRATION FORM */}
          <section className="first-access-section" id="first-access-form" aria-label="Formulario de Registro VIP">
            <div className="container-editorial">
              <div className="section-header-editorial" style={{ marginBottom: '32px' }}>
                <span className="section-label-gold">RESERVA DE CUPO</span>
                <h2>SOLICITAR FIRST ACCESS</h2>
                <p>
                  Diligencia tus datos para asegurar tu plaza prioritaria en el lanzamiento de la cápsula NOIR ORIGEN.
                </p>
              </div>

              <div className="vip-form-container">
                {errorMsg && (
                  <div className="vip-error-banner" role="alert">
                    {errorMsg}
                  </div>
                )}

                <form onSubmit={handleSubmit} noValidate>
                  <div className="vip-form-grid">
                    {/* Full Name */}
                    <div className="vip-form-field">
                      <label htmlFor="fa-fullName" className="vip-form-label">
                        Nombre Completo <span className="req">*</span>
                      </label>
                      <input
                        id="fa-fullName"
                        type="text"
                        className="vip-form-input"
                        placeholder="Ej. Sebastián Arias"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                        disabled={loading}
                      />
                    </div>

                    {/* WhatsApp Phone */}
                    <div className="vip-form-field">
                      <label htmlFor="fa-phone" className="vip-form-label">
                        WhatsApp Celular <span className="req">*</span>
                      </label>
                      <input
                        id="fa-phone"
                        type="tel"
                        className="vip-form-input"
                        placeholder="Ej. 300 123 4567"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        required
                        disabled={loading}
                      />
                      <span className="vip-form-helper">Formato celular Colombia (10 dígitos).</span>
                    </div>

                    {/* City */}
                    <div className="vip-form-field">
                      <label htmlFor="fa-city" className="vip-form-label">
                        Ciudad de Residencia <span className="req">*</span>
                      </label>
                      <input
                        id="fa-city"
                        type="text"
                        className="vip-form-input"
                        placeholder="Ej. Bogotá D.C."
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        required
                        disabled={loading}
                      />
                    </div>

                    {/* Email (Optional) */}
                    <div className="vip-form-field">
                      <label htmlFor="fa-email" className="vip-form-label">
                        Correo Electrónico (Opcional)
                      </label>
                      <input
                        id="fa-email"
                        type="email"
                        className="vip-form-input"
                        placeholder="Ej. contacto@ejemplo.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={loading}
                      />
                    </div>

                    {/* Sizes Selection per Reference */}
                    <div className="vip-form-field full-width">
                      <span className="vip-form-label">
                        Talla Específica por Prenda <span className="req">*</span>
                      </span>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '4px' }}>
                        {selectedProducts.map((prodName) => {
                          const prod = CAPSULE_PRODUCTS.find((p) => p.name === prodName);
                          if (!prod) return null;
                          const currentSize = productSizes[prodName] || prod.sizes[0];
                          return (
                            <div
                              key={prodName}
                              style={{
                                background: '#0b0b0b',
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                padding: '12px 16px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '10px',
                              }}
                            >
                              <div>
                                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#d4af37', letterSpacing: '0.1em' }}>
                                  {prod.code}
                                </span>
                                <span style={{ fontSize: '0.82rem', color: '#ffffff', marginLeft: '8px', fontWeight: 600 }}>
                                  {prod.name.replace(prod.code + ' ', '')}
                                </span>
                              </div>
                              <div className="size-pills-selector">
                                {prod.sizes.map((sz) => (
                                  <button
                                    key={sz}
                                    type="button"
                                    className={`size-pill-btn ${currentSize === sz ? 'active' : ''}`}
                                    onClick={() => setProductSizes((prev) => ({ ...prev, [prodName]: sz }))}
                                    disabled={loading}
                                    title={`Seleccionar talla ${sz} para ${prod.name}`}
                                  >
                                    {sz}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <span className="vip-form-helper">
                        Tallas técnicas específicas por prenda (NOIR no utiliza tallajes universales ni OVERSIZE FIT genérico).
                      </span>
                    </div>

                    {/* Purchase Intent */}
                    <div className="vip-form-field full-width">
                      <label htmlFor="fa-intent" className="vip-form-label">
                        Intención de Acceso
                      </label>
                      <select
                        id="fa-intent"
                        className="vip-form-select"
                        value={purchaseIntent}
                        onChange={(e) => setPurchaseIntent(e.target.value)}
                        disabled={loading}
                      >
                        <option value="acceso_anticipado">
                          Quiero acceder a la preventa anticipada de 48 horas
                        </option>
                        <option value="preventa">
                          Quiero conocer disponibilidad de tallas y precios antes del drop general
                        </option>
                        <option value="conocer">
                          Solo deseo recibir la alerta del drop oficial
                        </option>
                      </select>
                    </div>
                  </div>

                  {/* Consents (Section E) */}
                  <div className="consents-container">
                    {/* Mandatory Habeas Data */}
                    <label className="consent-row">
                      <input
                        type="checkbox"
                        className="consent-checkbox"
                        checked={dataProcessingConsent}
                        onChange={(e) => setDataProcessingConsent(e.target.checked)}
                        disabled={loading}
                        required
                      />
                      <span className="consent-text">
                        <strong style={{ color: '#d4af37' }}>* Obligatorio:</strong> Autorizo de manera libre y expresa el tratamiento de mis datos personales para fines de registro en la lista VIP de NOIR FIRST ACCESS de acuerdo con la Ley Estatutaria 1581 de 2012 de Colombia.
                        <button
                          type="button"
                          className="consent-legal-link"
                          onClick={(e) => {
                            e.preventDefault();
                            setIsLegalModalOpen(true);
                          }}
                        >
                          Ver términos de tratamiento de datos
                        </button>
                      </span>
                    </label>

                    {/* Optional Marketing WhatsApp */}
                    <label className="consent-row">
                      <input
                        type="checkbox"
                        className="consent-checkbox"
                        checked={marketingConsent}
                        onChange={(e) => setMarketingConsent(e.target.checked)}
                        disabled={loading}
                      />
                      <span className="consent-text">
                        Deseo recibir confirmación, enlaces prioritarios y alertas directas a través de mi WhatsApp oficial y/o correo electrónico cuando se active la ventana de compra de la cápsula.
                      </span>
                    </label>
                  </div>

                  {/* Submit Button (Section F) */}
                  <button
                    type="submit"
                    className="vip-submit-btn"
                    disabled={loading}
                    aria-label="Confirmar solicitud de acceso anticipado"
                  >
                    {loading ? (
                      <span>PROCESANDO RESERVA VIP...</span>
                    ) : (
                      <>
                        <span>GET EARLY ACCESS &bull; SOLICITAR ACCESO VIP</span>
                        <FiArrowRight size={18} />
                      </>
                    )}
                  </button>
                </form>
              </div>
            </div>
          </section>
        </>
      )}

      {/* HABEAS DATA LEGAL MODAL */}
      {isLegalModalOpen && (
        <div className="legal-modal-backdrop" role="dialog" aria-modal="true">
          <div className="legal-modal-card">
            <div className="legal-modal-header">
              <h3 className="legal-modal-title">
                <FiShield style={{ marginRight: '8px', verticalAlign: 'middle' }} />
                Tratamiento de Datos Personales (Ley 1581 de 2012)
              </h3>
              <button
                type="button"
                className="legal-modal-close-btn"
                onClick={() => setIsLegalModalOpen(false)}
                aria-label="Cerrar ventana de términos"
              >
                <FiX />
              </button>
            </div>

            <div className="legal-modal-body">
              <p>
                <strong>Responsable del Tratamiento:</strong> Sebastián Arias Mulato (Persona Natural) &bull; <strong>Nombre Comercial:</strong> NOIR &bull; <strong>Dirección de Notificaciones:</strong> Carrera 95a #90-51 sur, Bogotá D.C., Colombia &bull; <strong>Correo Habeas Data:</strong> <a href="mailto:noiroff2025@gmail.com" style={{ color: '#d4af37' }}>noiroff2025@gmail.com</a> &bull; <strong>Línea Oficial / WhatsApp:</strong> +57 312 425 2861.
              </p>
              <p>
                En estricto cumplimiento de la <strong>Ley Estatutaria 1581 de 2012</strong> y el <strong>Decreto 1377 de 2013</strong> de la República de Colombia, te informamos que al diligenciar y enviar el formulario de <strong>NOIR FIRST ACCESS</strong>, tus datos personales serán recolectados y almacenados de manera segura para las siguientes finalidades legítimas:
              </p>
              <ul>
                <li>Gestión, validación y confirmación de tu plaza preferencial en la lista VIP de NOIR FIRST ACCESS.</li>
                <li>Dimensionamiento técnico de confección y proyección de tallajes para el lanzamiento de la cápsula NOIR ORIGEN.</li>
                <li>Soporte y atención de consultas sobre especificaciones de producto y logística.</li>
                <li>Envío opcional de alertas anticipadas por WhatsApp y correo electrónico cuando se aperture la ventana de compra de 48 horas exclusivas (solo si autorizas la casilla correspondiente).</li>
              </ul>
              <p>
                <strong>Derechos del Titular:</strong> Tienes derecho a conocer, actualizar, rectificar y solicitar la supresión de tus datos personales, así como a revocar la autorización otorgada mediante solicitud escrita a <a href="mailto:noiroff2025@gmail.com" style={{ color: '#d4af37' }}>noiroff2025@gmail.com</a> o vía WhatsApp al +57 312 425 2861 (términos de ley: 10 días hábiles para consultas y 15 días hábiles para reclamos).
              </p>
              <p>
                Tus datos no serán vendidos, transferidos ni compartidos con terceros comerciales ajenos a la operación de NOIR.
              </p>
              <p style={{ marginTop: '12px' }}>
                Puedes consultar el documento normativo completo en nuestra{' '}
                <Link
                  to="/politica-de-privacidad"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#d4af37', textDecoration: 'underline' }}
                >
                  Política de Tratamiento de Datos Personales (Versión 1.1)
                </Link>.
              </p>
            </div>

            <div style={{ textAlign: 'right', marginTop: '20px' }}>
              <button
                type="button"
                className="noir-btn noir-btn-primary"
                style={{ padding: '10px 24px', fontSize: '0.8rem' }}
                onClick={() => {
                  setDataProcessingConsent(true);
                  setIsLegalModalOpen(false);
                }}
              >
                ENTENDIDO Y ACEPTAR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FirstAccess;
