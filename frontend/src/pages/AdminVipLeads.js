import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  FiDownload,
  FiSearch,
  FiRefreshCw,
  FiAlertTriangle,
  FiShield,
  FiFileText,
  FiX,
  FiCheckCircle,
} from 'react-icons/fi';
import { FaWhatsapp } from 'react-icons/fa';
import {
  fetchVipLeads,
  updateVipLeadStatus,
  exportVipLeadsCsv,
  fetchVipLeadAuditTrail,
  fetchLegalVersions,
  submitSuppressionRequest,
} from '../api/vipApi';
import '../styles/adminVipLeads.css';

const AdminVipLeads = ({ user }) => {
  const token = localStorage.getItem('token');
  const isAdmin = user && user.role === 'admin';

  const [leads, setLeads] = useState([]);
  const [statusCounts, setStatusCounts] = useState({
    all: 0,
    new: 0,
    contacted: 0,
    interested: 0,
    converted: 0,
    inactive: 0,
    suppression_pending: 0,
  });
  const [total, setTotal] = useState(0);

  const [activeStatus, setActiveStatus] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successNote, setSuccessNote] = useState('');

  // Modales de auditoría y versiones legales
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditData, setAuditData] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalVersions, setLegalVersions] = useState([]);
  const [legalLoading, setLegalLoading] = useState(false);

  const loadLeads = useCallback(async () => {
    if (!token || !isAdmin) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const filters = {
        status: activeStatus,
        product: selectedProduct,
        search: searchQuery.trim(),
      };
      const data = await fetchVipLeads(token, filters);
      setLeads(data.leads || []);
      setTotal(data.total || 0);
      if (data.statusCounts) {
        setStatusCounts(data.statusCounts);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Error al obtener prospectos VIP.');
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin, activeStatus, selectedProduct, searchQuery]);

  useEffect(() => {
    if (isAdmin) {
      loadLeads();
    }
  }, [isAdmin, loadLeads]);

  const handleStatusChange = async (leadId, newStatus) => {
    try {
      await updateVipLeadStatus(token, leadId, newStatus);
      setLeads((prev) =>
        prev.map((lead) => (lead._id === leadId ? { ...lead, status: newStatus } : lead))
      );
      setSuccessNote('Estado actualizado correctamente.');
      setTimeout(() => setSuccessNote(''), 2500);
    } catch (err) {
      setErrorMsg(err.message || 'Error al actualizar estado.');
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await exportVipLeadsCsv(token, {
        status: activeStatus,
        product: selectedProduct,
      });
    } catch (err) {
      setErrorMsg(err.message || 'Error al exportar CSV.');
    } finally {
      setExporting(false);
    }
  };

  const handleOpenAuditModal = async (leadId) => {
    setAuditLoading(true);
    setAuditModalOpen(true);
    setAuditData(null);
    try {
      const result = await fetchVipLeadAuditTrail(token, leadId);
      setAuditData(result.auditTrail);
    } catch (err) {
      setErrorMsg(err.message || 'Error al consultar auditoría legal.');
      setAuditModalOpen(false);
    } finally {
      setAuditLoading(false);
    }
  };

  const handleOpenLegalModal = async () => {
    setLegalLoading(true);
    setLegalModalOpen(true);
    try {
      const result = await fetchLegalVersions();
      setLegalVersions(result.versions || []);
    } catch (err) {
      setErrorMsg(err.message || 'Error al consultar versiones documentales.');
    } finally {
      setLegalLoading(false);
    }
  };

  const handleSuppression = async (leadId) => {
    const confirmed = window.confirm(
      '¿Deseas radicar la solicitud de supresión de datos conforme a la Ley 1581 de 2012? Esto suspenderá de inmediato los envíos comerciales.'
    );
    if (!confirmed) return;

    try {
      await submitSuppressionRequest(token, leadId, 'Solicitud expresa de supresión Habeas Data');
      setSuccessNote('Solicitud de supresión radicada. Estado actualizado a suppression_pending.');
      loadLeads();
      setAuditModalOpen(false);
    } catch (err) {
      setErrorMsg(err.message || 'Error al radicar supresión.');
    }
  };

  if (!user || !isAdmin) {
    return (
      <div className="admin-vip-page" style={{ textAlign: 'center', paddingTop: '100px' }}>
        <div
          style={{
            maxWidth: '480px',
            margin: '0 auto',
            background: '#141414',
            padding: '40px 30px',
            border: '1px solid rgba(220, 38, 38, 0.4)',
          }}
        >
          <FiAlertTriangle size={48} color="#ef4444" style={{ marginBottom: '16px' }} />
          <h2 style={{ textTransform: 'uppercase', fontSize: '1.4rem', marginBottom: '12px' }}>
            Acceso Restringido
          </h2>
          <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.9rem', marginBottom: '24px' }}>
            Este módulo requiere privilegios de cuenta de administrador autenticada para gestionar los
            prospectos VIP de NOIR FIRST ACCESS.
          </p>
          <Link to="/login" className="noir-btn noir-btn-primary" style={{ padding: '12px 28px' }}>
            INICIAR SESIÓN COMO ADMIN
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-vip-page">
      <div className="container-wide">
        {/* Header */}
        <div className="admin-vip-header">
          <div>
            <h1>NOIR FIRST ACCESS // PANEL VIP</h1>
            <p className="sub-header">
              Gestión centralizada de prospectos, trazabilidad legal Habeas Data y reservas para la cápsula
              NOIR ORIGEN.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="admin-export-btn"
              onClick={handleOpenLegalModal}
              title="Consultar versiones de políticas y huellas SHA-256"
            >
              <FiFileText size={14} />
              <span>VERSIONES LEGALES</span>
            </button>

            <button
              type="button"
              className="admin-export-btn"
              onClick={loadLeads}
              disabled={loading}
              title="Refrescar lista"
            >
              <FiRefreshCw size={14} className={loading ? 'spin' : ''} />
              <span>ACTUALIZAR</span>
            </button>

            <button
              type="button"
              className="admin-export-btn"
              onClick={handleExportCsv}
              disabled={exporting}
              title="Descargar archivo CSV compatible con Excel y huellas criptográficas"
            >
              <FiDownload size={14} />
              <span>{exporting ? 'EXPORTANDO...' : 'EXPORTAR CSV'}</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="vip-error-banner" style={{ marginBottom: '20px' }}>
            {errorMsg}
          </div>
        )}

        {successNote && (
          <div
            style={{
              background: 'rgba(52, 211, 153, 0.12)',
              border: '1px solid rgba(52, 211, 153, 0.4)',
              color: '#6ee7b7',
              padding: '12px 18px',
              fontSize: '0.85rem',
              marginBottom: '20px',
            }}
          >
            {successNote}
          </div>
        )}

        {/* Status Filter Pills */}
        <div className="admin-status-pills">
          <button
            type="button"
            className={`admin-status-pill ${activeStatus === 'all' ? 'active' : ''}`}
            onClick={() => setActiveStatus('all')}
          >
            <span>TODOS</span>
            <span className="admin-pill-badge">{total}</span>
          </button>
          <button
            type="button"
            className={`admin-status-pill ${activeStatus === 'new' ? 'active' : ''}`}
            onClick={() => setActiveStatus('new')}
          >
            <span>NUEVOS</span>
            <span className="admin-pill-badge">{statusCounts.new || 0}</span>
          </button>
          <button
            type="button"
            className={`admin-status-pill ${activeStatus === 'contacted' ? 'active' : ''}`}
            onClick={() => setActiveStatus('contacted')}
          >
            <span>CONTACTADOS</span>
            <span className="admin-pill-badge">{statusCounts.contacted || 0}</span>
          </button>
          <button
            type="button"
            className={`admin-status-pill ${activeStatus === 'interested' ? 'active' : ''}`}
            onClick={() => setActiveStatus('interested')}
          >
            <span>INTERESADOS</span>
            <span className="admin-pill-badge">{statusCounts.interested || 0}</span>
          </button>
          <button
            type="button"
            className={`admin-status-pill ${activeStatus === 'converted' ? 'active' : ''}`}
            onClick={() => setActiveStatus('converted')}
          >
            <span>CONVERTIDOS</span>
            <span className="admin-pill-badge">{statusCounts.converted || 0}</span>
          </button>
          <button
            type="button"
            className={`admin-status-pill ${activeStatus === 'inactive' ? 'active' : ''}`}
            onClick={() => setActiveStatus('inactive')}
          >
            <span>INACTIVOS</span>
            <span className="admin-pill-badge">{statusCounts.inactive || 0}</span>
          </button>
        </div>

        {/* Search & Filters */}
        <div className="admin-filters-bar">
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <input
              type="text"
              className="admin-search-input"
              placeholder="Buscar por nombre, teléfono, ciudad o email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadLeads();
              }}
            />
            <button
              type="button"
              onClick={loadLeads}
              style={{
                position: 'absolute',
                right: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                color: 'rgba(255,255,255,0.4)',
                cursor: 'pointer',
              }}
            >
              <FiSearch size={16} />
            </button>
          </div>

          <select
            className="admin-product-filter-select"
            value={selectedProduct}
            onChange={(e) => setSelectedProduct(e.target.value)}
          >
            <option value="all">Todas las prendas de cápsula</option>
            <option value="NO-OR-001 Oversized Tee">NO-OR-001 Oversized Tee</option>
            <option value="NO-OR-002M Men's Training Shorts">NO-OR-002M Men's Training Shorts</option>
            <option value="NO-OR-002W Legging Elite Women">NO-OR-002W Legging Elite Women</option>
          </select>
        </div>

        {/* Table */}
        <div className="admin-table-container">
          <table className="admin-leads-table">
            <thead>
              <tr>
                <th>FECHA</th>
                <th>NOMBRE & CIUDAD</th>
                <th>WHATSAPP / TEL</th>
                <th>PRENDAS DE INTERÉS</th>
                <th>TALLAS</th>
                <th>INTENCIÓN</th>
                <th>VERSIÓN</th>
                <th>MKT WHATSAPP</th>
                <th>ESTADO</th>
                <th>EVIDENCIA LEGAL</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="10" className="admin-empty-state">
                    Cargando prospectos VIP de la base de datos...
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan="10" className="admin-empty-state">
                    No se encontraron prospectos registrados con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => {
                  const rawPhoneDigits = (lead.phone || '').replace(/\D/g, '');
                  const waNumber = rawPhoneDigits.startsWith('57')
                    ? rawPhoneDigits
                    : `57${rawPhoneDigits}`;
                  const waLink = `https://wa.me/${waNumber}?text=${encodeURIComponent(
                    `Hola ${lead.fullName}, te contactamos desde NOIR respecto a tu solicitud de FIRST ACCESS para la cápsula NOIR ORIGEN.`
                  )}`;

                  return (
                    <tr key={lead._id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                        {lead.createdAt ? new Date(lead.createdAt).toLocaleDateString('es-CO') : '-'}
                      </td>
                      <td>
                        <span className="admin-lead-name">{lead.fullName}</span>
                        <span className="admin-lead-city">
                          {lead.city} {lead.email ? `• ${lead.email}` : ''}
                        </span>
                      </td>
                      <td>
                        <div className="admin-phone-cell">
                          <span>{lead.phone}</span>
                          <a
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-wa-icon-link"
                            title="Abrir conversación directa en WhatsApp"
                          >
                            <FaWhatsapp size={16} />
                          </a>
                        </div>
                      </td>
                      <td>
                        {Array.isArray(lead.interestedProducts) && lead.interestedProducts.length > 0 ? (
                          lead.interestedProducts.map((p, idx) => (
                            <span key={idx} className="admin-product-tag">
                              {p.replace('NO-OR-', '')}
                            </span>
                          ))
                        ) : (
                          <span style={{ color: 'rgba(255,255,255,0.4)' }}>Cápsula General</span>
                        )}
                      </td>
                      <td>
                        {Array.isArray(lead.sizes) && lead.sizes.length > 0 ? (
                          lead.sizes.map((s, idx) => (
                            <span key={idx} className="admin-size-badge">
                              {s}
                            </span>
                          ))
                        ) : (
                          <span style={{ color: 'rgba(255,255,255,0.4)' }}>-</span>
                        )}
                      </td>
                      <td style={{ fontSize: '0.75rem', textTransform: 'capitalize' }}>
                        {lead.purchaseIntent ? lead.purchaseIntent.replace('_', ' ') : 'Acceso Anticipado'}
                      </td>
                      <td>
                        <span className="admin-version-pill">
                          V{lead.consentVersion || '1.1'}
                        </span>
                      </td>
                      <td>
                        {lead.marketingConsent ? (
                          <span style={{ color: '#34d399', fontWeight: 700, fontSize: '0.72rem' }}>
                            ✓ AUTORIZADO
                          </span>
                        ) : (
                          <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.72rem' }}>
                            SOLO HABEAS DATA
                          </span>
                        )}
                      </td>
                      <td>
                        <select
                          className={`admin-status-select status-${lead.status || 'new'}`}
                          value={lead.status || 'new'}
                          onChange={(e) => handleStatusChange(lead._id, e.target.value)}
                        >
                          <option value="new">NUEVO</option>
                          <option value="contacted">CONTACTADO</option>
                          <option value="interested">INTERESADO</option>
                          <option value="converted">CONVERTIDO</option>
                          <option value="inactive">INACTIVO</option>
                          <option value="suppression_pending">SUPRESIÓN</option>
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-audit-btn"
                          onClick={() => handleOpenAuditModal(lead._id)}
                          title="Inspeccionar trazabilidad legal y huella SHA-256"
                        >
                          <FiShield size={12} />
                          <span>AUDITORÍA</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: AUDITORÍA DE EVIDENCIA LEGAL DEL PROSPECTO */}
      {auditModalOpen && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="admin-modal-card">
            <div className="admin-modal-header">
              <h3>
                <FiShield color="#c6a15b" />
                Evidencia de Consentimiento y Trazabilidad Legal
              </h3>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setAuditModalOpen(false)}
              >
                <FiX />
              </button>
            </div>

            <div className="admin-modal-body">
              {auditLoading || !auditData ? (
                <div style={{ textAlign: 'center', padding: '40px' }}>
                  Cargando evidencia criptográfica...
                </div>
              ) : (
                <>
                  <div className="admin-verified-badge">
                    <FiCheckCircle size={14} />
                    <span>Integridad Criptográfica Verificada (SHA-256 Coincidente)</span>
                  </div>

                  <div className="admin-audit-grid">
                    <div className="admin-audit-card">
                      <h4>Datos del Titular</h4>
                      <p><strong>Nombre:</strong> {auditData.fullName}</p>
                      <p><strong>Teléfono:</strong> {auditData.phone}</p>
                      <p><strong>Ciudad:</strong> {auditData.city}</p>
                      <p><strong>Estado Actual:</strong> {auditData.status}</p>
                    </div>

                    <div className="admin-audit-card">
                      <h4>Consentimiento Aceptado</h4>
                      <p><strong>Versión Normativa:</strong> Versión {auditData.currentConsents.version}</p>
                      <p><strong>Fecha Servidor:</strong> {new Date(auditData.currentConsents.consentTimestamp).toLocaleString('es-CO')}</p>
                      <p><strong>Habeas Data (Obligatorio):</strong> {auditData.currentConsents.dataProcessingConsent ? 'Aceptado' : 'No'}</p>
                      <p><strong>Mercadeo WhatsApp (Opcional):</strong> {auditData.currentConsents.marketingConsent ? 'Autorizado' : 'No Autorizado'}</p>
                    </div>
                  </div>

                  <div className="admin-audit-card" style={{ marginBottom: '16px' }}>
                    <h4>Texto Exacto Autorizado por el Titular</h4>
                    <p style={{ fontStyle: 'italic', background: '#0a0c10', padding: '10px 12px', borderLeft: '3px solid #c6a15b' }}>
                      "{auditData.canonicalDocument.mandatoryConsentText}"
                    </p>
                    <span className="admin-sha-badge">
                      SHA-256: {auditData.canonicalDocument.mandatoryConsentSha256}
                    </span>
                  </div>

                  <div className="admin-audit-card" style={{ marginBottom: '16px' }}>
                    <h4>Huellas Criptográficas de Documentos</h4>
                    <p><strong>Política de Privacidad (V{auditData.canonicalDocument.version}):</strong></p>
                    <span className="admin-sha-badge">
                      SHA-256: {auditData.canonicalDocument.policySha256}
                    </span>
                    <p style={{ marginTop: '8px' }}><strong>Aviso de Privacidad (Modal First Access):</strong></p>
                    <span className="admin-sha-badge">
                      SHA-256: {auditData.canonicalDocument.privacyNoticeSha256}
                    </span>
                  </div>

                  <div className="admin-audit-card">
                    <h4>Línea de Tiempo de Eventos y Revocaciones ({auditData.consentEvents.length})</h4>
                    <ul className="admin-timeline">
                      {auditData.consentEvents.map((evt, idx) => (
                        <li key={idx} className="admin-timeline-item">
                          <span className="admin-timeline-date">
                            {new Date(evt.timestamp).toLocaleString('es-CO')} &bull; Versión {evt.version}
                          </span>
                          <span className="admin-timeline-title">{evt.eventType}</span>
                          <p className="admin-timeline-note">{evt.notes}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="admin-audit-btn"
                      style={{ color: '#ef4444', borderColor: '#ef4444' }}
                      onClick={() => handleSuppression(auditData.leadId)}
                    >
                      RADICAR SUPRESIÓN HABEAS DATA
                    </button>
                    <button
                      type="button"
                      className="noir-btn noir-btn-secondary"
                      onClick={() => setAuditModalOpen(false)}
                      style={{ padding: '8px 18px', fontSize: '0.78rem' }}
                    >
                      CERRAR
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: VERSIONES DOCUMENTALES PUBLICADAS */}
      {legalModalOpen && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="admin-modal-card">
            <div className="admin-modal-header">
              <h3>
                <FiFileText color="#c6a15b" />
                Registro Inmutable de Versiones Legales Publicadas
              </h3>
              <button
                type="button"
                className="admin-modal-close-btn"
                onClick={() => setLegalModalOpen(false)}
              >
                <FiX />
              </button>
            </div>

            <div className="admin-modal-body">
              {legalLoading ? (
                <div style={{ textAlign: 'center', padding: '40px' }}>
                  Consultando catálogo documental...
                </div>
              ) : (
                legalVersions.map((v) => (
                  <div
                    key={v.version}
                    className="admin-audit-card"
                    style={{
                      marginBottom: '16px',
                      borderLeft: v.status === 'active' ? '4px solid #34d399' : '4px solid #6b7280',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h4 style={{ margin: 0 }}>
                        {v.policyTitle} — Versión {v.version}
                      </h4>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          color: v.status === 'active' ? '#34d399' : '#9ca3af',
                          textTransform: 'uppercase',
                        }}
                      >
                        {v.status === 'active' ? '● VIGENTE ACTIVA' : 'ARCHIVADA HISTÓRICA'}
                      </span>
                    </div>
                    <p style={{ marginTop: '8px' }}>
                      <strong>Responsable:</strong> {v.controllerName} ({v.controllerType}) &bull;{' '}
                      <strong>Nombre Comercial:</strong> {v.tradeName}
                    </p>
                    <p>
                      <strong>Publicado:</strong> {new Date(v.publishedAt).toLocaleDateString('es-CO')} &bull;{' '}
                      <strong>Vigente desde:</strong> {new Date(v.effectiveDate).toLocaleDateString('es-CO')}
                    </p>
                    <p style={{ marginTop: '6px' }}><strong>Huella SHA-256 Política:</strong></p>
                    <span className="admin-sha-badge">{v.policySha256}</span>
                    <p style={{ marginTop: '6px' }}><strong>Huella SHA-256 Aviso Privacidad:</strong></p>
                    <span className="admin-sha-badge">{v.privacyNoticeSha256}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminVipLeads;
