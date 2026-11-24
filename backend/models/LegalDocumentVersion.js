const mongoose = require('mongoose');

const LegalDocumentVersionSchema = new mongoose.Schema(
  {
    version: {
      type: String,
      required: [true, 'El identificador de versión es obligatorio'],
      unique: true,
      index: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['archived', 'active', 'draft'],
      default: 'active',
    },
    publishedAt: {
      type: Date,
      required: [true, 'La fecha de publicación es obligatoria'],
    },
    effectiveDate: {
      type: Date,
      required: [true, 'La fecha de vigencia es obligatoria'],
    },
    controllerName: {
      type: String,
      required: [true, 'El nombre del responsable es obligatorio'],
      trim: true,
    },
    controllerType: {
      type: String,
      enum: ['persona_natural', 'persona_juridica', 'marca_independiente'],
      default: 'persona_natural',
    },
    tradeName: {
      type: String,
      required: true,
      default: 'NOIR',
    },
    notificationAddress: {
      type: String,
      required: true,
    },
    habeasDataEmail: {
      type: String,
      required: true,
    },
    contactPhone: {
      type: String,
      required: true,
    },
    // Política de Tratamiento
    policyTitle: {
      type: String,
      required: true,
    },
    policyText: {
      type: String,
      required: [true, 'El texto íntegro de la política es obligatorio'],
    },
    policySha256: {
      type: String,
      required: [true, 'La huella SHA-256 de la política es obligatoria'],
    },
    // Aviso de Privacidad
    privacyNoticeTitle: {
      type: String,
      required: true,
    },
    privacyNoticeText: {
      type: String,
      required: [true, 'El texto del aviso de privacidad es obligatorio'],
    },
    privacyNoticeSha256: {
      type: String,
      required: [true, 'La huella SHA-256 del aviso de privacidad es obligatoria'],
    },
    // Autorizaciones
    mandatoryConsentText: {
      type: String,
      required: [true, 'El texto de autorización obligatoria es obligatorio'],
    },
    mandatoryConsentSha256: {
      type: String,
      required: true,
    },
    marketingConsentText: {
      type: String,
      required: [true, 'El texto de autorización comercial es obligatorio'],
    },
    marketingConsentSha256: {
      type: String,
      required: true,
    },
    isImmutable: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    collection: 'noir_legal_document_versions',
  }
);

// Garantía de inmutabilidad estricta WORM (Write Once Read Many):
// 1. Bloqueo de mutaciones en documentos ya persistidos
LegalDocumentVersionSchema.pre('save', function (next) {
  if (!this.isNew && this.isImmutable) {
    return next(
      new Error('IMMUTABLE_RECORD: Las versiones documentales publicadas no pueden modificarse.')
    );
  }
  next();
});

// 2. Bloqueo de actualizaciones por Query / Reemplazos
LegalDocumentVersionSchema.pre(
  ['updateOne', 'findOneAndUpdate', 'updateMany', 'replaceOne', 'findOneAndReplace'],
  function (next) {
    return next(
      new Error(
        'IMMUTABLE_RECORD: Las versiones documentales publicadas no pueden ser modificadas ni reemplazadas vía update/replace.'
      )
    );
  }
);

// 3. Bloqueo de eliminaciones
LegalDocumentVersionSchema.pre(
  ['deleteOne', 'deleteMany', 'findOneAndDelete', 'findByIdAndDelete', 'findOneAndRemove'],
  function (next) {
    return next(
      new Error('IMMUTABLE_RECORD: Las versiones documentales publicadas no pueden ser eliminadas.')
    );
  }
);

// 4. Bloqueo de operaciones en lote (bulkWrite)
LegalDocumentVersionSchema.pre('bulkWrite', function (next) {
  return next(
    new Error('IMMUTABLE_RECORD: bulkWrite está deshabilitado en LegalDocumentVersion.')
  );
});

module.exports = mongoose.model('LegalDocumentVersion', LegalDocumentVersionSchema);
