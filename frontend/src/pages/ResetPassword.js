import React, { useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { resetPassword } from '../api/auth';
import '../styles/login.css';
import backgroundImage from '../assets/fondo2.png';

const ResetPassword = () => {
  const { token } = useParams();
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!token) {
      return setError('Token de recuperación ausente o inválido.');
    }

    if (password.length < 6) {
      return setError('La nueva contraseña debe tener al menos 6 caracteres.');
    }

    if (password !== confirmPassword) {
      return setError('Las contraseñas no coinciden.');
    }

    setLoading(true);

    try {
      await resetPassword(token, password);
      setSuccess(true);
      setTimeout(() => {
        navigate('/login');
      }, 3500);
    } catch (err) {
      setError(typeof err === 'string' ? err : 'El enlace de recuperación es inválido, ha expirado o ya ha sido utilizado.');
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
          <h2>NUEVA CONTRASEÑA</h2>

          {!success ? (
            <>
              <p style={{ color: 'var(--noir-text-secondary)', fontSize: '0.82rem', textAlign: 'center', marginBottom: '1.5rem', lineHeight: '1.4' }}>
                Ingresa y confirma tu nueva clave de acceso para tu cuenta NOIR.
              </p>

              {error && (
                <p className="error-message" style={{ color: '#ff8a80', fontSize: '0.82rem', marginBottom: '1rem', textAlign: 'center' }}>
                  {error}
                </p>
              )}

              <input
                type="password"
                placeholder="Nueva contraseña (mínimo 6 caracteres)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              <input
                type="password"
                placeholder="Confirmar nueva contraseña"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />

              <button type="submit" disabled={loading}>
                {loading ? 'Actualizando...' : 'Actualizar Contraseña'}
              </button>
            </>
          ) : (
            <div style={{ textAlign: 'center', padding: '0.5rem 0' }}>
              <p style={{ color: 'var(--noir-accent-champagne)', fontSize: '0.95rem', fontWeight: '600', marginBottom: '1rem' }}>
                ✅ Tu contraseña ha sido actualizada con éxito.
              </p>
              <p style={{ color: 'var(--noir-text-secondary)', fontSize: '0.8rem', marginBottom: '1.5rem' }}>
                Redirigiendo al inicio de sesión en unos segundos...
              </p>
              <Link to="/login" className="noir-btn noir-btn-primary" style={{ display: 'inline-block', width: 'auto', padding: '10px 20px', textDecoration: 'none' }}>
                Iniciar Sesión Ahora
              </Link>
            </div>
          )}

          <p className="login-link">
            ¿Deseas volver? <Link to="/login">Ir a Iniciar Sesión</Link>
          </p>
        </form>
      </div>
    </div>
  );
};

export default ResetPassword;
