// client/src/utils/errorHelpers.js

const STATUS_COPY = {
  400: { title: 'Data Tidak Valid (400)', variant: 'warning', fallback: 'Periksa kembali isian formulir, jumlah berkas, atau format tautan Anda.' },
  401: { title: 'Sesi Berakhir (401)', variant: 'warning', fallback: 'Sesi login Anda telah habis. Silakan login kembali.' },
  403: { title: 'Akses Ditolak (403)', variant: 'danger', fallback: 'Anda tidak memiliki izin untuk melakukan tindakan ini.' },
  404: { title: 'Data Tidak Ditemukan (404)', variant: 'warning', fallback: 'Tugas, berkas, atau pengumpulan yang diminta tidak ditemukan.' },
  413: { title: 'Ukuran / Kuota Terlampaui (413)', variant: 'danger', fallback: 'Ukuran berkas terlalu besar (maks 10 MB/berkas, 25 MB/pengumpulan) atau kuota akun 100 MB Anda penuh.' },
  415: { title: 'Format Tidak Didukung (415)', variant: 'danger', fallback: 'Format berkas ditolak demi keamanan atau isi berkas tidak cocok dengan ekstensinya.' },
  429: { title: 'Terlalu Banyak Percobaan (429)', variant: 'warning', fallback: 'Batas unggahan sementara tercapai (maks 10 unggahan per 15 menit). Tunggu beberapa saat.' },
  507: { title: 'Penyimpanan Server Penuh (507)', variant: 'danger', fallback: 'Kapasitas penyimpanan server telah penuh. Hubungi Administrator.' },
};

/**
 * Memetakan error Axios/HTTP ke pesan spesifik yang mudah dipahami pengguna.
 * @returns {{ status: number|null, title: string, message: string, variant: 'danger'|'warning' }}
 */
export const mapApiError = (err, fallbackMessage = 'Terjadi kesalahan. Silakan coba lagi.') => {
  if (!err?.response) {
    return {
      status: null,
      title: 'Koneksi Bermasalah',
      message: 'Tidak dapat terhubung ke server. Periksa koneksi internet atau pastikan server backend berjalan.',
      variant: 'danger',
    };
  }

  const { status, data } = err.response;
  const serverMessage = typeof data?.message === 'string' ? data.message.trim() : '';
  const copy = STATUS_COPY[status];

  if (copy) {
    return { status, title: copy.title, message: serverMessage || copy.fallback, variant: copy.variant };
  }

  return {
    status,
    title: status >= 500 ? `Kesalahan Server (${status})` : 'Gagal Memproses Permintaan',
    message: serverMessage || fallbackMessage,
    variant: 'danger',
  };
};

/**
 * Untuk request dengan responseType 'blob', body error JSON ikut menjadi Blob.
 * Helper ini membaca pesan servernya lalu memetakannya seperti mapApiError.
 */
export const mapBlobApiError = async (err, fallbackMessage) => {
  const data = err?.response?.data;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text());
      return mapApiError({ response: { ...err.response, data: parsed } }, fallbackMessage);
    } catch {
      // Body bukan JSON, gunakan pemetaan status saja
    }
    return mapApiError({ response: { ...err.response, data: null } }, fallbackMessage);
  }
  return mapApiError(err, fallbackMessage);
};

/** Format ukuran bytes menjadi string mudah dibaca (KB/MB). */
export const formatBytes = (bytes = 0) => {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${parseFloat((bytes / Math.pow(1024, i)).toFixed(2))} ${units[i]}`;
};

/** Konversi teks polos lama (dengan newline) ke paragraf HTML aman untuk dimuat ke editor. */
export const plainTextToEditorHtml = (text = '') => {
  if (!text) return '';
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return escaped
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`)
    .join('');
};

/** Label singkat tipe berkas untuk chip (PDF, IMG, ZIP, DOC, ...). */
export const getFileTypeLabel = (filename = '') => {
  const ext = filename.toLowerCase().split('.').pop();
  if (ext === 'pdf') return 'PDF';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 'IMG';
  if (ext === 'zip') return 'ZIP';
  if (['doc', 'docx'].includes(ext)) return 'DOC';
  if (['ppt', 'pptx'].includes(ext)) return 'PPT';
  if (['xls', 'xlsx', 'csv'].includes(ext)) return 'XLS';
  if (['txt', 'md'].includes(ext)) return 'TXT';
  return 'CODE';
};

/** Mengambil daftar berkas pengumpulan (multi-file `files[]` dengan fallback field lama `file`). */
export const getSubmissionFiles = (submission) => {
  if (Array.isArray(submission?.files) && submission.files.length > 0) return submission.files;
  return submission?.file?.filename ? [submission.file] : [];
};
