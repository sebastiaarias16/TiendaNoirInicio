import { useState } from 'react';
import { Link } from 'react-router-dom';
import { register } from '../api/auth';
import '../styles/register.css';
import backgroundImage from '../assets/fondo2.png';

const Register = () => {
  const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const { name, email, password, confirmPassword } = form;

    if (!/\S+@\S+\.\S+/.test(email)) {
      return setError('Correo electrónico inválido.');
    }

    if (password !== confirmPassword) {
      return setError('Las contraseñas no coinciden.');
    }

    if (password.length < 6) {
      return setError('La contraseña debe tener al menos 6 caracteres.');
    }

    try {
      await register({ name, email, password });
      setSuccess('Registro exitoso. Revisa tu correo para verificar tu cuenta antes de iniciar sesión.');
    } catch (err) {
      setError(err.response?.data?.error || 'Error al registrar usuario.');
    }
  };

  return (
    <div className="register-wrapper" style={{ backgroundImage: `url(${backgroundImage})` }}>
      <div className="register-container">
        <form className="register-form" onSubmit={handleSubmit}>
          <h2>Crear Cuenta NOIR</h2>
          
          <p className="account-scope-note">
            Tu cuenta te permite gestionar tus órdenes, descargar facturas y registrar tu dirección de entrega en Bogotá D.C.
          </p>

          <div className="account-vs-vip-banner">
            <span className="vip-distinct-badge">DISTINCIÓN FIRST ACCESS VIP</span>
            <p>
              Crear tu cuenta NOIR es exclusivo para gestión de compras y no te suscribe de forma forzada a comunicaciones de marketing. Si deseas acceso prioritario a nuevos drops, puedes unirte voluntariamente a <Link to="/first-access">FIRST ACCESS</Link>.
            </p>
          </div>

          {error && <p className="error-message">{error}</p>}
          {success && <p className="success-message" style={{ color: 'var(--noir-accent-champagne)', fontSize: '0.85rem', marginBottom: '1rem', textAlign: 'center' }}>{success}</p>}

          <input type="text" name="name" placeholder="Nombre completo" value={form.name} onChange={handleChange} required />
          <input type="email" name="email" placeholder="Correo electrónico" value={form.email} onChange={handleChange} required />
          <input type="password" name="password" placeholder="Contraseña (mínimo 6 caracteres)" value={form.password} onChange={handleChange} required />
          <input type="password" name="confirmPassword" placeholder="Confirmar contraseña" value={form.confirmPassword} onChange={handleChange} required />

          <button type="submit">Crear Cuenta</button>
          <p className="login-link">¿Ya tienes una cuenta? <Link to="/login">Inicia sesión</Link></p>
        </form>
      </div>
    </div>
  );
};

export default Register;
