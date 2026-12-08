import { downloadInvoicePdf } from './api';

describe('downloadInvoicePdf (Descarga autenticada como Blob sin rutas públicas)', () => {
  const originalFetch = global.fetch;
  const originalCreateObjectURL = window.URL.createObjectURL;
  const originalRevokeObjectURL = window.URL.revokeObjectURL;

  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    sessionStorage.clear();
    window.URL.createObjectURL = jest.fn(() => 'blob:http://localhost:3000/mock-invoice-blob');
    window.URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
    window.URL.createObjectURL = originalCreateObjectURL;
    window.URL.revokeObjectURL = originalRevokeObjectURL;
    jest.restoreAllMocks();
  });

  test('descarga factura de invitado enviando X-Guest-Token en cabecera, usa Blob y revoca la URL temporal', async () => {
    const guestTok = 'a'.repeat(64);
    sessionStorage.setItem('noir_guest_token', guestTok);

    const mockPdfBlob = new Blob(['%PDF-1.4 mock'], { type: 'application/pdf' });
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          message: 'Factura generada',
          downloadEndpoint: '/api/invoice/download/6745a999c3d4e5f601234901',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: (name) =>
            name.toLowerCase() === 'content-disposition'
              ? 'attachment; filename="factura-NOIR-2026-000001.pdf"'
              : 'application/pdf',
        },
        blob: async () => mockPdfBlob,
      });
    global.fetch = fetchMock;

    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const result = await downloadInvoicePdf('6745a999c3d4e5f601234901');

    expect(result.filename).toBe('factura-NOIR-2026-000001.pdf');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Verificar URLs y cabeceras (sin token en URL y sin rutas estáticas /invoices/)
    const [genUrl, genOpts] = fetchMock.mock.calls[0];
    const [dlUrl, dlOpts] = fetchMock.mock.calls[1];
    expect(genUrl).toContain('/api/invoice/generate-invoice/6745a999c3d4e5f601234901');
    expect(dlUrl).toContain('/api/invoice/download/6745a999c3d4e5f601234901');
    expect(genUrl).not.toContain('?token=');
    expect(dlUrl).not.toContain('?token=');
    expect(dlUrl).not.toContain('/invoices/factura-');
    expect(genOpts.headers['X-Guest-Token']).toBe(guestTok);
    expect(dlOpts.headers['X-Guest-Token']).toBe(guestTok);

    expect(window.URL.createObjectURL).toHaveBeenCalledWith(mockPdfBlob);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Confirmar revocación de la URL temporal del Blob
    jest.advanceTimersByTime(1000);
    expect(window.URL.revokeObjectURL).toHaveBeenCalledWith(
      'blob:http://localhost:3000/mock-invoice-blob'
    );
  });

  test('descarga factura de usuario registrado enviando Bearer JWT en cabecera', async () => {
    localStorage.setItem('token', 'jwt_owner_test_token');

    const mockPdfBlob = new Blob(['%PDF-1.4 user'], { type: 'application/pdf' });
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ message: 'ok' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'attachment; filename="factura-NOIR-USER.pdf"' },
        blob: async () => mockPdfBlob,
      });
    global.fetch = fetchMock;
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await downloadInvoicePdf('6745a999c3d4e5f601234902');

    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer jwt_owner_test_token');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer jwt_owner_test_token');
  });

  test('lanza error controlado si el servidor deniega la descarga (403/404) sin crear Blob URL', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ error: 'Credencial de invitado inválida.' }),
    });

    await expect(downloadInvoicePdf('6745a999c3d4e5f601234903')).rejects.toThrow(
      'Credencial de invitado inválida.'
    );
    expect(window.URL.createObjectURL).not.toHaveBeenCalled();
  });
});
