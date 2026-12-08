import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { forgotPassword } from '../api/auth';
import '../styles/login.css';
import backgroundImage from '../assets/fondo2.png';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [infoMessage, setInfoMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email || !/\S+@\S+\.\S+/.test(email)) {
      return setError('Por favor ingresa un correo electrónico válido.');
    }

    setLoading(true);

    try {
      const response = await forgotPassword(email);
      setSubmitted(true);
      setInfoMessage(
        (response && response.message) ||
        'Si el correo electrónico está registrado, recibirás un enlace seguro para restablecer tu contraseña.'
      );
    } catch (err) {
      setError(typeof err === 'string' ? err : 'Error al procesar la solicitud. Intenta nuevamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="login-wrapper"
      style={{ backgroundImage: `url(${backgroundImage})` }}
    >
      <div className="login-container">
        <form className="login-form" onSubmit={handleSubmit}>
          <h2>RECUPERAR CONTRASEÑA</h2>

          {!submitted ? (
            <>
              <p style={{ color: 'var(--noir-text-secondary)', fontSize: '0.82rem', textAlign: 'center', marginBottom: '1.5rem', lineHeight: '1.4' }}>
                Ingresa el correo asociado a tu cuenta NOIR y te enviaremos las instrucciones de recuperación.
              </p>

              {error && (
                <p className="error-message" style={{ color: '#ff8a80', fontSize: '0.82rem', marginBottom: '1rem', textAlign: 'center' }}>
                  {error}
                </p>
              )}

              <input
                type="email"
                placeholder="Correo electrónico"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />

              <button type="submit" disabled={loading}>
                {loading ? 'Procesando...' : 'Enviar Enlace'}
              </button>
            </>
          ) : (
            <div style={{ textAlign: 'center', padding: '0.5rem 0' }}>
              <p style={{ color: 'var(--noir-text-primary)', fontSize: '0.9rem', marginBottom: '1rem', lineHeight: '1.5' }}>
                {infoMessage}
              </p>
            </div>
          )}

          <p className="login-link">
            ¿Recordaste tu contraseña? <Link to="/login">Volver a Iniciar Sesión</Link>
          </p>
        </form>
      </div>
    </div>
  );
};

export default ForgotPassword;
