const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const VipLead = require('../models/VipLead');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');
const {
  getLegalVersion,
  getActiveLegalVersion,
  getActiveLegalDocument,
  listLegalVersions,
  verifyTextIntegrity,
  computeSha256,
  computeIpHmac,
} = require('../utils/legalDocumentRegistry');

// Función auxiliar para normalizar teléfono colombiano a formato canónico +573XXXXXXXXX
const normalizeColombianPhone = (rawPhone) => {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('3')) {
    return `+57${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('573')) {
    return `+${digits}`;
  }
  return null;
};

// Función auxiliar para anonimizar IP mediante HMAC-SHA-256 (64 hex caracteres, secreto de servidor y versionamiento)
const hashClientIp = (req) => {
  const rawIp =
    req.headers['x-forwarded-for'] ||
    req.socket?.remoteAddress ||
    req.ip ||
    '127.0.0.1';
  return computeIpHmac(rawIp);
};

// 📌 1. REGISTRO PÚBLICO DE PROSPECTOS VIP
router.post('/register', async (req, res) => {
  try {
    // 0. Comprobación de Fallo Seguro: Disponibilidad de Base de Datos
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        error:
          'SERVICIO_NO_DISPONIBLE: La base de datos no se encuentra disponible. No se pueden registrar consentimientos de forma segura.',
      });
    }

    // 0.1 Comprobación de Fallo Seguro: Validación de Versión Legal Activa en MongoDB
    let activeLegal;
    try {
      activeLegal = await getActiveLegalDocument(true);
    } catch (legalErr) {
      console.error('Error al validar versión legal activa:', legalErr.message);
      return res.status(503).json({
        error:
          'FALLO_SEGURO: No fue posible validar la versión documental vigente de la política de datos. Solicitud rechazada por seguridad.',
      });
    }

    // 0.2 Validación Criptográfica del Secreto HMAC (falla en producción si falta la clave)
    let ipHmacResult;
    try {
      ipHmacResult = hashClientIp(req);
    } catch (hmacErr) {
      console.error('Error crítico de HMAC de IP:', hmacErr.message);
      return res.status(500).json({
        error:
          'ERROR_CONFIGURACION_SEGURIDAD: Falla en la configuración criptográfica del servidor.',
      });
    }

    const {
      fullName,
      phone,
      email,
      city,
      interestedProducts,
      sizes,
      purchaseIntent,
      dataProcessingConsent,
      marketingConsent,
    } = req.body;

    // 1. Validaciones obligatorias
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 3) {
      return res.status(400).json({
        error: 'El nombre completo es obligatorio y debe tener al menos 3 caracteres.',
      });
    }

    const normalizedPhone = normalizeColombianPhone(phone);
    if (!normalizedPhone) {
      return res.status(400).json({
        error:
          'Por favor ingresa un número de teléfono celular colombiano válido (ejemplo: 300 123 4567 o +57 300 123 4567).',
      });
    }

    if (!city || typeof city !== 'string' || city.trim().length < 2) {
      return res.status(400).json({
        error: 'La ciudad de residencia es obligatoria.',
      });
    }

    if (!Array.isArray(interestedProducts) || interestedProducts.length === 0) {
      return res.status(400).json({
        error: 'Debes seleccionar al menos una prenda de la cápsula NOIR ORIGEN.',
      });
    }

    if (dataProcessingConsent !== true) {
      return res.status(400).json({
        error:
          'Para registrarte en la lista VIP es obligatorio autorizar el tratamiento de datos personales conforme a la Ley 1581 de 2012.',
      });
    }

    const cleanEmail =
      email && typeof email === 'string' && email.trim().length > 0
        ? email.trim().toLowerCase()
        : '';
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        error: 'El correo electrónico ingresado no tiene un formato válido.',
      });
    }

    const cleanSizes = Array.isArray(sizes)
      ? sizes.map((s) => String(s).trim()).filter(Boolean)
      : [];
    const validIntents = ['conocer', 'preventa', 'acceso_anticipado'];
    const cleanIntent = validIntents.includes(purchaseIntent)
      ? purchaseIntent
      : 'acceso_anticipado';

    const incomingMktConsent = marketingConsent === true;
    const clientIpHash = ipHmacResult.hmac;
    const ipHmacKeyVersion = ipHmacResult.keyVersion;
    const userAgentSnippet = (req.headers['user-agent'] || '').slice(0, 150);

    // 2. Comprobar si ya existe un prospecto con el mismo número de teléfono
    const existingLead = await VipLead.findOne({ phone: normalizedPhone });

    if (existingLead) {
      if (!Array.isArray(existingLead.updateHistory)) {
        existingLead.updateHistory = [];
      }
      if (!Array.isArray(existingLead.consentEvents)) {
        existingLead.consentEvents = [];
      }

      // Guardar snapshot en historial de cambios
      existingLead.updateHistory.push({
        updatedAt: new Date(),
        previousInterestedProducts: [...(existingLead.interestedProducts || [])],
        previousSizes: [...(existingLead.sizes || [])],
        previousPurchaseIntent: existingLead.purchaseIntent,
        previousMarketingConsent: existingLead.marketingConsent,
        notes: 'Registro recurrente / actualización de preferencias desde /first-access',
      });

      // Determinar tipo de evento para trazabilidad de consentimiento
      let eventType = 'PREFERENCES_UPDATED';
      let eventNotes = 'Actualización voluntaria de preferencias de prendas y tallas';

      if (existingLead.consentVersion !== activeLegal.version) {
        eventType = 'CONSENT_RENEWED';
        eventNotes = `Consentimiento renovado bajo versión documental vigente ${activeLegal.version}`;
      } else if (existingLead.marketingConsent !== incomingMktConsent) {
        if (incomingMktConsent) {
          eventType = 'MARKETING_GRANTED';
          eventNotes = 'Autorización para comunicaciones comerciales por WhatsApp concedida por el titular';
        } else {
          eventType = 'MARKETING_REVOKED';
          eventNotes = 'Autorización comercial revocada voluntariamente por el titular al actualizar preferencias';
        }
      }

      // Registrar nuevo evento inmutable en consentEvents
      existingLead.consentEvents.push({
        eventType,
        timestamp: new Date(),
        version: activeLegal.version,
        dataProcessingConsent: true,
        marketingConsent: incomingMktConsent,
        mandatoryTextHash: activeLegal.mandatoryConsentSha256,
        marketingTextHash: activeLegal.marketingConsentSha256,
        changedBy: 'user',
        notes: eventNotes,
      });

      // Actualizar datos de contacto y preferencias
      existingLead.fullName = fullName.trim();
      existingLead.city = city.trim();
      if (cleanEmail) existingLead.email = cleanEmail;

      // Unificar prendas de interés (sin duplicados)
      const mergedProducts = Array.from(
        new Set([...(existingLead.interestedProducts || []), ...interestedProducts])
      );
      existingLead.interestedProducts = mergedProducts;

      // Actualizar tallas
      if (cleanSizes.length > 0) {
        existingLead.sizes = Array.from(new Set([...(existingLead.sizes || []), ...cleanSizes]));
      }

      existingLead.purchaseIntent = cleanIntent;
      existingLead.marketingConsent = incomingMktConsent;
      existingLead.consentVersion = activeLegal.version;
      existingLead.consentTimestamp = new Date();

      // Evidencia inmutable del contenido normativo aceptado
      existingLead.legalConsentEvidence = {
        version: activeLegal.version,
        policySha256: activeLegal.policySha256,
        privacyNoticeSha256: activeLegal.privacyNoticeSha256,
        mandatoryConsentText: activeLegal.mandatoryConsentText,
        mandatoryConsentSha256: activeLegal.mandatoryConsentSha256,
        marketingConsentText: activeLegal.marketingConsentText,
        marketingConsentSha256: activeLegal.marketingConsentSha256,
        clientIpHash,
        ipHmacKeyVersion,
        userAgentSnippet,
        recordedAt: new Date(),
      };

      await existingLead.save();

      return res.status(200).json({
        success: true,
        updated: true,
        message: '¡Tus preferencias han sido actualizadas! Ya eres parte de NOIR FIRST ACCESS.',
        lead: {
          id: existingLead._id,
          fullName: existingLead.fullName,
          phone: existingLead.phone,
          interestedProducts: existingLead.interestedProducts,
          marketingConsent: existingLead.marketingConsent,
          consentVersion: existingLead.consentVersion,
        },
      });
    }

    // 3. Crear nuevo registro
    const newLead = new VipLead({
      fullName: fullName.trim(),
      phone: normalizedPhone,
      email: cleanEmail,
      city: city.trim(),
      interestedProducts,
      sizes: cleanSizes,
      purchaseIntent: cleanIntent,
      dataProcessingConsent: true,
      marketingConsent: incomingMktConsent,
      consentVersion: activeLegal.version,
      consentTimestamp: new Date(),
      source: 'web_first_access',
      status: 'new',
      legalConsentEvidence: {
        version: activeLegal.version,
        policySha256: activeLegal.policySha256,
        privacyNoticeSha256: activeLegal.privacyNoticeSha256,
        mandatoryConsentText: activeLegal.mandatoryConsentText,
        mandatoryConsentSha256: activeLegal.mandatoryConsentSha256,
        marketingConsentText: activeLegal.marketingConsentText,
        marketingConsentSha256: activeLegal.marketingConsentSha256,
        clientIpHash,
        ipHmacKeyVersion,
        userAgentSnippet,
        recordedAt: new Date(),
      },
      consentEvents: [
        {
          eventType: 'REGISTRATION_CONSENT',
          timestamp: new Date(),
          version: activeLegal.version,
          dataProcessingConsent: true,
          marketingConsent: incomingMktConsent,
          mandatoryTextHash: activeLegal.mandatoryConsentSha256,
          marketingTextHash: activeLegal.marketingConsentSha256,
          changedBy: 'user',
          notes: 'Registro inicial voluntario en lista VIP de NOIR FIRST ACCESS',
        },
      ],
    });

    await newLead.save();

    return res.status(201).json({
      success: true,
      updated: false,
      message: '¡Bienvenido a NOIR FIRST ACCESS! Tu acceso anticipado ha sido reservado.',
      lead: {
        id: newLead._id,
        fullName: newLead.fullName,
        phone: newLead.phone,
        interestedProducts: newLead.interestedProducts,
        marketingConsent: newLead.marketingConsent,
        consentVersion: newLead.consentVersion,
      },
    });
  } catch (error) {
    // Manejo de condición de carrera por duplicados concurrentes en el índice único de teléfono
    if (error.code === 11000) {
      try {
        const normalizedPhone = normalizeColombianPhone(req.body.phone);
        const existingLead = await VipLead.findOne({ phone: normalizedPhone });
        if (existingLead) {
          return res.status(200).json({
            success: true,
            updated: true,
            message: '¡Tus preferencias han sido actualizadas! Ya eres parte de NOIR FIRST ACCESS.',
            lead: {
              id: existingLead._id,
              fullName: existingLead.fullName,
              phone: existingLead.phone,
              interestedProducts: existingLead.interestedProducts,
              marketingConsent: existingLead.marketingConsent,
            },
          });
        }
      } catch (retryErr) {
        console.error('Error al resolver duplicado concurrente:', retryErr);
      }
    }
    console.error('Error al registrar prospecto VIP:', error);
    res.status(500).json({
      error: 'Ocurrió un error inesperado al procesar tu solicitud. Por favor intenta nuevamente.',
    });
  }
});

// 📌 2. REVOCACIÓN VOLUNTARIA DE CONSENTIMIENTO DE MARKETING
router.post('/consent/revoke-marketing', async (req, res) => {
  try {
    const { phone } = req.body;
    const normalizedPhone = normalizeColombianPhone(phone);
    if (!normalizedPhone) {
      return res.status(400).json({
        error: 'Por favor ingresa un número de teléfono celular colombiano válido.',
      });
    }

    const lead = await VipLead.findOne({ phone: normalizedPhone });
    if (!lead) {
      return res.status(404).json({
        error: 'No se encontró ningún registro asociado a este número de teléfono.',
      });
    }

    if (!lead.marketingConsent) {
      return res.status(200).json({
        success: true,
        message: 'Tu autorización comercial ya se encuentra inactiva. No recibirás mensajes de mercadeo.',
        alreadyRevoked: true,
      });
    }

    lead.marketingConsent = false;
    if (!Array.isArray(lead.consentEvents)) lead.consentEvents = [];
    lead.consentEvents.push({
      eventType: 'MARKETING_REVOKED',
      timestamp: new Date(),
      version: lead.consentVersion || '1.1',
      dataProcessingConsent: true,
      marketingConsent: false,
      changedBy: 'user',
      notes: 'Revocación voluntaria de comunicaciones comerciales vía WhatsApp/correo por parte del titular.',
    });

    await lead.save();

    return res.status(200).json({
      success: true,
      message:
        'Tu autorización para comunicaciones comerciales ha sido revocada exitosamente. Tus datos de reserva VIP continúan protegidos conforme a la ley.',
      marketingConsent: false,
    });
  } catch (error) {
    console.error('Error al revocar consentimiento de marketing:', error);
    res.status(500).json({ error: 'Error al procesar la revocación de consentimiento.' });
  }
});

// 📌 3. CONSULTAR VERSIONES DOCUMENTALES PUBLICADAS (Público / Administrativo)
router.get('/legal-versions', async (req, res) => {
  try {
    const versions = listLegalVersions();
    res.json({ success: true, versions });
  } catch (error) {
    console.error('Error al listar versiones legales:', error);
    res.status(500).json({ error: 'Error al obtener las versiones legales.' });
  }
});

router.get('/legal-versions/:version', async (req, res) => {
  try {
    const { version } = req.params;
    const document = getLegalVersion(version);
    res.json({ success: true, document });
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

// 📌 4. LISTAR PROSPECTOS VIP (Panel Administrativo)
router.get('/leads', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status, product, city, search, page = 1, limit = 50 } = req.query;

    const query = {};

    if (status && status !== 'all') {
      query.status = status;
    }

    if (product && product !== 'all') {
      query.interestedProducts = product;
    }

    if (city && city.trim()) {
      query.city = { $regex: new RegExp(city.trim(), 'i') };
    }

    if (search && search.trim()) {
      const searchRegex = { $regex: new RegExp(search.trim(), 'i') };
      query.$or = [
        { fullName: searchRegex },
        { phone: searchRegex },
        { email: searchRegex },
        { city: searchRegex },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const [total, leads, stats] = await Promise.all([
      VipLead.countDocuments(query),
      VipLead.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
      VipLead.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const statusCounts = {
      all: total,
      new: 0,
      contacted: 0,
      interested: 0,
      converted: 0,
      inactive: 0,
      suppression_pending: 0,
    };
    stats.forEach((s) => {
      if (statusCounts[s._id] !== undefined) {
        statusCounts[s._id] = s.count;
      }
    });

    res.json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum) || 1,
      statusCounts,
      leads,
    });
  } catch (error) {
    console.error('Error al listar prospectos VIP:', error);
    res.status(500).json({ error: 'Error al obtener los prospectos VIP.' });
  }
});

// 📌 5. AUDITORÍA DETALLADA Y TRAZABILIDAD HABEAS DATA (Panel Administrativo)
router.get('/leads/:id/audit-trail', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const lead = await VipLead.findById(id).lean();
    if (!lead) {
      return res.status(404).json({ error: 'Prospecto VIP no encontrado.' });
    }

    const versionAccepted = lead.consentVersion || '1.1';
    let canonicalDoc = null;
    try {
      canonicalDoc = getLegalVersion(versionAccepted);
    } catch {
      canonicalDoc = getActiveLegalVersion();
    }

    // Comprobación matemática de integridad de huellas criptográficas
    const policyHashValid = verifyTextIntegrity(
      canonicalDoc.policyText,
      canonicalDoc.policySha256
    );
    const noticeHashValid = verifyTextIntegrity(
      canonicalDoc.privacyNoticeText,
      canonicalDoc.privacyNoticeSha256
    );
    const mandatoryHashValid = verifyTextIntegrity(
      canonicalDoc.mandatoryConsentText,
      canonicalDoc.mandatoryConsentSha256
    );

    res.json({
      success: true,
      auditTrail: {
        leadId: lead._id,
        fullName: lead.fullName,
        phone: lead.phone,
        email: lead.email,
        city: lead.city,
        status: lead.status,
        currentConsents: {
          dataProcessingConsent: lead.dataProcessingConsent,
          marketingConsent: lead.marketingConsent,
          version: versionAccepted,
          consentTimestamp: lead.consentTimestamp,
        },
        legalConsentEvidence: lead.legalConsentEvidence || null,
        consentEvents: lead.consentEvents || [],
        updateHistory: lead.updateHistory || [],
        canonicalDocument: {
          version: canonicalDoc.version,
          status: canonicalDoc.status,
          publishedAt: canonicalDoc.publishedAt,
          effectiveDate: canonicalDoc.effectiveDate,
          controllerName: canonicalDoc.controllerName,
          tradeName: canonicalDoc.tradeName,
          notificationAddress: canonicalDoc.notificationAddress,
          habeasDataEmail: canonicalDoc.habeasDataEmail,
          contactPhone: canonicalDoc.contactPhone,
          policyTitle: canonicalDoc.policyTitle,
          policySha256: canonicalDoc.policySha256,
          privacyNoticeSha256: canonicalDoc.privacyNoticeSha256,
          mandatoryConsentText: canonicalDoc.mandatoryConsentText,
          mandatoryConsentSha256: canonicalDoc.mandatoryConsentSha256,
          marketingConsentText: canonicalDoc.marketingConsentText,
          marketingConsentSha256: canonicalDoc.marketingConsentSha256,
        },
        cryptographicIntegrity: {
          policyHashValid,
          noticeHashValid,
          mandatoryHashValid,
          allValid: policyHashValid && noticeHashValid && mandatoryHashValid,
        },
      },
    });
  } catch (error) {
    console.error('Error al obtener auditoría de consentimiento:', error);
    res.status(500).json({ error: 'Error al consultar la evidencia de auditoría.' });
  }
});

// 📌 6. RADICAR SOLICITUD DE SUPRESIÓN HABEAS DATA (Panel Administrativo)
router.post('/leads/:id/suppression-request', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const lead = await VipLead.findById(id);
    if (!lead) {
      return res.status(404).json({ error: 'Prospecto VIP no encontrado.' });
    }

    lead.status = 'suppression_pending';
    lead.marketingConsent = false;
    if (!Array.isArray(lead.consentEvents)) lead.consentEvents = [];
    lead.consentEvents.push({
      eventType: 'SUPPRESSION_REQUESTED',
      timestamp: new Date(),
      version: lead.consentVersion || '1.1',
      dataProcessingConsent: lead.dataProcessingConsent,
      marketingConsent: false,
      changedBy: 'admin',
      notes: `Solicitud de supresión Habeas Data radicada. Motivo: ${reason || 'A petición del titular'}. Comunicaciones comerciales detenidas inmediatamente.`,
    });

    await lead.save();

    res.json({
      success: true,
      message:
        'Solicitud de supresión radicada. Comunicaciones comerciales suspendidas de forma inmediata.',
      lead,
    });
  } catch (error) {
    console.error('Error al radicar solicitud de supresión:', error);
    res.status(500).json({ error: 'Error al procesar la solicitud de supresión.' });
  }
});

// 📌 7. ACTUALIZAR ESTADO DE PROSPECTO (Panel Administrativo)
router.patch('/leads/:id/status', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, note } = req.body;

    const validStatuses = ['new', 'contacted', 'interested', 'converted', 'inactive', 'suppression_pending'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        error: `Estado inválido. Opciones permitidas: ${validStatuses.join(', ')}`,
      });
    }

    const lead = await VipLead.findById(id);
    if (!lead) {
      return res.status(404).json({ error: 'Prospecto VIP no encontrado.' });
    }

    lead.status = status;
    if (note && typeof note === 'string' && note.trim()) {
      lead.updateHistory.push({
        updatedAt: new Date(),
        notes: `Estado cambiado a ${status} por administrador. Nota: ${note.trim()}`,
      });
    }
    await lead.save();

    res.json({
      success: true,
      message: 'Estado del prospecto actualizado correctamente.',
      lead,
    });
  } catch (error) {
    console.error('Error al actualizar estado del prospecto:', error);
    res.status(500).json({ error: 'Error al actualizar el estado del prospecto.' });
  }
});

// 📌 8. EXPORTAR A CSV CON HUELLAS Y TRAZABILIDAD (Panel Administrativo)
router.get('/leads/export/csv', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { status, product } = req.query;
    const query = {};
    if (status && status !== 'all') query.status = status;
    if (product && product !== 'all') query.interestedProducts = product;

    const leads = await VipLead.find(query).sort({ createdAt: -1 }).lean();

    const escapeCsvField = (field) => {
      if (field === null || field === undefined) return '""';
      const stringValue = String(field);
      return `"${stringValue.replace(/"/g, '""')}"`;
    };

    const headers = [
      'ID',
      'Nombre Completo',
      'Teléfono',
      'Email',
      'Ciudad',
      'Prendas de Interés',
      'Tallas',
      'Intención de Compra',
      'Autorización Habeas Data',
      'Consentimiento WhatsApp/Mkt',
      'Versión Consentimiento',
      'Hash Política (SHA-256)',
      'Hash Autorización Obligatoria (SHA-256)',
      'Estado',
      'Fecha Registro',
      'Fecha Consentimiento',
      'Eventos Registrados',
    ];

    const rows = leads.map((lead) => {
      const evidence = lead.legalConsentEvidence || {};
      const eventsCount = Array.isArray(lead.consentEvents) ? lead.consentEvents.length : 0;
      return [
        escapeCsvField(lead._id),
        escapeCsvField(lead.fullName),
        escapeCsvField(lead.phone),
        escapeCsvField(lead.email || 'N/A'),
        escapeCsvField(lead.city),
        escapeCsvField(Array.isArray(lead.interestedProducts) ? lead.interestedProducts.join('; ') : ''),
        escapeCsvField(Array.isArray(lead.sizes) ? lead.sizes.join(', ') : ''),
        escapeCsvField(lead.purchaseIntent || 'acceso_anticipado'),
        escapeCsvField(lead.dataProcessingConsent ? 'SÍ (Ley 1581)' : 'NO'),
        escapeCsvField(lead.marketingConsent ? 'SÍ' : 'NO'),
        escapeCsvField(lead.consentVersion || evidence.version || '1.1'),
        escapeCsvField(evidence.policySha256 || 'N/A (Legacy)'),
        escapeCsvField(evidence.mandatoryConsentSha256 || 'N/A (Legacy)'),
        escapeCsvField(lead.status),
        escapeCsvField(lead.createdAt ? new Date(lead.createdAt).toISOString() : ''),
        escapeCsvField(lead.consentTimestamp ? new Date(lead.consentTimestamp).toISOString() : ''),
        escapeCsvField(eventsCount),
      ];
    });

    const csvContent =
      '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');

    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="noir_vip_leads_evidence_${dateStr}.csv"`
    );
    res.status(200).send(csvContent);
  } catch (error) {
    console.error('Error al exportar CSV de prospectos VIP:', error);
    res.status(500).json({ error: 'Error al exportar los prospectos a CSV.' });
  }
});

module.exports = router;
