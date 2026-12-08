const nodemailer = require('nodemailer');

/**
 * Sends a password reset email if SMTP is configured.
 * Does not throw or crash if SMTP is not configured or in sandbox/development mode.
 */
const sendResetPasswordEmail = async (to, token) => {
  const emailUser = process.env.EMAIL_USER;
  const emailPass = process.env.EMAIL_PASS;

  if (!emailUser || !emailPass || emailPass === 'placeholder_app_password' || emailPass === 'your_smtp_app_password') {
    console.info('[Auth] Solicitud de restablecimiento procesada sin SMTP activo.');
    return {
      sent: false,
      reason: 'SMTP_NOT_CONFIGURED',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: emailUser,
        pass: emailPass,
      },
    });

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const resetUrl = `${frontendUrl}/reset-password/${token}`;

    await transporter.sendMail({
      from: `"NOIR APPAREL" <${emailUser}>`,
      to,
      subject: 'Recuperación de contraseña — NOIR 🖤',
      html: `
        <div style="background-color: #080808; color: #f5f5f7; padding: 32px; font-family: sans-serif; max-width: 500px; margin: 0 auto; border: 1px solid #222;">
          <h2 style="color: #c5a059; text-transform: uppercase; letter-spacing: 2px; margin-top: 0;">NOIR APPAREL</h2>
          <p>Has solicitado restablecer la contraseña de tu cuenta NOIR.</p>
          <p>Haz clic en el siguiente botón para ingresar tu nueva clave. Este enlace expira en 1 hora y es de un solo uso:</p>
          <p style="margin: 28px 0;">
            <a href="${resetUrl}" style="background-color: #f5f5f7; color: #080808; padding: 12px 24px; text-decoration: none; font-weight: bold; text-transform: uppercase; display: inline-block;">
              Restablecer Contraseña
            </a>
          </p>
          <p style="color: #737373; font-size: 12px; line-height: 1.5; border-top: 1px solid #1a1a1a; padding-top: 16px;">
            Si no solicitaste este cambio, desestima este mensaje. Tu cuenta permanece protegida.
          </p>
        </div>
      `,
    });

    return { sent: true };
  } catch (error) {
    console.warn('[SMTP Warning] Error al despachar correo de recuperación.');
    return {
      sent: false,
      reason: 'SMTP_TRANSMISSION_ERROR',
    };
  }
};

module.exports = sendResetPasswordEmail;
