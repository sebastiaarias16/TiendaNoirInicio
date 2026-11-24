import React from 'react';
import { Link } from 'react-router-dom';
import { FiArrowLeft, FiMail, FiPhone, FiMapPin, FiClock } from 'react-icons/fi';
import '../styles/privacyPolicy.css';

const PrivacyPolicy = () => {
  return (
    <div className="noir-privacy-page">
      <div className="privacy-container">
        <header className="privacy-header">
          <span className="privacy-label-gold">MARCO LEGAL & HABEAS DATA</span>
          <h1>POLÍTICA DE TRATAMIENTO DE DATOS PERSONALES</h1>
          <p className="privacy-meta-date">
            Última actualización: Noviembre de 2026 &bull; Vigencia: Versión 1.1 &bull; República de Colombia
          </p>
        </header>

        <div className="privacy-content">
          {/* 1. Responsable */}
          <section>
            <h2>1. Identificación del Responsable del Tratamiento</h2>
            <p>
              El responsable del tratamiento de los datos personales recolectados a través de los canales digitales y del programa <strong>NOIR FIRST ACCESS</strong> es:
            </p>
            <div className="privacy-callout-box">
              <p>
                <strong>Responsable:</strong> Sebastián Arias Mulato (Persona Natural)<br />
                <strong>Nombre Comercial:</strong> NOIR<br />
                <FiMapPin style={{ marginRight: '6px', verticalAlign: 'middle', color: '#c6a15b' }} />
                <strong>Dirección de Notificaciones:</strong> Carrera 95a #90-51 sur, Bogotá D.C., Colombia<br />
                <FiMail style={{ marginRight: '6px', verticalAlign: 'middle', color: '#c6a15b' }} />
                <strong>Correo Electrónico Habeas Data:</strong>{' '}
                <a href="mailto:noiroff2025@gmail.com" style={{ color: '#d4af37', textDecoration: 'underline' }}>
                  noiroff2025@gmail.com
                </a><br />
                <FiPhone style={{ marginRight: '6px', verticalAlign: 'middle', color: '#c6a15b' }} />
                <strong>Línea Oficial de Atención / WhatsApp:</strong> +57 312 425 2861<br />
                <FiClock style={{ marginRight: '6px', verticalAlign: 'middle', color: '#c6a15b' }} />
                <strong>Horario de Atención:</strong> Lunes a Viernes de 9:00 a.m. a 6:00 p.m. (Hora de Colombia)
              </p>
            </div>
          </section>

          {/* 2. Marco Normativo */}
          <section>
            <h2>2. Marco Normativo</h2>
            <p>
              La presente Política de Tratamiento de la Información Personal se expide en estricto cumplimiento del Artículo 15 de la Constitución Política de Colombia, la <strong>Ley Estatutaria 1581 de 2012</strong>, el <strong>Decreto Reglamentario 1377 de 2013</strong> (compilado en el Decreto Único Reglamentario 1074 de 2015), la Circular Externa 002 de 2015 de la Superintendencia de Industria y Comercio (SIC) y demás normas que las modifiquen, adicionen o reglamenten.
            </p>
          </section>

          {/* 3. Datos Recolectados y Categorías Excluidas */}
          <section>
            <h2>3. Datos Personales Objeto de Tratamiento</h2>
            <p>
              Para las actividades de reserva y acceso preferencial, se recolectan los siguientes datos de naturaleza general:
            </p>
            <ul>
              <li><strong>Datos de Identificación y Contacto:</strong> Nombre completo, número de teléfono móvil / WhatsApp, ciudad de residencia y correo electrónico (este último suministrado de manera opcional).</li>
              <li><strong>Preferencias Comerciales y de Producto:</strong> Prendas de interés de la cápsula NOIR ORIGEN, selecciones de tallas técnicas por prenda e intención de acceso declarada por el titular.</li>
            </ul>
            <p style={{ marginTop: '10px' }}>
              <strong>Datos Sensibles y de Menores de Edad:</strong> NOIR <strong>no solicita ni trata datos de carácter sensible</strong> (tales como origen racial, orientación política, convicciones religiosas, datos biométricos o de salud), ni datos personales pertenecientes a niñas, niños o adolescentes. La inscripción al programa NOIR FIRST ACCESS está reservada de forma exclusiva a personas mayores de 18 años con plena capacidad jurídica.
            </p>
          </section>

          {/* 4. Finalidades del Tratamiento */}
          <section>
            <h2>4. Finalidades Legítimas del Tratamiento</h2>
            <p>
              Los datos personales suministrados serán tratados exclusivamente para las siguientes finalidades legítimas y proporcionales:
            </p>
            <ul>
              <li>
                <strong>Gestión y Asignación de Plazas VIP:</strong> Inscripción, validación, control de cupos y confirmación de plazas preferenciales en el programa <strong>NOIR FIRST ACCESS</strong> para el lanzamiento de la colección NOIR ORIGEN.
              </li>
              <li>
                <strong>Dimensionamiento Técnico de Confección:</strong> Estimación proyectada de tallas técnicas y volumen de confección previa al lanzamiento para garantizar disponibilidad según la demanda informada.
              </li>
              <li>
                <strong>Soporte y Asesoría Directa:</strong> Atención personalizada de inquietudes relacionadas con características técnicas de las prendas, guía de ajuste, logística de distribución y estados de confirmación.
              </li>
              <li>
                <strong>Comunicaciones Comerciales y Alertas Anticipadas (Finalidad Opcional):</strong> Envío oportuno de notificaciones de apertura de la ventana exclusiva de compra con 48 horas de anticipación frente al público general a través de WhatsApp o correo electrónico, únicamente cuando el titular haya otorgado su autorización expresa para esta finalidad mediante la casilla independiente dispuesta en el formulario.
              </li>
            </ul>
          </section>

          {/* 5. Autorizaciones Diferenciadas */}
          <section>
            <h2>5. Principio de Libertad y Autorizaciones Diferenciadas</h2>
            <p>
              En aplicación de los principios de libertad, consentimiento informado y finalidad consagrados en la ley colombiana:
            </p>
            <ul>
              <li>
                <strong>Autorización de Tratamiento de Datos (Obligatoria):</strong> Es estrictamente requerida para procesar el registro del titular en la base de datos de NOIR FIRST ACCESS, custodiar su información y coordinar su vinculación al programa.
              </li>
              <li>
                <strong>Autorización para Mensajería Comercial / WhatsApp (Opcional):</strong> Es completamente voluntaria, se presenta desmarcada por defecto y en ninguna circunstancia constituye condición necesaria para el registro VIP. El titular puede otorgarla o abstenerse de hacerlo libremente.
              </li>
            </ul>
          </section>

          {/* 6. Derechos del Titular */}
          <section>
            <h2>6. Derechos de los Titulares (Artículo 8 - Ley 1581 de 2012)</h2>
            <p>
              De conformidad con el ordenamiento jurídico colombiano, todo titular de datos personales cuenta con las siguientes facultades:
            </p>
            <ul>
              <li>Conocer, actualizar y rectificar sus datos personales frente al responsable del tratamiento.</li>
              <li>Solicitar prueba de la autorización otorgada para el tratamiento de su información.</li>
              <li>Ser informado por el responsable, previa solicitud, respecto del uso que se le ha dado a sus datos.</li>
              <li>Presentar ante la Superintendencia de Industria y Comercio (SIC) quejas por infracciones a la normatividad vigente, una vez agotado el trámite directo de consulta o reclamo ante el responsable.</li>
              <li>Revocar la autorización concedida y/o solicitar la supresión de sus datos cuando en el tratamiento no se respeten los principios, derechos y garantías constitucionales y legales.</li>
              <li>Acceder en forma gratuita a sus datos personales que hayan sido objeto de tratamiento.</li>
            </ul>
          </section>

          {/* 7. Procedimiento y Términos para el Ejercicio de Derechos */}
          <section>
            <h2>7. Procedimiento para el Ejercicio de Derechos (Consultas y Reclamos)</h2>
            <p>
              Los titulares o sus causahabientes podrán ejercer sus derechos de conocimiento, actualización, rectificación y supresión mediante solicitud dirigida a cualquiera de los siguientes canales oficiales:
            </p>
            <ul>
              <li><strong>Correo Electrónico:</strong> <a href="mailto:noiroff2025@gmail.com" style={{ color: '#d4af37' }}>noiroff2025@gmail.com</a></li>
              <li><strong>Mensajería WhatsApp:</strong> +57 312 425 2861</li>
              <li><strong>Correspondencia Física:</strong> Carrera 95a #90-51 sur, Bogotá D.C., Colombia</li>
            </ul>
            <p>
              La solicitud debe incluir: (i) nombre completo del titular, (ii) número de teléfono celular registrado, (iii) descripción clara y precisa de los hechos y la solicitud concreta (consulta, corrección, actualización o supresión), y (iv) datos de contacto para remitir la respuesta.
            </p>
            <div className="privacy-callout-box" style={{ marginTop: '12px' }}>
              <p>
                <strong>Términos Legales de Atención:</strong><br />
                &bull; <strong>Consultas:</strong> Serán atendidas en un término máximo de diez (10) días hábiles contados a partir de la fecha de su recibo. Si no fuere posible atenderla dentro de dicho término, se informará al interesado antes de su vencimiento expresando los motivos de la demora y señalando la fecha en que se atenderá, la cual no superará los cinco (5) días hábiles siguientes al vencimiento del primer término.<br /><br />
                &bull; <strong>Reclamos (Corrección, Actualización o Supresión):</strong> Serán resueltos en un término máximo de quince (15) días hábiles contados a partir del día siguiente a su recepción. Si el reclamo resulta incompleto, se requerirá al peticionario dentro de los cinco (5) días siguientes para que subsane las fallas; transcurridos dos (2) meses sin respuesta, se entenderá que ha desistido. En caso de imposibilidad para resolver en el término inicial, se informará al interesado señalando los motivos y la fecha de resolución, la cual no superará los ocho (8) días hábiles siguientes al vencimiento inicial.
              </p>
            </div>
          </section>

          {/* 8. Medidas de Seguridad y Custodia */}
          <section>
            <h2>8. Medidas de Seguridad y Custodia de la Información</h2>
            <p>
              El responsable adopta medidas de índole técnica, humana y administrativa orientadas a resguardar la seguridad de la información personal almacenada y prevenir su adulteración, pérdida, consulta, uso o acceso no autorizado o fraudulento:
            </p>
            <ul>
              <li><strong>Cifrado en Tránsito:</strong> Comunicación protegida mediante protocolo criptográfico TLS/HTTPS en todas las interacciones entre el navegador y los servidores.</li>
              <li><strong>Control de Acceso Restringido:</strong> Autenticación centralizada mediante tokens criptográficos JWT y validación estricta de credenciales de usuario con rol administrativo para la consulta interna de registros.</li>
              <li><strong>Protección de Base de Datos:</strong> Almacenamiento en entornos con listas de control de acceso por IP, credenciales aisladas y políticas de mínimo privilegio.</li>
              <li><strong>Deduplicación y Trazabilidad:</strong> Normalización canónica de números telefónicos para evitar inconsistencias y registro de estampas de tiempo de consentimiento (consentTimestamp y consentVersion).</li>
            </ul>
          </section>

          {/* 9. Proveedores Tecnológicos y Transmisión de Datos */}
          <section>
            <h2>9. Servicios Tecnológicos y Transmisión Internacional de Información</h2>
            <p>
              Para garantizar la operación, estabilidad y disponibilidad continua de la infraestructura digital, NOIR hace uso de servicios provistos por plataformas tecnológicas especializadas que actúan en calidad de encargados o proveedores de infraestructura de nube (tales como MongoDB Inc. / MongoDB Atlas para la custodia de la base de datos, Vercel Inc. / Render Services Inc. para el alojamiento y cómputo de la plataforma web, y Meta Platforms Inc. / WhatsApp para la canalización de mensajería directa).
            </p>
            <p>
              Dichos proveedores implementan rigurosos estándares internacionales de seguridad física, lógica y jurídica. La transmisión técnica que derive de la arquitectura informática se realiza con sujeción a las finalidades legítimas aquí descritas y bajo resguardo de confidencialidad.
            </p>
          </section>

          {/* 10. Prohibición de Venta y No Cesión */}
          <section>
            <h2>10. Prohibición de Comercialización y Cesión a Terceros</h2>
            <p>
              Los datos personales recolectados forman parte exclusiva del entorno operativo de NOIR. <strong>NOIR no vende, comercializa, alquila ni cede bajo ningún título</strong> la información de sus usuarios a terceros para fines de prospección comercial, publicidad ajena o monetización de bases de datos.
            </p>
          </section>

          {/* 11. Período de Conservación y Supresión */}
          <section>
            <h2>11. Período de Conservación y Criterios de Supresión</h2>
            <p>
              Los datos personales se conservarán mientras subsista la relación originada en el programa NOIR FIRST ACCESS, durante el desarrollo de la fase de preventa y distribución de la cápsula NOIR ORIGEN, y durante el tiempo necesario para atender obligaciones legales o contractuales.
            </p>
            <p>
              Agotada la finalidad del tratamiento o en caso de que el titular solicite válidamente la revocación de su consentimiento o la supresión de sus datos (y no subsista un deber legal o contractual de permanencia), la información será eliminada de forma segura o anonimizada.
            </p>
          </section>

          {/* 12. Modificaciones y Versiones */}
          <section>
            <h2>12. Modificaciones a la Presente Política</h2>
            <p>
              Cualquier cambio sustancial o actualización relevante en el contenido o en las finalidades del tratamiento será publicado a través de este mismo medio y comunicado a los titulares registrados con anterioridad a la entrada en vigencia de las nuevas disposiciones.
            </p>
          </section>

          {/* 13. Entrada en Vigencia */}
          <section>
            <h2>13. Fecha de Entrada en Vigencia</h2>
            <p>
              La presente Política de Tratamiento de Datos Personales rige a partir del <strong>20 de noviembre de 2026</strong> bajo la versión identificada como <strong>Versión 1.1</strong>.
            </p>
          </section>
        </div>

        <div style={{ textAlign: 'center', marginTop: '30px' }}>
          <Link to="/first-access" className="privacy-back-btn">
            <FiArrowLeft size={16} />
            <span>VOLVER A FIRST ACCESS</span>
          </Link>
        </div>
      </div>
    </div>
  );
};

export default PrivacyPolicy;
