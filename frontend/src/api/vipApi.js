import axios from 'axios';

const API_URL = process.env.REACT_APP_BACKEND_URL || 'http://localhost:3000';

/**
 * Registra o actualiza un prospecto en la lista VIP de NOIR FIRST ACCESS.
 * @param {Object} leadData
 * @returns {Promise<Object>}
 */
export const registerVipLead = async (leadData) => {
  try {
    const response = await axios.post(`${API_URL}/api/vip/register`, leadData);
    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'No se pudo conectar con el servidor. Por favor verifica tu conexión.';
    throw new Error(message);
  }
};

/**
 * Obtiene los prospectos VIP con filtros (requiere rol admin).
 * @param {string} token
 * @param {Object} filters
 * @returns {Promise<Object>}
 */
export const fetchVipLeads = async (token, filters = {}) => {
  try {
    const response = await axios.get(`${API_URL}/api/vip/leads`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      params: filters,
    });
    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'Error al cargar la lista de prospectos VIP.';
    throw new Error(message);
  }
};

/**
 * Actualiza el estado de un prospecto VIP.
 * @param {string} token
 * @param {string} id
 * @param {string} status
 * @param {string} note
 * @returns {Promise<Object>}
 */
export const updateVipLeadStatus = async (token, id, status, note = '') => {
  try {
    const response = await axios.patch(
      `${API_URL}/api/vip/leads/${id}/status`,
      { status, note },
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'Error al actualizar el estado del prospecto.';
    throw new Error(message);
  }
};

/**
 * Descarga el archivo CSV con la lista de prospectos VIP.
 * @param {string} token
 * @param {Object} filters
 */
export const exportVipLeadsCsv = async (token, filters = {}) => {
  try {
    const response = await axios.get(`${API_URL}/api/vip/leads/export/csv`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      params: filters,
      responseType: 'blob',
    });

    const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    link.href = url;
    link.setAttribute('download', `noir_vip_leads_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'Error al descargar el archivo CSV.';
    throw new Error(message);
  }
};

/**
 * Consulta la auditoría y evidencia legal completa de un prospecto VIP.
 * @param {string} token
 * @param {string} id
 * @returns {Promise<Object>}
 */
export const fetchVipLeadAuditTrail = async (token, id) => {
  try {
    const response = await axios.get(`${API_URL}/api/vip/leads/${id}/audit-trail`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'Error al obtener la evidencia legal del prospecto.';
    throw new Error(message);
  }
};

/**
 * Consulta el listado de versiones documentales publicadas.
 * @returns {Promise<Object>}
 */
export const fetchLegalVersions = async () => {
  try {
    const response = await axios.get(`${API_URL}/api/vip/legal-versions`);
    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'Error al obtener las versiones documentales.';
    throw new Error(message);
  }
};

/**
 * Revoca voluntariamente el consentimiento de marketing por parte del titular.
 * @param {string} phone
 * @returns {Promise<Object>}
 */
export const revokeMarketingConsent = async (phone) => {
  try {
    const response = await axios.post(`${API_URL}/api/vip/consent/revoke-marketing`, {
      phone,
    });
    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'Error al procesar la revocación.';
    throw new Error(message);
  }
};

/**
 * Radica una solicitud de supresión de datos Habeas Data desde el panel admin.
 * @param {string} token
 * @param {string} id
 * @param {string} reason
 * @returns {Promise<Object>}
 */
export const submitSuppressionRequest = async (token, id, reason = '') => {
  try {
    const response = await axios.post(
      `${API_URL}/api/vip/leads/${id}/suppression-request`,
      { reason },
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    return response.data;
  } catch (error) {
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      'Error al radicar la solicitud de supresión.';
    throw new Error(message);
  }
};
