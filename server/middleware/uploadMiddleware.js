// server/middleware/uploadMiddleware.js
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomInt } from 'node:crypto';
import {
  ALLOWED_CLIENT_MIME_TYPES,
  ALLOWED_EXTENSIONS,
  BLOCKED_EXTENSIONS,
  MAX_FILE_SIZE_BYTES,
  MAX_SUBMISSION_FILES,
  SERVER_ROOT,
  calculateGlobalStorageBytes,
  calculateUserStorageBytes,
  getMaxStorageBytes,
  getMaxUserQuotaBytes,
} from '../utils/uploadConfig.js';

const createHttpError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const createUploader = (subfolder, options = {}) => {
  const maxFileSize = options.maxFileSize || MAX_FILE_SIZE_BYTES;
  const maxFiles = options.maxFiles || MAX_SUBMISSION_FILES;

  // Path relatif ("uploads/<subfolder>") tetap dipakai agar format path di DB sama seperti data lama
  const uploadDir = path.posix.join('uploads', subfolder);
  const absoluteUploadDir = path.join(SERVER_ROOT, 'uploads', subfolder);
  if (!fs.existsSync(absoluteUploadDir)) {
    fs.mkdirSync(absoluteUploadDir, { recursive: true });
  }

  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      if (calculateGlobalStorageBytes() >= getMaxStorageBytes()) {
        return cb(createHttpError(507, 'Kapasitas penyimpanan total sistem telah penuh (Global Quota Exceeded). Hubungi Administrator.'), null);
      }
      if (req.user?.id && calculateUserStorageBytes(req.user.id) >= getMaxUserQuotaBytes()) {
        return cb(createHttpError(413, 'Batas kuota akun Anda (Max 100 MB) telah penuh. Hapus pengumpulan berkas lama untuk mengunggah berkas baru.'), null);
      }
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      const parsed = path.parse(file.originalname || 'file');
      const ext = parsed.ext.toLowerCase();
      const cleanName = (parsed.name || 'file').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 50) || 'file';
      // 4 digit acak agar cocok dengan regex getCleanFilename (/^\d+-\d+-(?:\d+-)?/) & anti-kolisi multi-file
      const uniquePrefix = `${req.user?.id || 'anon'}-${Date.now()}-${randomInt(1000, 10000)}`;
      cb(null, `${uniquePrefix}-${cleanName}${ext}`);
    },
  });

  const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();

    if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
      return cb(createHttpError(415, `Format berkas "${ext || 'tanpa ekstensi'}" diblokir demi keamanan sistem.`), false);
    }

    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return cb(createHttpError(
        415,
        `Format berkas (${ext}) tidak didukung. Gunakan PDF, Office (DOCX/PPTX/XLSX), TXT/MD/CSV, Gambar (PNG/JPG/WEBP), ZIP, atau berkas kode aman.`
      ), false);
    }

    const clientMime = (file.mimetype || '').toLowerCase();
    if (clientMime && !ALLOWED_CLIENT_MIME_TYPES.has(clientMime)) {
      return cb(createHttpError(415, `Tipe MIME "${clientMime}" untuk berkas "${file.originalname}" tidak didukung.`), false);
    }

    cb(null, true);
  };

  return multer({
    storage,
    limits: {
      fileSize: maxFileSize,
      files: maxFiles,
    },
    fileFilter,
  });
};

export default createUploader;
