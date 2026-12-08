import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { login } from '../api/auth';
import '../styles/login.css';
import backgroundImage from '../assets/fondo2.png';

const Login = ({ setUser }) => {
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      const user = await login(form);
      if (user) {
        setUser(user);
        navigate('/');
      } else {
        setError('Credenciales incorrectas o cuenta aún no verificada.');
      }
    } catch (err) {
      setError(typeof err === 'string' ? err : 'Credenciales incorrectas o cuenta aún no verificada.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="login-wrapper"
      style={{ backgroundImage: `url(${backgroundImage})` }}
    >
      <div className="login-container">
        <form className="login-form" onSubmit={handleSubmit}>
          <h2>INICIAR SESIÓN</h2>
          {error && <p className="error-message" style={{ color: '#ff8a80', fontSize: '0.82rem', marginBottom: '1rem', textAlign: 'center' }}>{error}</p>}
          <input type="email" name="email" placeholder="Correo electrónico" value={form.email} onChange={handleChange} required />
          <input type="password" name="password" placeholder="Contraseña" value={form.password} onChange={handleChange} required />
          
          <button type="submit" disabled={isLoading}>
            {isLoading ? 'Ingresando...' : 'Ingresar a NOIR'}
          </button>

          <div style={{ textAlign: 'center', marginTop: '12px', marginBottom: '4px' }}>
            <Link to="/forgot-password" style={{ color: 'var(--noir-accent-champagne)', fontSize: '0.8rem', textDecoration: 'none' }}>
              ¿Olvidaste tu contraseña?
            </Link>
          </div>

          <p className="login-link">¿No tienes una cuenta? <Link to="/register">Regístrate</Link></p>
        </form>
      </div>
    </div>
  );
};

export default Login;
