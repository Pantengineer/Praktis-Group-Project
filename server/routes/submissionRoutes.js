// server/routes/submissionRoutes.js
import express from 'express';

import submissionController from '../controllers/submissionController.js';
import verifyToken from '../middleware/authMiddleware.js';
import checkRole from '../middleware/rbacMiddleware.js';
import createUploader from '../middleware/uploadMiddleware.js';
import validateMimeType from '../middleware/validateMimeType.js';
import { uploadLimiter } from '../middleware/rateLimiter.js';
import { MAX_SUBMISSION_FILES } from '../utils/uploadConfig.js';

// Batas jumlah berkas multer = 5 (files) + 1 (alias lama `file`); batas akhir dicek di service
const uploadSubmission = createUploader('submissions', { maxFiles: MAX_SUBMISSION_FILES + 1 });

const router = express.Router();

router.use(verifyToken);

/**
 * @openapi
 * /api/submission/me/quota:
 *   get:
 *     tags: [Submission]
 *     summary: Cek Sisa Kuota Unggahan Pengguna (default 100 MB)
 *     responses:
 *       200:
 *         description: Informasi kuota penyimpanan akun
 *         content:
 *           application/json:
 *             example: { maxQuotaMB: 100, usedMB: 12.5, remainingMB: 87.5, usedPercentage: 12.5 }
 */
router.get('/me/quota', submissionController.getMyQuota);

/**
 * @openapi
 * /api/submission:
 *   post:
 *     tags: [Submission]
 *     summary: Kumpulkan / Perbarui Tugas (Multi-Format & External Links)
 *     description: Menerima maksimal 5 berkas (field `files`, atau alias lama `file`) dan/atau maksimal 5 tautan eksternal (`external_links`). Resubmit selektif melalui `keep_files`; tanpa `keep_files` semua berkas lama diganti.
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [tugas_id]
 *             properties:
 *               tugas_id: { type: string }
 *               files:
 *                 type: array
 *                 items: { type: string, format: binary }
 *               external_links:
 *                 type: string
 *                 example: '[{"url":"https://github.com/user/repo","label":"GitHub"}]'
 *               keep_files:
 *                 type: string
 *                 example: '["4-1734851111000-1234-Laporan.pdf"]'
 *     responses:
 *       200: { description: Pengumpulan berhasil disimpan }
 *       400: { description: Validasi gagal (ID tidak valid, berkas > batas, link invalid, atau kosong) }
 *       403: { description: Tidak terdaftar di kelas, atau pengumpulan sudah dinilai }
 *       404: { description: Tugas tidak ditemukan }
 *       413: { description: Ukuran berkas > 10 MB, total > 25 MB, atau kuota akun terlampaui }
 *       415: { description: Format berkas diblokir atau gagal verifikasi magic bytes }
 *       429: { description: Terlalu banyak unggahan dalam 15 menit }
 */
router.post('/',
  uploadLimiter,
  uploadSubmission.fields([
    { name: 'files', maxCount: MAX_SUBMISSION_FILES },
    { name: 'file', maxCount: 1 }, // Kompatibilitas klien single-file lama
  ]),
  validateMimeType,
  submissionController.submitWork
);

router.put('/:submissionId/grade', checkRole(['asdos', 'admin']), submissionController.gradeWork);

/**
 * @openapi
 * /api/submission/{submissionId}/files/{fileIndex}/download:
 *   get:
 *     tags: [Submission]
 *     summary: Unduh / Pratinjau Berkas Tertentu pada Pengumpulan
 *     parameters:
 *       - { in: path, name: submissionId, required: true, schema: { type: string } }
 *       - { in: path, name: fileIndex, required: true, schema: { type: integer } }
 *       - { in: query, name: view, schema: { type: boolean }, description: "Pratinjau inline (hanya PDF & gambar)" }
 *     responses:
 *       200: { description: Stream berkas }
 *       403: { description: Bukan pemilik pengumpulan, Asdos kelas terkait, atau Admin }
 *       404: { description: Pengumpulan atau berkas tidak ditemukan }
 */
router.get('/:submissionId/files/:fileIndex/download', submissionController.downloadFile);

/**
 * @openapi
 * /api/submission/{submissionId}/files/{fileIndex}:
 *   delete:
 *     tags: [Submission]
 *     summary: Hapus Satu Berkas dari Pengumpulan
 *     description: Jika berkas terakhir dihapus dan tidak ada tautan, pengumpulan ikut dibatalkan (`deletedSubmission = true`).
 *     parameters:
 *       - { in: path, name: submissionId, required: true, schema: { type: string } }
 *       - { in: path, name: fileIndex, required: true, schema: { type: integer } }
 *     responses:
 *       200: { description: Berkas berhasil dihapus }
 *       403: { description: Tidak memiliki izin, tenggat berakhir, atau sudah dinilai }
 *       404: { description: Pengumpulan atau indeks berkas tidak ditemukan }
 */
router.delete('/:submissionId/files/:fileIndex', submissionController.deleteSubmissionFile);

// Endpoint lama (berkas pertama) tetap tersedia untuk kompatibilitas
router.get('/:submissionId/download', submissionController.downloadFile);
router.get('/download/:submissionId', submissionController.downloadFile);

router.get('/task/:taskId', checkRole(['asdos', 'admin']), submissionController.getSubmissionsByTask);
router.get('/me/:taskId', submissionController.getMySubmission);
router.post('/me/bulk-check', submissionController.getMySubmissionsForTasks);
router.post('/:submissionId/comment', submissionController.addComment);
router.delete('/:submissionId', submissionController.deleteSubmission);

export default router;
