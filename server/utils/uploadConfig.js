// server/utils/uploadConfig.js
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const MAX_SUBMISSION_FILES = 5;
export const MAX_SUBMISSION_TOTAL_BYTES = 25 * 1024 * 1024; // 25 MB per pengumpulan
export const MAX_EXTERNAL_LINKS = 5;
export const MAX_URL_LENGTH = 2048;

export const SERVER_ROOT = path.resolve(path.join(import.meta.dirname, '..'));
export const UPLOADS_ROOT = path.join(SERVER_ROOT, 'uploads');

// Ekstensi berbahaya yang WAJIB ditolak keras (HTTP 415)
export const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.msi', '.dll', '.com', '.bat', '.cmd', '.sh', '.bash', '.zsh',
  '.ps1', '.vbs', '.vbe', '.wsf', '.jar', '.bin', '.elf', '.app', '.dmg',
  '.apk', '.ipa', '.php', '.phtml', '.php5', '.asp', '.aspx', '.jsp',
  '.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx', '.html', '.htm', '.xhtml',
  '.svg', '.svgz', '.hta', '.scr', '.pif',
]);

// Ekstensi biner yang diverifikasi lewat magic bytes (file-type@16)
export const BINARY_EXTENSION_MIME_MAP = {
  '.pdf': ['application/pdf'],
  '.doc': ['application/msword', 'application/x-cfb'],
  '.docx': [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'application/x-zip',
  ],
  '.ppt': ['application/vnd.ms-powerpoint', 'application/x-cfb'],
  '.pptx': [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
    'application/x-zip',
  ],
  '.xls': ['application/vnd.ms-excel', 'application/x-cfb'],
  '.xlsx': [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'application/x-zip',
  ],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.zip': ['application/zip', 'application/x-zip', 'application/x-zip-compressed'],
  // Dipertahankan agar unggahan materi .rar lama tetap didukung
  '.rar': ['application/x-rar-compressed', 'application/vnd.rar'],
};

// Ekstensi berbasis teks/kode aman (tidak punya magic bytes biner)
export const TEXT_SAFE_EXTENSIONS = new Set([
  '.txt', '.md', '.csv', '.json', '.py', '.c', '.cpp', '.h', '.java', '.sql', '.css', '.xml',
]);

export const ALLOWED_EXTENSIONS = new Set([
  ...Object.keys(BINARY_EXTENSION_MIME_MAP),
  ...TEXT_SAFE_EXTENSIONS,
]);

/**
 * MIME kanonik per ekstensi. Disimpan ke DB menggantikan Content-Type kiriman browser
 * (yang mudah dipalsukan), sehingga header saat unduh selalu konsisten dengan isi berkas.
 */
export const CANONICAL_MIME_BY_EXTENSION = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.py': 'text/x-python',
  '.c': 'text/x-c',
  '.cpp': 'text/x-c++src',
  '.h': 'text/x-c',
  '.java': 'text/x-java-source',
  '.sql': 'application/sql',
  '.css': 'text/css',
  '.xml': 'application/xml',
};

// Header Content-Type yang wajar dikirim browser/OS untuk ekstensi yang diizinkan.
// Hanya pemeriksaan awal; validasi sebenarnya ada di magic bytes (validateMimeType).
export const ALLOWED_CLIENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel', // Juga dipakai Windows untuk .csv
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-zip',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
  'application/csv',
  'application/json',
  'text/json',
  'text/x-python',
  'text/x-python-script',
  'application/x-python-code',
  'text/x-c',
  'text/x-csrc',
  'text/x-chdr',
  'text/x-c++src',
  'text/x-c++hdr',
  'text/x-java',
  'text/x-java-source',
  'application/sql',
  'application/x-sql',
  'text/x-sql',
  'text/css',
  'application/xml',
  'text/xml',
  'application/octet-stream', // Fallback browser tertentu (tetap diverifikasi magic bytes)
]);

// Tipe MIME yang aman di-render inline (?view=true) di tab browser
export const SAFE_INLINE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export const getMaxStorageBytes = () =>
  (parseInt(process.env.MAX_STORAGE_LIMIT_MB, 10) || 5000) * 1024 * 1024;

export const getMaxUserQuotaBytes = () =>
  (parseInt(process.env.MAX_USER_QUOTA_MB, 10) || 100) * 1024 * 1024;

/** Mengubah path relatif di DB (mis. "uploads/submissions/x.pdf") menjadi path absolut. */
export const resolveStoredPath = (storedPath = '') => {
  const normalized = String(storedPath).replace(/\\/g, '/');
  return path.isAbsolute(normalized)
    ? path.resolve(normalized)
    : path.resolve(path.join(SERVER_ROOT, normalized));
};

/** true jika path absolut berada di dalam folder uploads/ (anti path traversal). */
export const isInsideUploads = (absolutePath) =>
  absolutePath.startsWith(UPLOADS_ROOT + path.sep);

const walkFiles = (dir, onFile) => {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) onFile(fullPath, entry, stat);
      else if (stat.isDirectory()) walkFiles(fullPath, onFile);
    } catch {
      // Abaikan file sementara yang sedang terkunci
    }
  }
};

/** Menghitung total ukuran seluruh folder uploads/ di disk. */
export const calculateGlobalStorageBytes = () => {
  let total = 0;
  walkFiles(UPLOADS_ROOT, (_p, _n, stat) => {
    total += stat.size;
  });
  return total;
};

/**
 * Menghitung total ukuran berkas milik userId (berdasarkan prefix nama berkas `${userId}-`).
 * @param {number|string} userId
 * @param {Set<string>} excludePaths - path absolut yang dikecualikan (mis. file lama yang akan dihapus)
 */
export const calculateUserStorageBytes = (userId, excludePaths = new Set()) => {
  if (!userId) return 0;
  const userPrefix = `${userId}-`;
  let total = 0;
  walkFiles(UPLOADS_ROOT, (fullPath, name, stat) => {
    if (name.startsWith(userPrefix) && !excludePaths.has(path.resolve(fullPath))) {
      total += stat.size;
    }
  });
  return total;
};

/** Mengambil seluruh file yang diunggah Multer (req.file maupun req.files array/object). */
export const collectUploadedFiles = (req) => {
  if (req.file) return [req.file];
  if (!req.files) return [];
  if (Array.isArray(req.files)) return req.files;
  return Object.values(req.files).flat();
};

/** Menghapus file dari disk secara aman (async, diam jika ENOENT, hanya di dalam uploads/). */
export const safeUnlinkFile = async (storedPath) => {
  if (!storedPath) return;
  const absolutePath = resolveStoredPath(storedPath);
  if (!isInsideUploads(absolutePath)) return;

  try {
    await fsPromises.unlink(absolutePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error(`[safeUnlinkFile] Gagal menghapus ${absolutePath}:`, err.message);
    }
  }
};

/** Membersihkan seluruh file yang baru diunggah pada request jika terjadi kegagalan. */
export const cleanupUploadedFiles = async (files = []) => {
  await Promise.all(files.map((f) => safeUnlinkFile(f?.path)));
};

/**
 * Header Content-Disposition yang aman untuk nama berkas non-ASCII (RFC 6266 / RFC 5987).
 * Header dengan karakter di luar Latin-1 akan membuat Node melempar error, jadi
 * disediakan fallback ASCII + filename* ter-encode UTF-8.
 */
export const buildContentDisposition = (type, filename = 'berkas') => {
  const safeName = String(filename).replace(/[\r\n"\\]/g, '_') || 'berkas';
  const asciiFallback = safeName.replace(/[^\x20-\x7E]/g, '_');
  const encoded = encodeURIComponent(safeName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
};
