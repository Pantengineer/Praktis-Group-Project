// client/src/utils/fileViewer.js
import api from './api';
import { mapBlobApiError } from './errorHelpers';

// Tipe yang aman dipratinjau langsung di tab browser
const INLINE_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain'];

/**
 * Mengambil berkas terproteksi (cookie/JWT) sebagai Blob lalu membukanya:
 * - PDF/gambar/TXT -> tab baru (pratinjau)
 * - Selain itu (ZIP, DOCX, kode, dll.) -> diunduh dengan nama aslinya
 *
 * Tab dibuka sinkron sebelum request agar tidak diblokir popup blocker.
 * @returns {Promise<{ ok: true } | { ok: false, title: string, message: string }>}
 */
export const openProtectedFile = async (endpoint, filename = 'berkas') => {
  const previewWindow = window.open('', '_blank');

  try {
    const res = await api.get(endpoint, { responseType: 'blob' });
    const contentType = (res.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();
    const blob = new Blob([res.data], { type: contentType });
    const url = window.URL.createObjectURL(blob);

    if (INLINE_MIME_TYPES.includes(contentType) && previewWindow) {
      previewWindow.location.href = url;
    } else {
      if (previewWindow) previewWindow.close();
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }

    // Beri waktu tab/unduhan membaca blob sebelum URL dilepas
    setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
    return { ok: true };
  } catch (err) {
    if (previewWindow) previewWindow.close();
    const { title, message } = await mapBlobApiError(err, 'Gagal membuka berkas. Silakan coba lagi.');
    return { ok: false, title, message };
  }
};
