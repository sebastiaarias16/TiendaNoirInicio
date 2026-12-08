import axios from 'axios';
import { buildApiUrl } from '../config/apiConfig';

// 📌 Obtener productos del catálogo desde la API (compatible con array directo o { value, Count })
export const fetchCartItems = async () => {
  try {
    const response = await axios.get(buildApiUrl('/products'));
    const products = Array.isArray(response.data)
      ? response.data
      : Array.isArray(response.data?.value)
        ? response.data.value
        : [];
    return products;
  } catch (error) {
    console.error('❌ Error al obtener productos:', error);
    return [];
  }
};

// Alias compatible para consumo de productos
export const getProducts = fetchCartItems;

// 📌 Obtener un producto por ID desde la API
export const fetchProductById = async (id) => {
  try {
    const response = await axios.get(buildApiUrl(`/products/${id}`));
    const product = (response.data && response.data.value !== undefined)
      ? response.data.value
      : response.data;
    return product;
  } catch (error) {
    if (error.response && error.response.status === 404) {
      return null;
    }
    console.error('❌ Error al obtener producto por ID:', error);
    throw error;
  }
};

// 🔐 Construye cabeceras de autorización (JWT de usuario registrado y/o X-Guest-Token)
const buildOrderAuthHeaders = (explicitGuestToken = '') => {
  const headers = {};
  try {
    const authToken = localStorage.getItem('token');
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
  } catch (_) {}
  try {
    const guestToken = explicitGuestToken || sessionStorage.getItem('noir_guest_token');
    if (guestToken) {
      headers['X-Guest-Token'] = guestToken;
    }
  } catch (_) {
    if (explicitGuestToken) {
      headers['X-Guest-Token'] = explicitGuestToken;
    }
  }
  return headers;
};

// 📌 Crear una orden de compra (autoritativa en servidor)
export const createOrder = async (orderData) => {
  try {
    const headers = {};
    try {
      const authToken = localStorage.getItem('token');
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
    } catch (_) {}

    const response = await axios.post(buildApiUrl('/orders'), orderData, { headers });
    return response.data;
  } catch (error) {
    console.error('❌ Error al crear orden:', error);
    throw error;
  }
};

// 💳 Preparar pago seguro Wompi (Card / Nequi)
export const createWompiPayment = async ({ orderId, guestToken = '' }) => {
  try {
    const response = await axios.post(
      buildApiUrl('/payments/wompi/create'),
      { orderId },
      { headers: buildOrderAuthHeaders(guestToken) }
    );
    return response.data;
  } catch (error) {
    console.error('❌ Error preparando pago Wompi:', error);
    throw error;
  }
};

// 🔍 Consultar estado autoritativo de pago por ID de orden
export const getPaymentStatus = async (orderId) => {
  try {
    const response = await axios.get(buildApiUrl(`/payments/${orderId}`), {
      headers: buildOrderAuthHeaders(),
    });
    return response.data;
  } catch (error) {
    console.error('❌ Error consultando estado de orden:', error);
    throw error;
  }
};

// 🔍 Consultar estado autoritativo de pago por referencia de Wompi
export const getPaymentStatusByReference = async (reference, transactionId = null) => {
  try {
    const endpoint = transactionId
      ? `/payments/status/by-reference/${encodeURIComponent(reference)}?id=${encodeURIComponent(transactionId)}`
      : `/payments/status/by-reference/${encodeURIComponent(reference)}`;
    const response = await axios.get(buildApiUrl(endpoint), {
      headers: buildOrderAuthHeaders(),
    });
    return response.data;
  } catch (error) {
    console.error('❌ Error consultando estado por referencia:', error);
    throw error;
  }
};

// 🔍 Consultar estado autoritativo de pago por ID de transacción Wompi
export const getPaymentStatusByTransactionId = async (transactionId) => {
  try {
    const response = await axios.get(
      buildApiUrl(`/payments/status/by-transaction/${encodeURIComponent(transactionId)}`),
      {
        headers: buildOrderAuthHeaders(),
      }
    );
    return response.data;
  } catch (error) {
    console.error('❌ Error consultando estado por ID de transacción:', error);
    throw error;
  }
};

// 📲 Registrar comprobante o referencia de pago asistido Bre-B / Llave
export const submitBrebProof = async ({ orderId, brebReference, brebProof, guestToken = '' }) => {
  try {
    const response = await axios.post(
      buildApiUrl('/payments/breb/submit-proof'),
      {
        orderId,
        brebReference,
        brebProof,
      },
      { headers: buildOrderAuthHeaders(guestToken) }
    );
    return response.data;
  } catch (error) {
    console.error('❌ Error enviando comprobante Bre-B:', error);
    throw error;
  }
};

// 📄 Generar y descargar factura PDF autenticada como Blob (sin abrir rutas estáticas públicas)
export const downloadInvoicePdf = async (orderId, { guestToken = '' } = {}) => {
  const headers = buildOrderAuthHeaders(guestToken);
  const encodedId = encodeURIComponent(orderId);

  // 1. Generar factura autorizada en servidor
  const genRes = await fetch(buildApiUrl(`/invoice/generate-invoice/${encodedId}`), {
    method: 'GET',
    headers,
  });

  if (!genRes.ok) {
    let errMsg = 'No fue posible generar la factura.';
    try {
      const errData = await genRes.json();
      if (errData && errData.error) errMsg = errData.error;
    } catch (_) {}
    throw new Error(errMsg);
  }

  // 2. Descargar PDF binario autenticado como Blob
  const dlRes = await fetch(buildApiUrl(`/invoice/download/${encodedId}`), {
    method: 'GET',
    headers,
  });

  if (!dlRes.ok) {
    let errMsg = 'No fue posible descargar el archivo PDF de la factura.';
    try {
      const errData = await dlRes.json();
      if (errData && errData.error) errMsg = errData.error;
    } catch (_) {}
    throw new Error(errMsg);
  }

  const blob = await dlRes.blob();
  const contentDisposition = dlRes.headers.get('Content-Disposition') || '';
  const match = contentDisposition.match(/filename="?([^";]+)"?/i);
  const filename = (match && match[1]) || `factura-${orderId}.pdf`;

  const blobUrl = window.URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    // Revocar URL temporal de Blob tras iniciar la descarga
    setTimeout(() => {
      try {
        window.URL.revokeObjectURL(blobUrl);
      } catch (_) {}
    }, 1000);
  }

  return { filename };
};
