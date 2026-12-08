// src/pages/Verify.js
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { buildApiUrl } from '../config/apiConfig';
import '../styles/verify.css';

const Verify = () => {
    const { token } = useParams();
    const [message, setMessage] = useState('Verificando...');
    const [success, setSuccess] = useState(false);

    useEffect(() => {
        if (!token || token === 'undefined') {
            setMessage('Token de verificación no proporcionado.');
            setSuccess(false);
            return;
        }

        const verifyAccount = async () => {
            try {
                const url = buildApiUrl(`/auth/verify/${encodeURIComponent(token)}`);
                const res = await axios.get(url);
                setMessage(res.data.message || 'Cuenta verificada exitosamente.');
                setSuccess(true);
            } catch (error) {
                const errMsg =
                    error.response?.data?.error ||
                    (error.message && error.message.includes('NOIR Config')
                        ? 'Error de configuración de conexión al servidor.'
                        : 'Error al verificar el correo.');
                setMessage(errMsg);
                setSuccess(false);
            }
        };

        verifyAccount();
    }, [token]);

    return (
        <div className={`verify-container ${success ? 'success' : 'error'}`}>
            <h2>{message}</h2>
            {success && <a href="/login">Inicia sesión</a>}
        </div>
    );
};

export default Verify;
