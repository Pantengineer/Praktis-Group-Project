// server/routes/contentRoutes.js
import express from 'express';

// Controllers & Middlewares
import verifyToken from '../middleware/authMiddleware.js';
import checkRole from '../middleware/rbacMiddleware.js';
import createUploader from '../middleware/uploadMiddleware.js';
import validateMimeType from '../middleware/validateMimeType.js';
import { uploadLimiter } from '../middleware/rateLimiter.js';
import contentController from '../controllers/contentController.js';
import submissionController from '../controllers/submissionController.js';

// Uploaders
const uploadMaterial = createUploader('materials');
const uploadTask = createUploader('tasks');

const router = express.Router();

router.use(verifyToken);

// Create
router.post('/session',
  checkRole(['asdos', 'admin']),
  contentController.createSession
);

// Read (List)
router.get('/session/list/:id_praktikum',
  contentController.getSessionsByClass
);

router.get('/class-info/:id_praktikum',
  contentController.getClassInfo
);

// Update (Reschedule)
router.put('/session/:id',
  checkRole(['asdos', 'admin']),
  contentController.updateSession
);

// Delete
router.delete('/session/:id',
  checkRole(['asdos', 'admin']),
  contentController.deleteSession
);

// Upload Material
router.post('/materi',
  checkRole(['asdos', 'admin']),
  uploadLimiter,             // Anti-Abuse: Max 10 uploads / 15 mins
  uploadMaterial.array('files', 5),
  validateMimeType,              // 2.7: Validate real MIME via magic bytes
  contentController.createMaterial
);

/**
 * @openapi
 * /api/content/tugas:
 *   post:
 *     tags: [Content - Tugas]
 *     summary: Buat Tugas Baru dengan Instruksi Rich Text (Asdos/Admin)
 *     description: Menyimpan tugas baru dengan sanitasi HTML XSS pada field deskripsi serta lampiran soal opsional (maks 5 file).
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [pertemuan_id, judul, deskripsi, tenggat_waktu]
 *             properties:
 *               pertemuan_id: { type: integer, example: 1 }
 *               judul: { type: string, example: Tugas 1 - Implementasi REST API }
 *               deskripsi: { type: string, example: "<h2>Petunjuk</h2><p>Kerjakan dengan <strong>Express 5</strong>.</p>" }
 *               deskripsi_format: { type: string, enum: [html, plain], default: plain, description: "Kirim html untuk instruksi dari rich text editor" }
 *               tenggat_waktu: { type: string, format: date-time, example: "2026-12-30T23:59:00.000Z" }
 *               allow_external_links: { type: boolean, default: true }
 *               max_files: { type: integer, minimum: 1, maximum: 5, default: 5 }
 *               files:
 *                 type: array
 *                 items: { type: string, format: binary }
 *     responses:
 *       201: { description: Tugas berhasil dibuat }
 *       400: { description: Input tidak valid atau instruksi kosong }
 *       403: { description: Bukan Asdos pada kelas praktikum terkait }
 *       404: { description: Sesi pertemuan tidak ditemukan }
 *       413: { description: Ukuran berkas atau kuota terlampaui }
 *       415: { description: Format berkas tidak didukung atau gagal validasi magic bytes }
 */
router.post('/tugas',
  checkRole(['asdos', 'admin']),
  uploadLimiter,             // Anti-Abuse: Max 10 uploads / 15 mins
  uploadTask.array('files', 5),
  validateMimeType,          // Validasi magic bytes
  contentController.createTask
);

/**
 * @openapi
 * /api/content/tugas/{id}:
 *   put:
 *     tags: [Content - Tugas]
 *     summary: Perbarui Instruksi Rich Text & Detail Tugas (Asdos/Admin)
 *     description: Semua field opsional. Jika `files` dikirim, lampiran soal lama diganti dengan yang baru.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *         description: MongoDB ObjectId tugas
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               judul: { type: string }
 *               deskripsi: { type: string }
 *               deskripsi_format: { type: string, enum: [html, plain], default: html }
 *               tenggat_waktu: { type: string, format: date-time }
 *               allow_external_links: { type: boolean }
 *               max_files: { type: integer, minimum: 1, maximum: 5 }
 *               files:
 *                 type: array
 *                 items: { type: string, format: binary }
 *     responses:
 *       200: { description: Tugas berhasil diperbarui }
 *       400: { description: ID tugas atau input tidak valid }
 *       403: { description: Tidak memiliki izin mengubah tugas kelas ini }
 *       404: { description: Tugas tidak ditemukan }
 */
router.put('/tugas/:id',
  checkRole(['asdos', 'admin']),
  uploadLimiter,
  uploadTask.array('files', 5),
  validateMimeType,
  contentController.updateTask
);

// Get Content (Used by Session Detail page later)
router.get('/materi/session/:pertemuan_id', contentController.getMaterialsBySession);
router.get('/tugas/session/:pertemuan_id', contentController.getTasksBySession);

// Download Material File
router.get('/materi/:materiId/download/:fileIndex', contentController.downloadMaterialFile);
router.get('/tugas/:id/download/:index', contentController.downloadTaskAttachment);
router.get('/tugas/:id', contentController.getTaskById);
router.get('/me/:taskId', submissionController.getMySubmission);
router.get('/session/:id', contentController.getSessionById);
router.get('/user-timeline', contentController.getUserTimeline);

export default router;