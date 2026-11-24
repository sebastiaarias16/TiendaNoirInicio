const User = require('../models/User');

module.exports = async function (req, res, next) {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Acceso no autenticado.' });
    }

    const adminUser = await User.findById(req.user);
    if (!adminUser || adminUser.role !== 'admin') {
      return res.status(403).json({
        error: 'Acceso denegado: Se requieren privilegios explícitos de administrador en base de datos para gestionar prospectos VIP.',
      });
    }

    req.adminUser = adminUser;
    next();
  } catch (error) {
    console.error('Error en adminMiddleware:', error);
    res.status(500).json({ error: 'Error interno al validar permisos de administrador.' });
  }
};
