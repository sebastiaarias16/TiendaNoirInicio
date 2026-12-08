require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./db');
const path = require('path');

const invoiceRoutes = require('./routes/invoiceRoutes');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');
const authRoutes = require('./routes/authRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const vipRoutes = require('./routes/vipRoutes');

const app = express();
app.use(express.json());

// ==============================================================================
// CONFIGURACIÓN CORS RESTRINGIDA Y SEGURA
// ==============================================================================
const normalizeOrigin = (url) => (url ? url.trim().replace(/\/+$/, '') : '');

const getAllowedOrigins = () => {
  const origins = [];

  // 1. Dominio principal de frontend (Render env: FRONTEND_URL)
  if (process.env.FRONTEND_URL) {
    const primary = normalizeOrigin(process.env.FRONTEND_URL);
    if (primary) origins.push(primary);
  }

  // 2. Orígenes adicionales autorizados (Render env: CORS_ALLOWED_ORIGINS, separados por coma)
  if (process.env.CORS_ALLOWED_ORIGINS) {
    const extra = process.env.CORS_ALLOWED_ORIGINS.split(',')
      .map(normalizeOrigin)
      .filter(Boolean);
    origins.push(...extra);
  }

  // 3. Orígenes de desarrollo local (exclusivamente fuera de producción)
  if (process.env.NODE_ENV === 'development') {
    origins.push(
      'http://localhost:3000',
      'http://localhost:5173',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:5173'
    );
  }

  return Array.from(new Set(origins));
};

const corsOptions = {
  origin: (origin, callback) => {
    // Permitir peticiones sin cabecera Origin (ej. healthchecks internos, curl, server-to-server)
    if (!origin) {
      return callback(null, true);
    }

    const normalizedReqOrigin = normalizeOrigin(origin);
    const allowed = getAllowedOrigins();

    // Verificación estricta: NO se permiten comodines indiscriminados ni subdominios no registrados
    if (allowed.includes(normalizedReqOrigin)) {
      return callback(null, true);
    }

    const corsError = new Error(`CORS_BLOCKED: Origen '${origin}' no autorizado por la política de seguridad.`);
    corsError.status = 403;
    return callback(corsError);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Guest-Token'],
  exposedHeaders: ['Content-Disposition'],
  credentials: false, // NOIR utiliza exclusivamente Bearer JWT y X-Guest-Token en cabeceras; no requiere cookies cross-origin
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// ==============================================================================
// RUTAS API Y SERVICIO DE RECURSOS
// ==============================================================================
app.use('/api/auth', authRoutes);
app.use('/api/invoice', invoiceRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/vip', vipRoutes);

// Bloqueo explícito de acceso público directo al directorio de facturas PDF
// Las facturas se entregan exclusivamente mediante GET /api/invoice/download/:orderId autenticado
app.use('/invoices', (req, res) => {
  return res.status(404).json({
    error: 'Acceso directo a facturas deshabilitado. Utilice el endpoint autenticado de descarga.',
  });
});

// Servir imágenes u otros archivos subidos
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Mensaje raíz para saber que el backend está vivo
app.get('/', (req, res) => {
  res.send('🖤 Tienda Noir API funcionando...');
});

// Servir frontend en producción (si se aloja de forma híbrida en Express)
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, 'build')));

  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'build', 'index.html'));
  });
}

// Middleware de captura de errores CORS
app.use((err, req, res, next) => {
  if (err.message && err.message.startsWith('CORS_BLOCKED')) {
    return res.status(403).json({ error: err.message });
  }
  next(err);
});

// Inicialización de servidor
if (require.main === module) {
  connectDB();
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`🚀 Servidor corriendo en el puerto ${PORT}`));
}

module.exports = { app, corsOptions, getAllowedOrigins };
