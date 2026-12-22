// server/middleware/validateMimeType.js
// Validasi pasca-upload: magic bytes (file-type@16), deteksi binary spoofing pada berkas teks,
// batas total ukuran pengumpulan (25 MB), dan kuota pengguna/global.
//
// Pemakaian: letakkan SETELAH middleware multer pada route.
//   router.post('/upload', upload.array('files', 5), validateMimeType, controller)
import fs from 'node:fs';
import path from 'node:path';
import fileType from 'file-type';
import {
  BINARY_EXTENSION_MIME_MAP,
  BLOCKED_EXTENSIONS,
  CANONICAL_MIME_BY_EXTENSION,
  MAX_SUBMISSION_TOTAL_BYTES,
  TEXT_SAFE_EXTENSIONS,
  calculateGlobalStorageBytes,
  calculateUserStorageBytes,
  cleanupUploadedFiles,
  collectUploadedFiles,
  getMaxStorageBytes,
  getMaxUserQuotaBytes,
} from '../utils/uploadConfig.js';

/** Membaca hingga maxBytes pertama dari berkas untuk inspeksi magic bytes & null-byte. */
const readFileHead = async (filePath, maxBytes = 4100) => {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    const bytesToRead = Math.min(size, maxBytes);
    const buffer = Buffer.alloc(bytesToRead);
    if (bytesToRead > 0) {
      await handle.read(buffer, 0, bytesToRead, 0);
    }
    return { buffer, fileSize: size };
  } finally {
    await handle.close();
  }
};

const reject = async (res, uploadedFiles, status, message) => {
  await cleanupUploadedFiles(uploadedFiles);
  return res.status(status).json({ success: false, message });
};

const validateMimeType = async (req, res, next) => {
  const uploadedFiles = collectUploadedFiles(req);
  if (uploadedFiles.length === 0) {
    return next();
  }

  const isSubmissionUpload = req.baseUrl.includes('/submission');

  try {
    // 1. Batas total ukuran per pengumpulan mahasiswa (maks 25 MB)
    if (isSubmissionUpload) {
      const requestTotalBytes = uploadedFiles.reduce((sum, f) => sum + (f.size || 0), 0);
      if (requestTotalBytes > MAX_SUBMISSION_TOTAL_BYTES) {
        return reject(res, uploadedFiles, 413, 'Total ukuran berkas dalam satu pengumpulan melebihi batas maksimal 25 MB.');
      }
    }

    // 2. Validasi magic bytes & integritas setiap berkas
    for (const file of uploadedFiles) {
      const ext = path.extname(file.originalname || '').toLowerCase();

      if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
        return reject(res, uploadedFiles, 415, `Format berkas "${file.originalname}" diblokir demi keamanan.`);
      }

      const { buffer, fileSize } = await readFileHead(file.path, 4100);
      const detectedType = fileSize > 0 ? await fileType.fromBuffer(buffer) : undefined;

      if (TEXT_SAFE_EXTENSIONS.has(ext)) {
        // Kasus A: berkas teks/kode. Biner yang disamarkan (mis. .exe -> .txt) ditolak.
        const isLegitXml = ext === '.xml' && detectedType?.mime === 'application/xml';
        if (detectedType && !isLegitXml) {
          return reject(
            res, uploadedFiles, 415,
            `Berkas "${file.originalname}" terdeteksi sebagai berkas biner (${detectedType.mime}), bukan berkas teks ${ext} yang sah.`
          );
        }
        if (buffer.includes(0x00)) {
          return reject(res, uploadedFiles, 415, `Berkas "${file.originalname}" mengandung data biner tidak valid untuk format ${ext}.`);
        }
      } else {
        // Kasus B: berkas biner (PDF, Office, Gambar, ZIP)
        const expectedMimes = BINARY_EXTENSION_MIME_MAP[ext];
        if (!expectedMimes) {
          return reject(res, uploadedFiles, 415, `Format berkas "${ext}" pada "${file.originalname}" tidak didukung.`);
        }
        if (!detectedType || !expectedMimes.includes(detectedType.mime)) {
          return reject(
            res, uploadedFiles, 415,
            `Berkas "${file.originalname}" gagal validasi tipe isi (terdeteksi: ${detectedType?.mime || 'tidak dikenali'}). Pastikan ekstensi sesuai isi berkas asli.`
          );
        }
      }

      // Simpan MIME kanonik (bukan Content-Type kiriman browser yang bisa dipalsukan)
      file.mimetype = CANONICAL_MIME_BY_EXTENSION[ext] || 'application/octet-stream';
    }

    // 3. Verifikasi kuota global pasca-upload
    if (calculateGlobalStorageBytes() > getMaxStorageBytes()) {
      return reject(res, uploadedFiles, 507, 'Kapasitas penyimpanan total sistem telah penuh (Global Quota Exceeded).');
    }

    // 4. Kuota 100 MB per pengguna. Untuk pengumpulan, dicek di submissionService
    //    karena berkas lama yang akan diganti perlu dikecualikan dari hitungan.
    if (req.user?.id && !isSubmissionUpload) {
      if (calculateUserStorageBytes(req.user.id) > getMaxUserQuotaBytes()) {
        return reject(res, uploadedFiles, 413, 'Batas kuota akun Anda (Max 100 MB) terlampaui. Hapus berkas lama terlebih dahulu.');
      }
    }

    return next();
  } catch (error) {
    await cleanupUploadedFiles(uploadedFiles);
    return next(error);
  }
};

export default validateMimeType;
