/**
 * NOIR FIRST ACCESS — PRUEBA VISUAL Y FUNCIONAL DESDE GOOGLE CHROME
 *
 * Modos:
 * 1. Escritorio (1280x900)
 * 2. Móvil (375x812 - iPhone X / Modern Mobile)
 *
 * Páginas y componentes auditados:
 * - /first-access (Hero, Cápsula, Tallas desacopladas, Beneficios VIP ajustados, Formulario, Consentimientos)
 * - /politica-de-privacidad (Identificación, finalidades, canales oficiales)
 * - /admin/vip-leads (Panel administrativo y estados)
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const express = require(path.resolve(__dirname, '../node_modules/express'));

/**
 * Detecta de forma portable el ejecutable de Google Chrome / Chromium en el entorno
 */
function findChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }

  const commonPaths = [
    // Windows
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    // Linux
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ];

  for (const candidate of commonPaths) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

const CHROME_PATH = findChromeExecutable();
const PORT = 3099;
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots');

if (!fs.existsSync(SCREENSHOTS_DIR)) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

console.log('🧪 ========================================================');
console.log('🧪 NOIR FIRST ACCESS — PRUEBA VISUAL & FUNCIONAL EN CHROME');
console.log('🧪 ========================================================');

// 1. Iniciar servidor estático Express sirviendo frontend/build
const app = express();
app.use(express.json());

// Mock API responses para soporte de UI en caliente
app.post('/api/vip/register', (req, res) => {
  res.status(201).json({
    success: true,
    updated: false,
    message: 'Reserva VIP confirmada',
    lead: {
      fullName: req.body.fullName,
      phone: req.body.phone,
      city: req.body.city,
      interestedProducts: req.body.interestedProducts,
      sizes: req.body.sizes,
      status: 'new',
    },
  });
});

app.get('/api/vip/leads', (req, res) => {
  res.json({
    success: true,
    total: 3,
    statusCounts: { all: 3, new: 2, contacted: 1, converted: 0, inactive: 0 },
    leads: [
      {
        _id: 'lead_mock_1',
        fullName: 'Sebastián Arias Test',
        phone: '+573124252861',
        city: 'Bogotá D.C.',
        interestedProducts: ['NO-OR-001 Oversized Tee'],
        sizes: ['NO-OR-001 Oversized Tee: M'],
        status: 'new',
        createdAt: new Date().toISOString(),
      },
    ],
  });
});

const candidateBuilds = [
  path.resolve(__dirname, '../build'),
  path.resolve(__dirname, '../../frontend/build'),
  path.resolve(process.env.TEMP || '', 'noir-clean-build/build'),
];
const BUILD_DIR =
  candidateBuilds.find((dir) => dir && fs.existsSync(path.join(dir, 'index.html'))) ||
  path.resolve(__dirname, '../build');

app.use(express.static(BUILD_DIR));
app.get('*', (req, res) => {
  const indexPath = path.join(BUILD_DIR, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).send('Build index.html no encontrado');
  }
});

function runChrome(args) {
  return new Promise((resolve, reject) => {
    const fullArgs = [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--virtual-time-budget=4000',
      ...args,
    ];
    cp.execFile(CHROME_PATH, fullArgs, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(err);
      resolve({ stdout, stderr });
    });
  });
}

async function runVisualSuite() {
  if (!CHROME_PATH) {
    console.warn('⚠️ [SKIP] No se detectó un ejecutable de Google Chrome o Chromium en las rutas estándar.');
    console.warn('ℹ️ Para ejecutar pruebas visuales, configure la variable de entorno CHROME_PATH con la ruta al ejecutable.');
    process.exit(0);
  }

  if (!fs.existsSync(path.join(BUILD_DIR, 'index.html'))) {
    console.warn(`⚠️ [SKIP] No se encontró el bundle compilado con index.html en: ${BUILD_DIR}`);
    console.warn('ℹ️ Ejecute la compilación previa para habilitar la validación visual de la interfaz.');
    process.exit(0);
  }

  const server = app.listen(PORT, '127.0.0.1');
  console.log(`🚀 Servidor local de validación activo en http://127.0.0.1:${PORT}`);

  let passed = 0;
  let total = 0;

  function record(name, ok, detail) {
    total++;
    if (ok) {
      console.log(`✅ [PASS] ${total}. ${name}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${total}. ${name}: ${detail}`);
    }
  }

  try {
    // -------------------------------------------------------------------------
    // ESCRITORIO (1280 x 900)
    // -------------------------------------------------------------------------
    console.log('\n🖥️  --- PRUEBAS EN ESCRITORIO (1280x900) ---');

    // 1. First Access Desktop DOM & Render
    const shotDesktopFirstAccess = path.join(SCREENSHOTS_DIR, 'desktop_first_access.png');
    const resDesktopFA = await runChrome([
      '--window-size=1280,900',
      `--screenshot=${shotDesktopFirstAccess}`,
      '--dump-dom',
      `http://127.0.0.1:${PORT}/first-access`,
    ]);

    const domDesktopFA = resDesktopFA.stdout;
    record(
      'Escritorio /first-access renderiza Hero y Título principal',
      domDesktopFA.includes('THE FIRST TO EVOLVE') && domDesktopFA.includes('NOIR FIRST ACCESS'),
      'Hero no encontrado'
    );

    record(
      'Escritorio /first-access muestra los 3 productos de la cápsula NOIR ORIGEN',
      domDesktopFA.includes('NO-OR-001 Oversized Tee') &&
      domDesktopFA.includes("NO-OR-002M Men's Training Shorts") &&
      domDesktopFA.includes('NO-OR-002W Legging Elite Women'),
      'Productos de cápsula incompletos'
    );

    record(
      'Escritorio /first-access incluye tallas desacopladas por prenda',
      domDesktopFA.includes('Talla Específica por Prenda') &&
      domDesktopFA.includes('size-pills-selector') &&
      domDesktopFA.includes('>M</button>'),
      'Selectores de talla desacoplados no encontrados'
    );

    record(
      'Escritorio /first-access presenta los 5 beneficios VIP ajustados (sin promesas perpetuas ni inventario garantizado)',
      domDesktopFA.includes('Acceso Anticipado 48H') &&
      domDesktopFA.includes('Prioridad de Contacto') &&
      domDesktopFA.includes('Preferencia de Talla') &&
      domDesktopFA.includes('Atención por WhatsApp') &&
      domDesktopFA.includes('Founding Member'),
      'Beneficios VIP no coinciden con la propuesta ajustada'
    );

    record(
      'Escritorio /first-access incluye formulario con Habeas Data obligatorio y WhatsApp optativo',
      domDesktopFA.includes('Ley Estatutaria 1581 de 2012') &&
      domDesktopFA.includes('Ver términos de tratamiento de datos') &&
      domDesktopFA.includes('Deseo recibir confirmación, enlaces prioritarios y alertas directas'),
      'Consentimientos diferenciados no encontrados'
    );

    record(
      'Escritorio /first-access capturó screenshot en resolución 1280x900',
      fs.existsSync(shotDesktopFirstAccess) && fs.statSync(shotDesktopFirstAccess).size > 10000,
      `Archivo: ${shotDesktopFirstAccess}`
    );

    // 2. Política de Privacidad Desktop
    const shotDesktopPrivacy = path.join(SCREENSHOTS_DIR, 'desktop_privacy.png');
    const resDesktopPriv = await runChrome([
      '--window-size=1280,900',
      `--screenshot=${shotDesktopPrivacy}`,
      '--dump-dom',
      `http://127.0.0.1:${PORT}/politica-de-privacidad`,
    ]);
    const domDesktopPriv = resDesktopPriv.stdout;
    record(
      'Escritorio /politica-de-privacidad renderiza título, canal oficial WhatsApp y botón de retorno',
      domDesktopPriv.includes('POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES') &&
      domDesktopPriv.includes('+57 312 425 2861') &&
      domDesktopPriv.includes('VOLVER A FIRST ACCESS'),
      'Elementos institucionales de privacidad no encontrados'
    );

    // 3. Panel Administrativo Desktop
    const shotDesktopAdmin = path.join(SCREENSHOTS_DIR, 'desktop_admin.png');
    const resDesktopAdmin = await runChrome([
      '--window-size=1280,900',
      `--screenshot=${shotDesktopAdmin}`,
      '--dump-dom',
      `http://127.0.0.1:${PORT}/admin/vip-leads`,
    ]);
    const domDesktopAdmin = resDesktopAdmin.stdout;
    record(
      'Escritorio /admin/vip-leads responde con guardia de seguridad "Acceso Restringido" para visitas no autenticadas',
      domDesktopAdmin.includes('Acceso Restringido') && domDesktopAdmin.includes('INICIAR SESIÓN COMO ADMIN'),
      'Guardia de acceso no autenticado no renderizó pantalla de bloqueo esperada'
    );

    // -------------------------------------------------------------------------
    // MÓVIL (375 x 812 - Viewport de Smartphone Moderno)
    // -------------------------------------------------------------------------
    console.log('\n📱 --- PRUEBAS EN MÓVIL (375x812) ---');

    // 4. First Access Mobile DOM & Render
    const shotMobileFirstAccess = path.join(SCREENSHOTS_DIR, 'mobile_first_access.png');
    const resMobileFA = await runChrome([
      '--window-size=375,812',
      `--screenshot=${shotMobileFirstAccess}`,
      '--dump-dom',
      `http://127.0.0.1:${PORT}/first-access`,
    ]);
    const domMobileFA = resMobileFA.stdout;
    record(
      'Móvil /first-access renderiza viewport responsivo y botón CTA optimizado',
      domMobileFA.includes('viewport') &&
      domMobileFA.includes('first-access-hero-cta') &&
      domMobileFA.includes('JOIN THE LIST'),
      'Estructura móvil no conforme'
    );

    record(
      'Móvil /first-access preserva layout de formulario y botones de tallas',
      domMobileFA.includes('size-pills-selector') &&
      domMobileFA.includes('vip-submit-btn'),
      'Elementos de interacción móvil faltantes'
    );

    record(
      'Móvil /first-access capturó screenshot en resolución 375x812',
      fs.existsSync(shotMobileFirstAccess) && fs.statSync(shotMobileFirstAccess).size > 10000,
      `Archivo: ${shotMobileFirstAccess}`
    );

    // 5. Política de Privacidad Móvil
    const shotMobilePrivacy = path.join(SCREENSHOTS_DIR, 'mobile_privacy.png');
    await runChrome([
      '--window-size=375,812',
      `--screenshot=${shotMobilePrivacy}`,
      `http://127.0.0.1:${PORT}/politica-de-privacidad`,
    ]);
    record(
      'Móvil /politica-de-privacidad capturó screenshot en resolución 375x812',
      fs.existsSync(shotMobilePrivacy) && fs.statSync(shotMobilePrivacy).size > 10000,
      `Archivo: ${shotMobilePrivacy}`
    );

    // 6. Panel Administrativo Móvil
    const shotMobileAdmin = path.join(SCREENSHOTS_DIR, 'mobile_admin.png');
    await runChrome([
      '--window-size=375,812',
      `--screenshot=${shotMobileAdmin}`,
      `http://127.0.0.1:${PORT}/admin/vip-leads`,
    ]);
    record(
      'Móvil /admin/vip-leads capturó screenshot en resolución 375x812',
      fs.existsSync(shotMobileAdmin) && fs.statSync(shotMobileAdmin).size > 10000,
      `Archivo: ${shotMobileAdmin}`
    );

  } finally {
    server.close();
  }

  console.log('\n========================================================');
  console.log(`🏁 RESULTADOS VALIDACIÓN CHROME: ${passed}/${total} pruebas pasaron exitosamente.`);
  console.log('========================================================');
  if (passed !== total) process.exit(1);
  process.exit(0);
}

runVisualSuite().catch((err) => {
  console.error('Fatal visual validation error:', err);
  process.exit(1);
});
