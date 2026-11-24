const mongoose = require('mongoose');

const VipLeadSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'El nombre completo es obligatorio'],
      trim: true,
      minlength: [3, 'El nombre debe tener al menos 3 caracteres'],
    },
    phone: {
      type: String,
      required: [true, 'El número de teléfono WhatsApp es obligatorio'],
      trim: true,
      unique: true,
      index: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    city: {
      type: String,
      required: [true, 'La ciudad es obligatoria'],
      trim: true,
    },
    interestedProducts: {
      type: [String],
      default: [],
      validate: {
        validator: function (v) {
          return Array.isArray(v) && v.length > 0;
        },
        message: 'Debes seleccionar al menos una prenda de interés',
      },
    },
    sizes: {
      type: [String],
      default: [],
    },
    purchaseIntent: {
      type: String,
      enum: ['conocer', 'preventa', 'acceso_anticipado'],
      default: 'acceso_anticipado',
    },
    dataProcessingConsent: {
      type: Boolean,
      required: [true, 'La autorización de tratamiento de datos es obligatoria'],
      validate: {
        validator: function (v) {
          return v === true;
        },
        message: 'Debes aceptar la autorización de tratamiento de datos personales',
      },
    },
    marketingConsent: {
      type: Boolean,
      default: false,
    },
    consentVersion: {
      type: String,
      default: '1.1',
    },
    consentTimestamp: {
      type: Date,
      default: Date.now,
    },
    source: {
      type: String,
      default: 'web_first_access',
    },
    status: {
      type: String,
      enum: ['new', 'contacted', 'interested', 'converted', 'inactive', 'suppression_pending'],
      default: 'new',
    },
    // Evidencia inmutable del contenido normativo aceptado en la versión correspondiente
    legalConsentEvidence: {
      version: { type: String, default: '1.1' },
      policySha256: { type: String, default: '' },
      privacyNoticeSha256: { type: String, default: '' },
      mandatoryConsentText: { type: String, default: '' },
      mandatoryConsentSha256: { type: String, default: '' },
      marketingConsentText: { type: String, default: '' },
      marketingConsentSha256: { type: String, default: '' },
      clientIpHash: { type: String, default: '' },
      ipHmacKeyVersion: { type: String, default: 'v1' },
      userAgentSnippet: { type: String, default: '' },
      recordedAt: { type: Date, default: Date.now },
    },
    // Línea de tiempo inmutable de eventos de consentimiento, renovaciones y revocaciones
    consentEvents: [
      {
        eventId: {
          type: String,
          default: () => new mongoose.Types.ObjectId().toString(),
        },
        eventType: {
          type: String,
          enum: [
            'REGISTRATION_CONSENT',
            'MARKETING_GRANTED',
            'MARKETING_REVOKED',
            'PREFERENCES_UPDATED',
            'CONSENT_RENEWED',
            'SUPPRESSION_REQUESTED',
            'SUPPRESSION_PROCESSED',
          ],
          required: true,
        },
        timestamp: { type: Date, default: Date.now },
        version: { type: String, required: true },
        dataProcessingConsent: { type: Boolean, required: true },
        marketingConsent: { type: Boolean, required: true },
        mandatoryTextHash: { type: String, default: '' },
        marketingTextHash: { type: String, default: '' },
        changedBy: { type: String, enum: ['user', 'admin'], default: 'user' },
        notes: { type: String, default: '' },
      },
    ],
    updateHistory: [
      {
        updatedAt: { type: Date, default: Date.now },
        previousInterestedProducts: [String],
        previousSizes: [String],
        previousPurchaseIntent: String,
        previousMarketingConsent: Boolean,
        notes: String,
      },
    ],
  },
  {
    timestamps: true,
    collection: 'noir_vip_leads',
  }
);

// Protección de Inmutabilidad de Auditoría: consentEvents es estrictamente append-only
VipLeadSchema.pre('save', async function (next) {
  try {
    if (!this.isNew && this.isModified('consentEvents')) {
      const original = await this.constructor.findById(this._id).select('consentEvents').lean();
      if (original && Array.isArray(original.consentEvents)) {
        if (this.consentEvents.length < original.consentEvents.length) {
          return next(
            new Error(
              'IMMUTABLE_EVENT_LOG: Prohibido truncar o eliminar eventos del historial de consentimientos.'
            )
          );
        }
        for (let i = 0; i < original.consentEvents.length; i++) {
          const orig = original.consentEvents[i];
          const curr = this.consentEvents[i];
          if (
            !curr ||
            String(orig._id || orig.eventId) !== String(curr._id || curr.eventId) ||
            orig.eventType !== curr.eventType
          ) {
            return next(
              new Error(
                'IMMUTABLE_EVENT_LOG: Los eventos históricos de consentimiento son inmutables y no pueden modificarse.'
              )
            );
          }
        }
      }
    }
    next();
  } catch (err) {
    next(err);
  }
});

// Bloqueo de mutaciones no autorizadas vía operadores de actualización sobre consentEvents
const blockConsentEventsTampering = function (next) {
  const update = this.getUpdate();
  if (!update) return next();

  if (update.$unset && update.$unset.consentEvents !== undefined) {
    return next(new Error('IMMUTABLE_EVENT_LOG: Operación $unset prohibida sobre consentEvents.'));
  }
  if (update.$pull && update.$pull.consentEvents !== undefined) {
    return next(new Error('IMMUTABLE_EVENT_LOG: Operación $pull prohibida sobre consentEvents.'));
  }
  if (update.$pop && update.$pop.consentEvents !== undefined) {
    return next(new Error('IMMUTABLE_EVENT_LOG: Operación $pop prohibida sobre consentEvents.'));
  }
  if (update.$set && update.$set.consentEvents !== undefined) {
    return next(
      new Error(
        'IMMUTABLE_EVENT_LOG: Operación $set directa prohibida sobre consentEvents. Los eventos solo pueden registrarse mediante el flujo append-only del modelo.'
      )
    );
  }
  next();
};

VipLeadSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'findByIdAndUpdate'],
  blockConsentEventsTampering
);

// Bloqueo de reemplazos completos de documento que puedan eludir validaciones de consentEvents
VipLeadSchema.pre(['replaceOne', 'findOneAndReplace'], function (next) {
  return next(
    new Error(
      'IMMUTABLE_EVENT_LOG: replaceOne y findOneAndReplace están deshabilitados en VipLead para proteger el historial legal.'
    )
  );
});

// Bloqueo de operaciones masivas (bulkWrite) en VipLead para prevenir bypass de hooks de trazabilidad
VipLeadSchema.pre('bulkWrite', function (next) {
  return next(
    new Error(
      'IMMUTABLE_EVENT_LOG: bulkWrite está deshabilitado en VipLead para proteger la integridad del historial de consentimientos.'
    )
  );
});

module.exports = mongoose.model('VipLead', VipLeadSchema);
