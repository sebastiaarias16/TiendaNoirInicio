/**
 * NOIR FIRST ACCESS — REGISTRO CANÓNICO DE VERSIONES DOCUMENTALES Y EVIDENCIA HABEAS DATA
 *
 * Responsable del Tratamiento: Sebastián Arias Mulato (Persona Natural)
 * Nombre Comercial: NOIR
 * Marco Legal: Ley Estatutaria 1581 de 2012 / Decreto 1377 de 2013 (Colombia)
 *
 * Este módulo contiene las versiones inmutables de la Política de Tratamiento de Datos,
 * Avisos de Privacidad y Textos de Autorización, con cálculo criptográfico de huellas SHA-256
 * y HMAC-SHA-256 para protección forense de IP sin almacenar datos personales en texto plano.
 */

const crypto = require('crypto');

// Función utilitaria para generar hash SHA-256 en formato hexadecimal de 64 caracteres
function computeSha256(text) {
  if (typeof text !== 'string') return '';
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Valida y obtiene la clave HMAC y su versión de forma segura.
 * En producción (NODE_ENV === 'production'):
 * - Exige clave obligatoria de al menos 32 caracteres (256 bits de entropía).
 * - Rechaza claves vacías, ausentes o que contengan valores por defecto de desarrollo.
 */
function getHmacKeyConfig() {
  const isProd = process.env.NODE_ENV === 'production';
  const secret = process.env.IP_HMAC_SECRET;
  const keyVersion = process.env.IP_HMAC_KEY_VERSION || 'v1';

  if (isProd) {
    if (!secret || typeof secret !== 'string' || secret.trim().length === 0) {
      throw new Error(
        'CRITICAL_SECURITY_ERROR: IP_HMAC_SECRET no está configurado en producción. Se rechaza la operación por seguridad.'
      );
    }
    if (secret.trim().length < 32) {
      throw new Error(
        'CRITICAL_SECURITY_ERROR: IP_HMAC_SECRET en producción debe tener al menos 32 caracteres (256 bits de entropía).'
      );
    }
    const lowerSecret = secret.toLowerCase();
    if (
      lowerSecret.includes('default') ||
      lowerSecret.includes('fallback') ||
      lowerSecret.includes('noir_sec_') ||
      lowerSecret.includes('test_')
    ) {
      throw new Error(
        'CRITICAL_SECURITY_ERROR: IP_HMAC_SECRET en producción no puede contener valores por defecto o de prueba.'
      );
    }
    return { key: secret.trim(), keyVersion: keyVersion.trim() };
  }

  // Entorno de desarrollo / testing
  const devKey =
    secret && secret.trim().length >= 16
      ? secret.trim()
      : 'noir_dev_local_ip_hmac_secret_key_32chars_len';
  return { key: devKey, keyVersion };
}

/**
 * Resuelve la clave HMAC para una versión específica (activa o histórica).
 * 1. Si targetVersion es null/undefined o coincide con la versión activa, retorna la clave activa.
 * 2. Si es una versión histórica (ej. 'v1' cuando la activa es 'v2'):
 *    - Busca en la variable de entorno IP_HMAC_SECRET_<VERSION_UPPER> (ej. IP_HMAC_SECRET_V1).
 *    - Busca en el JSON IP_HMAC_KEYRING (ej. '{"v1":"...","v2":"..."}').
 * 3. Si no se encuentra, retorna null.
 */
function resolveHmacKey(targetVersion = null) {
  const activeConfig = getHmacKeyConfig();
  const activeVer = activeConfig.keyVersion;

  if (!targetVersion || targetVersion === activeVer) {
    return { key: activeConfig.key, keyVersion: activeVer };
  }

  // Buscar en variable específica por versión: ej. IP_HMAC_SECRET_V1
  const sanitizedVer = String(targetVersion).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const envVarName = `IP_HMAC_SECRET_${sanitizedVer}`;
  const envVal = process.env[envVarName];
  if (envVal && typeof envVal === 'string' && envVal.trim().length >= 16) {
    return { key: envVal.trim(), keyVersion: targetVersion };
  }

  // Buscar en IP_HMAC_KEYRING (JSON en env)
  if (process.env.IP_HMAC_KEYRING) {
    try {
      const keyring = JSON.parse(process.env.IP_HMAC_KEYRING);
      if (
        keyring &&
        typeof keyring[targetVersion] === 'string' &&
        keyring[targetVersion].trim().length >= 16
      ) {
        return { key: keyring[targetVersion].trim(), keyVersion: targetVersion };
      }
    } catch (_) {}
  }

  return null;
}

/**
 * Genera HMAC-SHA-256 sobre la IP del cliente (64 caracteres hexadecimales)
 * Retorna objeto con { hmac, keyVersion } para trazabilidad y rotación de claves.
 */
function computeIpHmac(rawIp, overrideSecret = null, overrideKeyVersion = null) {
  if (!rawIp || typeof rawIp !== 'string') {
    return { hmac: '', keyVersion: overrideKeyVersion || 'v1' };
  }
  const firstIp = rawIp.split(',')[0].trim();
  if (!firstIp) return { hmac: '', keyVersion: overrideKeyVersion || 'v1' };

  let key;
  let keyVersion;

  if (overrideSecret) {
    key = overrideSecret;
    keyVersion = overrideKeyVersion || 'v1';
  } else if (overrideKeyVersion) {
    const resolved = resolveHmacKey(overrideKeyVersion);
    if (!resolved) {
      throw new Error(
        `UNKNOWN_KEY_VERSION: No se encontró clave configurada para la versión de clave [${overrideKeyVersion}].`
      );
    }
    key = resolved.key;
    keyVersion = resolved.keyVersion;
  } else {
    const config = getHmacKeyConfig();
    key = config.key;
    keyVersion = config.keyVersion;
  }

  const hmac = crypto.createHmac('sha256', key).update(firstIp, 'utf8').digest('hex');
  return { hmac, keyVersion };
}

/**
 * Verifica si un HMAC coincide con la IP utilizando el secreto y versión correspondientes.
 * Si no se proporciona un secreto explícito, resuelve automáticamente la clave
 * correspondiente al identificador keyVersion (activa o histórica).
 */
function verifyIpHmac(rawIp, expectedHmac, secret = null, keyVersion = null) {
  if (!rawIp || !expectedHmac) return false;
  try {
    let key = secret;
    let version = keyVersion;

    if (!key) {
      const resolved = resolveHmacKey(keyVersion);
      if (!resolved) {
        return false;
      }
      key = resolved.key;
      version = resolved.keyVersion;
    }

    const { hmac } = computeIpHmac(rawIp, key, version);
    return hmac === expectedHmac;
  } catch {
    return false;
  }
}

// ============================================================================
// VERSIÓN 1.0 (Histórica / Archivada — 15 de Noviembre de 2026)
// Responsable histórico: NOIR APPAREL (Referencia de marca previa)
// ============================================================================
const VERSION_1_0_MANDATORY_TEXT =
  '* Obligatorio: Autorizo de manera libre y expresa el tratamiento de mis datos personales para fines de registro en la lista VIP de NOIR FIRST ACCESS de acuerdo con la Ley Estatutaria 1581 de 2012 de Colombia.';

const VERSION_1_0_MARKETING_TEXT =
  'Deseo recibir confirmación, enlaces prioritarios y alertas directas a través de mi WhatsApp oficial y/o correo electrónico cuando se active la ventana de compra de la cápsula.';

const VERSION_1_0_PRIVACY_NOTICE = `Responsable del Tratamiento: NOIR APPAREL, con domicilio de operaciones en Bogotá D.C., Colombia.
En cumplimiento de la Ley Estatutaria 1581 de 2012 y el Decreto 1377 de 2013, te informamos que al registrarte en NOIR FIRST ACCESS, tus datos personales serán recolectados, almacenados y tratados bajo las siguientes finalidades legítimas:
- Gestión de la lista de acceso prioritario y confirmación de plazas de la cápsula NOIR ORIGEN.
- Dimensionamiento de inventario y reserva estimada de talla en el primer lote de confección.
- Envío de notificaciones directas vía WhatsApp y correo sobre la apertura de la ventana de compra (48h antes del público general).
- Atención personalizada de consultas de producto y asesoría de ajuste técnico.
Derechos del Titular: Como titular de los datos personales tienes derecho a conocer, actualizar, rectificar y solicitar la supresión de tu información personal en cualquier momento comunicándote a nuestros canales oficiales de atención.
Tus datos no serán cedidos, vendidos ni compartidos con terceros comerciales ajenos a la operación de NOIR.`;

const VERSION_1_0_POLICY_TEXT = `POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES - NOIR (VERSIÓN 1.0)
1. Identificación del Responsable: NOIR APPAREL, Bogotá D.C., Colombia.
2. Marco Normativo: Ley Estatutaria 1581 de 2012, Decreto 1377 de 2013.
3. Finalidades: Gestión de compras, acceso prioritario FIRST ACCESS, reserva de talla y soporte vía WhatsApp (+57 312 425 2861).
4. Autorizaciones Diferenciadas: Habeas Data obligatorio; alertas comerciales voluntarias.
5. Derechos: Conocer, actualizar, rectificar y suprimir datos personales (Art. 8 Ley 1581).
6. Procedimiento: Atención vía WhatsApp en un plazo de diez (10) días hábiles.
7. Seguridad: Cifrado y control de accesos restringido.`;

// ============================================================================
// VERSIÓN 1.1 (Vigente / Activa — 20 de Noviembre de 2026)
// Responsable: Sebastián Arias Mulato (Persona Natural)
// Nombre Comercial: NOIR
// Dirección de notificaciones: Carrera 95a #90-51 sur, Bogotá D.C., Colombia
// Correo Habeas Data: noiroff2025@gmail.com | WhatsApp: +57 312 425 2861
// ============================================================================
const VERSION_1_1_MANDATORY_TEXT =
  '* Obligatorio: Autorizo de manera libre y expresa el tratamiento de mis datos personales para fines de registro en la lista VIP de NOIR FIRST ACCESS de acuerdo con la Ley Estatutaria 1581 de 2012 de Colombia.';

const VERSION_1_1_MARKETING_TEXT =
  'Deseo recibir confirmación, enlaces prioritarios y alertas directas a través de mi WhatsApp oficial y/o correo electrónico cuando se active la ventana de compra de la cápsula.';

const VERSION_1_1_PRIVACY_NOTICE = `Responsable del Tratamiento: Sebastián Arias Mulato (Persona Natural) • Nombre Comercial: NOIR • Dirección de Notificaciones: Carrera 95a #90-51 sur, Bogotá D.C., Colombia • Correo Habeas Data: noiroff2025@gmail.com • Línea Oficial / WhatsApp: +57 312 425 2861.
En estricto cumplimiento de la Ley Estatutaria 1581 de 2012 y el Decreto 1377 de 2013 de la República de Colombia, te informamos que al diligenciar y enviar el formulario de NOIR FIRST ACCESS, tus datos personales serán recolectados y almacenados de manera segura para las siguientes finalidades legítimas:
- Gestión, validación y confirmación de tu plaza preferencial en la lista VIP de NOIR FIRST ACCESS.
- Dimensionamiento técnico de confección y proyección de tallajes para el lanzamiento de la cápsula NOIR ORIGEN.
- Soporte y atención de consultas sobre especificaciones de producto y logística.
- Envío opcional de alertas anticipadas por WhatsApp y correo electrónico cuando se aperture la ventana de compra de 48 horas exclusivas (solo si autorizas la casilla correspondiente).
Derechos del Titular: Tienes derecho a conocer, actualizar, rectificar y solicitar la supresión de tus datos personales, así como a revocar la autorización otorgada mediante solicitud escrita a noiroff2025@gmail.com o vía WhatsApp al +57 312 425 2861 (términos de ley: 10 días hábiles para consultas y 15 días hábiles para reclamos).
Tus datos no serán vendidos, transferidos ni compartidos con terceros comerciales ajenos a la operación de NOIR.
Puedes consultar el documento normativo completo en nuestra Política de Tratamiento de Datos Personales (Versión 1.1).`;

const VERSION_1_1_POLICY_TEXT = `POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES - NOIR (VERSIÓN 1.1)

1. Identificación del Responsable del Tratamiento
El responsable del tratamiento de los datos personales recolectados a través de los canales digitales y del programa NOIR FIRST ACCESS es:
Responsable: Sebastián Arias Mulato (Persona Natural)
Nombre Comercial: NOIR
Dirección de Notificaciones: Carrera 95a #90-51 sur, Bogotá D.C., Colombia
Correo Electrónico Habeas Data: noiroff2025@gmail.com
Línea Oficial de Atención / WhatsApp: +57 312 425 2861
Horario de Atención: Lunes a Viernes de 9:00 a.m. a 6:00 p.m. (Hora de Colombia)

2. Marco Normativo
La presente Política de Tratamiento de la Información Personal se expide en estricto cumplimiento del Artículo 15 de la Constitución Política de Colombia, la Ley Estatutaria 1581 de 2012, el Decreto Reglamentario 1377 de 2013 (compilado en el Decreto Único Reglamentario 1074 de 2015), la Circular Externa 002 de 2015 de la Superintendencia de Industria y Comercio (SIC) y demás normas que las modifiquen, adicionen o reglamenten.

3. Datos Personales Objeto de Tratamiento
Para las actividades de reserva y acceso preferencial, se recolectan los siguientes datos de naturaleza general:
- Datos de Identificación y Contacto: Nombre completo, número de teléfono móvil / WhatsApp, ciudad de residencia y correo electrónico (este último suministrado de manera opcional).
- Preferencias Comerciales y de Producto: Prendas de interés de la cápsula NOIR ORIGEN, selecciones de tallas técnicas por prenda e intención de acceso declarada por el titular.
Datos Sensibles y de Menores de Edad: NOIR no solicita ni trata datos de carácter sensible (tales como origen racial, orientación política, convicciones religiosas, datos biométricos o de salud), ni datos personales pertenecientes a niñas, niños o adolescentes. La inscripción al programa NOIR FIRST ACCESS está reservada de forma exclusiva a personas mayores de 18 años con plena capacidad jurídica.

4. Finalidades Legítimas del Tratamiento
Los datos personales suministrados serán tratados exclusivamente para las siguientes finalidades legítimas y proporcionales:
- Gestión y Asignación de Plazas VIP: Inscripción, validación, control de cupos y confirmación de plazas preferenciales en el programa NOIR FIRST ACCESS para el lanzamiento de la colección NOIR ORIGEN.
- Dimensionamiento Técnico de Confección: Estimación proyectada de tallas técnicas y volumen de confección previa al lanzamiento para garantizar disponibilidad según la demanda informada.
- Soporte y Asesoría Directa: Atención personalizada de inquietudes relacionadas con características técnicas de las prendas, guía de ajuste, logística de distribución y estados de confirmación.
- Comunicaciones Comerciales y Alertas Anticipadas (Finalidad Opcional): Envío oportuno de notificaciones de apertura de la ventana exclusiva de compra con 48 horas de anticipación frente al público general a través de WhatsApp o correo electrónico, únicamente cuando el titular haya otorgado su autorización expresa para esta finalidad mediante la casilla independiente dispuesta en el formulario.

5. Principio de Libertad y Autorizaciones Diferenciadas
En aplicación de los principios de libertad, consentimiento informado y finalidad consagrados en la ley colombiana:
- Autorización de Tratamiento de Datos (Obligatoria): Es estrictamente requerida para procesar el registro del titular en la base de datos de NOIR FIRST ACCESS, custodiar su información y coordinar su vinculación al programa.
- Autorización para Mensajería Comercial / WhatsApp (Opcional): Es completamente voluntaria, se presenta desmarcada por defecto y en ninguna circunstancia constituye condición necesaria para el registro VIP. El titular puede otorgarla o abstenerse de hacerlo libremente.

6. Derechos de los Titulares (Artículo 8 - Ley 1581 de 2012)
De conformidad con el ordenamiento jurídico colombiano, todo titular de datos personales cuenta con las siguientes facultades:
- Conocer, actualizar y rectificar sus datos personales frente al responsable del tratamiento.
- Solicitar prueba de la autorización otorgada para el tratamiento de su información.
- Ser informado por el responsable, previa solicitud, respecto del uso que se le ha dado a sus datos.
- Presentar ante la Superintendencia de Industria y Comercio (SIC) quejas por infracciones a la normatividad vigente, una vez agotado el trámite directo de consulta o reclamo ante el responsable.
- Revocar la autorización concedida y/o solicitar la supresión de sus datos cuando en el tratamiento no se respeten los principios, derechos y garantías constitucionales y legales.
- Acceder en forma gratuita a sus datos personales que hayan sido objeto de tratamiento.

7. Procedimiento para el Ejercicio de Derechos (Consultas y Reclamos)
Los titulares o sus causahabientes podrán ejercer sus derechos de conocimiento, actualización, rectificación y supresión mediante solicitud dirigida a cualquiera de los siguientes canales oficiales:
- Correo Electrónico: noiroff2025@gmail.com
- Mensajería WhatsApp: +57 312 425 2861
- Correspondencia Física: Carrera 95a #90-51 sur, Bogotá D.C., Colombia
La solicitud debe incluir: (i) nombre completo del titular, (ii) número de teléfono celular registrado, (iii) descripción clara y precisa de los hechos y la solicitud concreta (consulta, corrección, actualización o supresión), y (iv) datos de contacto para remitir la respuesta.
Términos Legales de Atención:
- Consultas: Serán atendidas en un término máximo de diez (10) días hábiles contados a partir de la fecha de su recibo. Si no fuere posible atenderla dentro de dicho término, se informará al interesado antes de su vencimiento expresando los motivos de la demora y señalando la fecha en que se atenderá, la cual no superará los cinco (5) días hábiles siguientes al vencimiento del primer término.
- Reclamos (Corrección, Actualización o Supresión): Serán resueltos en un término máximo de quince (15) días hábiles contados a partir del día siguiente a su recepción. Si el reclamo resulta incompleto, se requerirá al peticionario dentro de los cinco (5) días siguientes para que subsane las fallas; transcurridos dos (2) meses sin respuesta, se entenderá que ha desistido. En caso de imposibilidad para resolver en el término inicial, se informará al interesado señalando los motivos y la fecha de resolución, la cual no superará los ocho (8) días hábiles siguientes al vencimiento inicial.

8. Medidas de Seguridad y Custodia de la Información
El responsable adopta medidas de índole técnica, humana y administrativa orientadas a resguardar la seguridad de la información personal almacenada y prevenir su adulteración, pérdida, consulta, uso o acceso no autorizado o fraudulento:
- Cifrado en Tránsito: Comunicación protegida mediante protocolo criptográfico TLS/HTTPS en todas las interacciones entre el navegador y los servidores.
- Control de Acceso Restringido: Autenticación centralizada mediante tokens criptográficos JWT y validación estricta de credenciales de usuario con rol administrativo para la consulta interna de registros.
- Protección de Base de Datos: Almacenamiento en entornos con listas de control de acceso por IP, credenciales aisladas y políticas de mínimo privilegio.
- Deduplicación y Trazabilidad: Normalización canónica de números telefónicos para evitar inconsistencias y registro de estampas de tiempo de consentimiento (consentTimestamp y consentVersion).

9. Servicios Tecnológicos y Transmisión Internacional de Información
Para garantizar la operación, estabilidad y disponibilidad continua de la infraestructura digital, NOIR hace uso de servicios provistos por plataformas tecnológicas especializadas que actúan en calidad de encargados o proveedores de infraestructura de nube (tales como MongoDB Inc. / MongoDB Atlas para la custodia de la base de datos, Vercel Inc. / Render Services Inc. para el alojamiento y cómputo de la plataforma web, y Meta Platforms Inc. / WhatsApp para la canalización de mensajería directa).
Dichos proveedores implementan rigurosos estándares internacionales de seguridad física, lógica y jurídica. La transmisión técnica que derive de la arquitectura informática se realiza con sujeción a las finalidades legítimas aquí descritas y bajo resguardo de confidencialidad.

10. Prohibición de Comercialización y Cesión a Terceros
Los datos personales recolectados forman parte exclusiva del entorno operativo de NOIR. NOIR no vende, comercializa, alquila ni cede bajo ningún título la información de sus usuarios a terceros para fines de prospección comercial, publicidad ajena o monetización de bases de datos.

11. Período de Conservación y Criterios de Supresión
Los datos personales se conservarán mientras subsista la relación originada en el programa NOIR FIRST ACCESS, durante el desarrollo de la fase de preventa y distribución de la cápsula NOIR ORIGEN, y durante el tiempo necesario para atender obligaciones legales o contractuales.
Agotada la finalidad del tratamiento o en caso de que el titular solicite válidamente la revocación de su consentimiento o la supresión de sus datos (y no subsista un deber legal o contractual de permanencia), la información será eliminada de forma segura o anonimizada.

12. Modificaciones a la Presente Política
Cualquier cambio sustancial o actualización relevante en el contenido o en las finalidades del tratamiento será publicado a través de este mismo medio y comunicado a los titulares registrados con anterioridad a la entrada en vigencia de las nuevas disposiciones.

13. Fecha de Entrada en Vigencia
La presente Política de Tratamiento de Datos Personales rige a partir del 20 de noviembre de 2026 bajo la versión identificada como Versión 1.1.`;

// Catálogo inmutable de versiones documentales
const LEGAL_VERSIONS = {
  '1.0': {
    version: '1.0',
    status: 'archived',
    publishedAt: new Date('2026-11-15T00:00:00.000Z'),
    effectiveDate: new Date('2026-11-15T00:00:00.000Z'),
    controllerName: 'NOIR APPAREL',
    controllerType: 'marca_independiente',
    tradeName: 'NOIR',
    notificationAddress: 'Bogotá D.C., Colombia',
    habeasDataEmail: 'noiroff2025@gmail.com',
    contactPhone: '+57 312 425 2861',
    policyTitle: 'POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES (V1.0)',
    policyText: VERSION_1_0_POLICY_TEXT,
    policySha256: computeSha256(VERSION_1_0_POLICY_TEXT),
    privacyNoticeTitle: 'AVISO DE PRIVACIDAD FIRST ACCESS (V1.0)',
    privacyNoticeText: VERSION_1_0_PRIVACY_NOTICE,
    privacyNoticeSha256: computeSha256(VERSION_1_0_PRIVACY_NOTICE),
    mandatoryConsentText: VERSION_1_0_MANDATORY_TEXT,
    mandatoryConsentSha256: computeSha256(VERSION_1_0_MANDATORY_TEXT),
    marketingConsentText: VERSION_1_0_MARKETING_TEXT,
    marketingConsentSha256: computeSha256(VERSION_1_0_MARKETING_TEXT),
    isImmutable: true,
  },
  '1.1': {
    version: '1.1',
    status: 'active',
    publishedAt: new Date('2026-11-20T00:00:00.000Z'),
    effectiveDate: new Date('2026-11-20T00:00:00.000Z'),
    controllerName: 'Sebastián Arias Mulato',
    controllerType: 'persona_natural',
    tradeName: 'NOIR',
    notificationAddress: 'Carrera 95a #90-51 sur, Bogotá D.C., Colombia',
    habeasDataEmail: 'noiroff2025@gmail.com',
    contactPhone: '+57 312 425 2861',
    policyTitle: 'POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES (V1.1)',
    policyText: VERSION_1_1_POLICY_TEXT,
    policySha256: computeSha256(VERSION_1_1_POLICY_TEXT),
    privacyNoticeTitle: 'AVISO DE PRIVACIDAD FIRST ACCESS (V1.1)',
    privacyNoticeText: VERSION_1_1_PRIVACY_NOTICE,
    privacyNoticeSha256: computeSha256(VERSION_1_1_PRIVACY_NOTICE),
    mandatoryConsentText: VERSION_1_1_MANDATORY_TEXT,
    mandatoryConsentSha256: computeSha256(VERSION_1_1_MANDATORY_TEXT),
    marketingConsentText: VERSION_1_1_MARKETING_TEXT,
    marketingConsentSha256: computeSha256(VERSION_1_1_MARKETING_TEXT),
    isImmutable: true,
  },
};

// Congelar en tiempo de ejecución para evitar cualquier alteración en memoria
Object.freeze(LEGAL_VERSIONS['1.0']);
Object.freeze(LEGAL_VERSIONS['1.1']);
Object.freeze(LEGAL_VERSIONS);

/**
 * Sincronizar y persistir de forma idempotente las versiones en MongoDB Atlas
 */
async function syncLegalDocumentVersions() {
  try {
    const LegalDocumentVersion = require('../models/LegalDocumentVersion');
    for (const verKey of Object.keys(LEGAL_VERSIONS)) {
      const canonical = LEGAL_VERSIONS[verKey];
      const existing = await LegalDocumentVersion.findOne({ version: canonical.version });
      if (!existing) {
        const newDoc = new LegalDocumentVersion({ ...canonical });
        await newDoc.save();
      }
    }
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * Recupera la versión documental activa validando persistencia en MongoDB y fallando de forma segura
 */
async function getActiveLegalDocument(requireDbVerification = false) {
  const activeCanonical = LEGAL_VERSIONS['1.1'];
  if (!requireDbVerification) return activeCanonical;

  const LegalDocumentVersion = require('../models/LegalDocumentVersion');
  const persisted = await LegalDocumentVersion.findOne({ version: '1.1' }).lean();

  if (!persisted) {
    // Si la BD está conectada pero la versión no existe en la colección, intentamos sincronizar
    await syncLegalDocumentVersions();
    const retry = await LegalDocumentVersion.findOne({ version: '1.1' }).lean();
    if (!retry) {
      throw new Error('FAIL_SAFE_ERROR: La versión legal 1.1 no está persistida en MongoDB Atlas.');
    }
    // Verificar correspondencia de hashes
    if (retry.policySha256 !== activeCanonical.policySha256) {
      throw new Error('FAIL_SAFE_ERROR: Inconsistencia crítica entre la versión persistida y el registro canónico.');
    }
    return retry;
  }

  // Verificar integridad entre BD y memoria
  if (persisted.policySha256 !== activeCanonical.policySha256) {
    throw new Error('FAIL_SAFE_ERROR: La huella en MongoDB no coincide con el registro canónico inmutable.');
  }

  return persisted;
}

/**
 * Obtener una versión documental por identificador
 */
function getLegalVersion(version = '1.1') {
  const doc = LEGAL_VERSIONS[version];
  if (!doc) {
    throw new Error(`DOCUMENT_VERSION_NOT_FOUND: La versión ${version} no existe en el registro legal.`);
  }
  return doc;
}

/**
 * Obtener la versión activa vigente en memoria
 */
function getActiveLegalVersion() {
  return LEGAL_VERSIONS['1.1'];
}

/**
 * Listar todas las versiones registradas
 */
function listLegalVersions() {
  return Object.values(LEGAL_VERSIONS).map((v) => ({
    version: v.version,
    status: v.status,
    publishedAt: v.publishedAt,
    effectiveDate: v.effectiveDate,
    controllerName: v.controllerName,
    controllerType: v.controllerType,
    tradeName: v.tradeName,
    policyTitle: v.policyTitle,
    policySha256: v.policySha256,
    privacyNoticeSha256: v.privacyNoticeSha256,
    mandatoryConsentSha256: v.mandatoryConsentSha256,
    marketingConsentSha256: v.marketingConsentSha256,
    isImmutable: v.isImmutable,
  }));
}

/**
 * Verificar la integridad criptográfica de un texto frente a una huella esperada
 */
function verifyTextIntegrity(text, expectedHash) {
  if (!text || !expectedHash) return false;
  const actualHash = computeSha256(text);
  return actualHash === expectedHash;
}

// ============================================================================
// MECANISMO DE PREPARACIÓN PARA VERSIÓN 1.2 (DIRECCIÓN DE NOTIFICACIONES)
// NOTA: Esta versión NO se encuentra activa ni publicada en producción.
// Permanece como generador blueprint en estado borrador hasta que la dirección
// física autorizada para notificaciones sea formalmente suministrada; conforme a la decisión vigente, puede ser residencial de manera temporal.
// ============================================================================
function buildVersion1_2Draft(authorizedNotificationAddress, options = {}) {
  if (
    !authorizedNotificationAddress ||
    typeof authorizedNotificationAddress !== 'string' ||
    authorizedNotificationAddress.trim().length < 5
  ) {
    throw new Error('VERSION_1_2_ERROR: Se requiere una dirección física real y autorizada para notificaciones.');
  }

  const cleanAddress = authorizedNotificationAddress.trim();
  const effectiveDate = options.effectiveDate || new Date();

  const noticeText = VERSION_1_1_PRIVACY_NOTICE
    .replace('Versión 1.1).', 'Versión 1.2).')
    .replace(/Dirección de Notificaciones: [^•]*/, `Dirección de Notificaciones: ${cleanAddress}`);

  const policyText = VERSION_1_1_POLICY_TEXT
    .replace(
      'POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES - NOIR (VERSIÓN 1.1)',
      'POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES - NOIR (VERSIÓN 1.2)'
    )
    .replace(
      /Dirección de Notificaciones: [^\r\n]*/,
      `Dirección de Notificaciones: ${cleanAddress}`
    )
    .replace(
      /- Correspondencia Física: [^\r\n]*/,
      `- Correspondencia Física: ${cleanAddress}`
    );

  return {
    version: '1.2',
    status: 'draft', // No activa ni publicada
    publishedAt: null,
    effectiveDate,
    controllerName: 'Sebastián Arias Mulato',
    controllerType: 'persona_natural',
    tradeName: 'NOIR',
    notificationAddress: cleanAddress,
    habeasDataEmail: 'noiroff2025@gmail.com',
    contactPhone: '+57 312 425 2861',
    policyTitle: 'POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES (V1.2)',
    policyText,
    policySha256: computeSha256(policyText),
    privacyNoticeTitle: 'AVISO DE PRIVACIDAD FIRST ACCESS (V1.2)',
    privacyNoticeText: noticeText,
    privacyNoticeSha256: computeSha256(noticeText),
    mandatoryConsentText: VERSION_1_1_MANDATORY_TEXT,
    mandatoryConsentSha256: computeSha256(VERSION_1_1_MANDATORY_TEXT),
    marketingConsentText: VERSION_1_1_MARKETING_TEXT,
    marketingConsentSha256: computeSha256(VERSION_1_1_MARKETING_TEXT),
    isImmutable: true,
  };
}

module.exports = {
  computeSha256,
  getHmacKeyConfig,
  resolveHmacKey,
  computeIpHmac,
  verifyIpHmac,
  syncLegalDocumentVersions,
  getActiveLegalDocument,
  getLegalVersion,
  getActiveLegalVersion,
  listLegalVersions,
  verifyTextIntegrity,
  buildVersion1_2Draft,
  LEGAL_VERSIONS,
};
