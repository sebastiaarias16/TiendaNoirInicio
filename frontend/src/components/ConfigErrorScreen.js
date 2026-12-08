import React from 'react';

const ConfigErrorScreen = ({ error, details }) => {
  return (
    <div
      style={{
        backgroundColor: '#0a0a0a',
        color: '#ffffff',
        minHeight: '100vh',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem',
        boxSizing: 'border-box',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: '640px',
          width: '100%',
          backgroundColor: '#141414',
          border: '1px solid #262626',
          borderRadius: '4px',
          padding: '2.5rem',
          boxSizing: 'border-box',
          textAlign: 'left',
        }}
      >
        <div
          style={{
            fontSize: '0.75rem',
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: '#888888',
            marginBottom: '1rem',
          }}
        >
          NOIR // ESTADO DEL SERVIDOR
        </div>

        <h1
          style={{
            fontSize: '1.5rem',
            fontWeight: '600',
            letterSpacing: '-0.02em',
            margin: '0 0 1rem 0',
            color: '#ffffff',
          }}
        >
          {error || 'Error de Configuración de Conexión'}
        </h1>

        <p
          style={{
            fontSize: '0.95rem',
            lineHeight: '1.6',
            color: '#a0a0a0',
            margin: '0 0 1.5rem 0',
          }}
        >
          La aplicación no puede inicializar la conexión segura con los servicios de backend. Para proteger la integridad de los datos y pagos, la plataforma no utiliza conexiones locales en producción.
        </p>

        {details && (
          <div
            style={{
              backgroundColor: '#050505',
              border: '1px solid #1f1f1f',
              borderRadius: '2px',
              padding: '1rem',
              fontSize: '0.85rem',
              fontFamily: "source-code-pro, Menlo, Monaco, Consolas, 'Courier New', monospace",
              color: '#f87171',
              wordBreak: 'break-word',
              marginBottom: '1.5rem',
            }}
          >
            <strong>Diagnóstico técnico:</strong>
            <div style={{ marginTop: '0.5rem', color: '#e5e5e5' }}>{details}</div>
          </div>
        )}

        <button
          onClick={() => window.location.reload()}
          style={{
            backgroundColor: '#ffffff',
            color: '#000000',
            border: 'none',
            padding: '0.75rem 1.5rem',
            fontSize: '0.85rem',
            fontWeight: '600',
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            cursor: 'pointer',
            borderRadius: '2px',
          }}
        >
          Reintentar conexión
        </button>
      </div>
    </div>
  );
};

export default ConfigErrorScreen;
