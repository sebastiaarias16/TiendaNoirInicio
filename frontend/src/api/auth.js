import axios from 'axios';
import { buildApiUrl } from '../config/apiConfig';

export const register = async (userData) => {
  const res = await axios.post(buildApiUrl('/auth/register'), userData);
  return res.data;
};

export const login = async (userData) => {
  try {
    const res = await axios.post(buildApiUrl('/auth/login'), userData);

    // Guarda el token y el usuario en localStorage
    localStorage.setItem('token', res.data.token);
    localStorage.setItem('user', JSON.stringify(res.data.user));

    return res.data.user;
  } catch (error) {
    throw error.response?.data?.error || 'Error en el inicio de sesión';
  }
};

export const getUser = async () => {
  const token = localStorage.getItem('token');
  if (!token) return null;

  try {
    const res = await axios.get(buildApiUrl('/auth/user'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.data;
  } catch (error) {
    console.error('Error obteniendo el usuario:', error);
    return null;
  }
};

export const forgotPassword = async (email) => {
  try {
    const res = await axios.post(buildApiUrl('/auth/forgot-password'), { email });
    return res.data;
  } catch (error) {
    throw error.response?.data?.error || 'Error al procesar solicitud de recuperación';
  }
};

export const resetPassword = async (token, password) => {
  try {
    const res = await axios.post(buildApiUrl(`/auth/reset-password/${token}`), { password });
    return res.data;
  } catch (error) {
    throw error.response?.data?.error || 'Error al restablecer la contraseña';
  }
};

export const logout = () => {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
};
