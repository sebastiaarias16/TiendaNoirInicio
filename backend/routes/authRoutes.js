const express = require('express');
const router = express.Router();
const User = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const sendVerificationEmail = require('../utils/sendEmail');
const sendResetPasswordEmail = require('../utils/sendResetPasswordEmail');
const crypto = require('crypto');
const authMiddleware = require('../middleware/authMiddleware');

// 🟢 REGISTRO con confirmación
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body;

  try {
    // Validar datos mínimos
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Todos los campos son obligatorios.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
    }

    // Verificar si ya existe un usuario
    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ error: 'Ya existe una cuenta con ese correo.' });
    }

    // Encriptar contraseña
    const hashedPassword = await bcrypt.hash(password, 10);

    // Generar token único de verificación
    const verificationToken = crypto.randomBytes(32).toString('hex');

    // Crear usuario
    const newUser = new User({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      verificationToken,
    });

    await newUser.save();

    // Enviar email de verificación
    await sendVerificationEmail(normalizedEmail, verificationToken);

    res.status(201).json({ message: 'Usuario registrado. Revisa tu correo para verificar tu cuenta.' });
  } catch (error) {
    console.error('Error al registrar usuario:', error);
    res.status(500).json({ error: 'Error al registrar usuario.' });
  }
});

// 🟢 Confirmación de cuenta
router.get('/verify/:token', async (req, res) => {
  const { token } = req.params;

  try {
    const user = await User.findOne({ verificationToken: token });

    if (!user) {
      return res.status(400).json({ error: 'Token inválido o ya verificado' });
    }

    user.verified = true;
    user.verificationToken = undefined;
    await user.save();

    res.json({ message: '✅ Tu cuenta ha sido verificada exitosamente.' });
  } catch (error) {
    console.error('Error al verificar cuenta:', error);
    res.status(500).json({ error: '❌ Error al verificar cuenta.' });
  }
});

// 🟢 Inicio de sesión
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  try {
    if (!email || !password) {
      return res.status(400).json({ error: 'Correo y contraseña requeridos.' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Contraseña incorrecta' });
    }

    if (!user.verified) {
      return res.status(403).json({ error: 'Debes verificar tu cuenta primero' });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        error: 'Configuración de autenticación no disponible en servidor.',
      });
    }

    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });

    res.status(200).json({
      message: 'Inicio de sesión exitoso',
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        address: user.address,
        phone: user.phone,
      },
    });
  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
});

// 🔐 Solicitar recuperación de contraseña (Forgot Password)
router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email || !/\S+@\S+\.\S+/.test(email)) {
      return res.status(400).json({ error: 'Por favor ingresa un correo electrónico válido.' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Respuesta genérica de seguridad ante correos inexistentes para prevenir enumeración
    const genericResponse = {
      message: 'Si el correo electrónico está registrado, recibirás un enlace para restablecer tu contraseña.',
    };

    if (!user) {
      return res.status(200).json(genericResponse);
    }

    // Generar token criptográfico aleatorio
    const rawResetToken = crypto.randomBytes(32).toString('hex');

    // Almacenar el HASH SHA-256 en base de datos, NUNCA el token en texto plano
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');

    // Expiración máxima de 1 hora
    user.resetPasswordToken = tokenHash;
    user.resetPasswordExpires = new Date(Date.now() + 3600000); // 1 hora
    await user.save();

    // Intentar despacho de correo transaccional
    const dispatchResult = await sendResetPasswordEmail(normalizedEmail, rawResetToken);
    if (!dispatchResult || !dispatchResult.sent) {
      console.warn(
        '[Auth] Despacho de correo de recuperación no completado:',
        (dispatchResult && dispatchResult.reason) || 'UNKNOWN'
      );
    }

    // Respuesta estrictamente idéntica a correos inexistentes para impedir enumeración
    return res.status(200).json(genericResponse);
  } catch (error) {
    console.error('Error en forgot-password:', error);
    res.status(500).json({ error: 'Error al procesar la solicitud de recuperación.' });
  }
});

// 🔐 Restablecer contraseña con token (Reset Password)
router.post('/reset-password/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const { password } = req.body;

    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'Token de recuperación inválido o ausente.' });
    }

    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    }

    // Calcular el hash del token recibido para comparar con el hash almacenado
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    // Buscar usuario donde el hash coincida y el token no haya expirado
    const user = await User.findOne({
      resetPasswordToken: tokenHash,
      resetPasswordExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({
        error: 'El enlace de recuperación es inválido, ha expirado o ya ha sido utilizado.',
      });
    }

    // Encriptar nueva contraseña con bcrypt
    user.password = await bcrypt.hash(password, 10);

    // Invalidar inmediatamente el token para garantizar uso único
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;

    // Si la cuenta no estaba verificada, verificarla tras recuperación exitosa
    user.verified = true;
    user.verificationToken = undefined;

    await user.save();

    res.status(200).json({
      message: '✅ Tu contraseña ha sido actualizada exitosamente. Ya puedes iniciar sesión.',
    });
  } catch (error) {
    console.error('Error en reset-password:', error);
    res.status(500).json({ error: 'Error al restablecer la contraseña.' });
  }
});

// 👤 Obtener usuario autenticado
router.get('/user', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user).select(
      '-password -verificationToken -resetPasswordToken -resetPasswordExpires -__v'
    );
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    const safeUser = user.toObject ? user.toObject() : { ...user };
    delete safeUser.password;
    delete safeUser.verificationToken;
    delete safeUser.resetPasswordToken;
    delete safeUser.resetPasswordExpires;
    delete safeUser.__v;

    res.json(safeUser);
  } catch (err) {
    console.error('Error al obtener el usuario:', err);
    res.status(500).json({ error: 'Error al obtener el usuario' });
  }
});

module.exports = router;
