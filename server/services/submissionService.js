// server/services/submissionService.js
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

import Pengumpulan from '../models/nosql/Pengumpulan.js';
import Tugas from '../models/nosql/Tugas.js';
import { PraktikumUserRole, Role, Pertemuan, User } from '../models/sql/index.js';
import {
  MAX_EXTERNAL_LINKS,
  MAX_SUBMISSION_FILES,
  MAX_URL_LENGTH,
  SAFE_INLINE_MIMES,
  calculateUserStorageBytes,
  cleanupUploadedFiles,
  getMaxUserQuotaBytes,
  isInsideUploads,
  resolveStoredPath,
  safeUnlinkFile,
} from '../utils/uploadConfig.js';

const MAX_COMMENT_LENGTH = 2000;
const LEGACY_PREFIX_REGEX = /^\d+-\d+-(?:\d+-)?/;

const assertObjectId = (id, label = 'ID') => {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    throw { statusCode: 400, message: `${label} tidak valid.` };
  }
};

const toPlain = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : doc);

/**
 * Helper backward-compatible: selalu mengembalikan array file (objek biasa) dari dokumen Pengumpulan.
 * Data lama yang hanya punya field `file` dipetakan menjadi files[0].
 */
const getNormalizedFiles = (submission) => {
  if (!submission) return [];
  if (Array.isArray(submission.files) && submission.files.length > 0) {
    return submission.files.map(toPlain);
  }
  if (submission.file && submission.file.path) {
    const filename = submission.file.filename || '';
    return [{
      filename,
      original_name: filename.replace(LEGACY_PREFIX_REGEX, '') || 'berkas',
      path: submission.file.path,
      mimetype: submission.file.mimetype,
      size: submission.file.size || 0,
      extension: path.extname(filename).toLowerCase(),
      uploaded_at: submission.submitted_at || submission.created_at,
    }];
  }
  return [];
};

const toLegacyFile = (file) => (file
  ? { filename: file.filename, path: file.path, mimetype: file.mimetype, size: file.size }
  : undefined);

const isGraded = (submission) =>
  submission?.status === 'dinilai' || (submission?.nilai !== undefined && submission?.nilai !== null);

/** Parsing & validasi ketat tautan eksternal (hanya http:// atau https://). */
const parseAndValidateExternalLinks = (rawLinks) => {
  if (rawLinks === undefined || rawLinks === null || rawLinks === '') return [];

  let parsed = rawLinks;
  if (typeof rawLinks === 'string') {
    try {
      parsed = JSON.parse(rawLinks);
    } catch {
      throw { statusCode: 400, message: 'Format data tautan eksternal (external_links) harus berupa JSON array valid.' };
    }
  }

  if (!Array.isArray(parsed)) {
    throw { statusCode: 400, message: 'Tautan eksternal harus berupa array.' };
  }
  if (parsed.length > MAX_EXTERNAL_LINKS) {
    throw { statusCode: 400, message: `Maksimal ${MAX_EXTERNAL_LINKS} tautan eksternal per pengumpulan.` };
  }

  const seenUrls = new Set();
  const validated = [];

  for (const item of parsed) {
    const rawUrl = typeof item === 'string' ? item.trim() : String(item?.url || '').trim();
    const rawLabel = item && typeof item === 'object' && item.label ? String(item.label).trim().slice(0, 100) : '';

    if (!rawUrl) continue;
    if (rawUrl.length > MAX_URL_LENGTH) {
      throw { statusCode: 400, message: `Panjang URL tidak boleh melebihi ${MAX_URL_LENGTH} karakter.` };
    }

    let urlObj;
    try {
      urlObj = new URL(rawUrl);
    } catch {
      throw { statusCode: 400, message: `URL tautan tidak valid: "${rawUrl.slice(0, 100)}".` };
    }

    if (!['http:', 'https:'].includes(urlObj.protocol)) {
      throw { statusCode: 400, message: `Skema URL "${urlObj.protocol}" tidak diizinkan. Gunakan http:// atau https://.` };
    }

    const normalizedUrl = urlObj.toString();
    if (!seenUrls.has(normalizedUrl)) {
      seenUrls.add(normalizedUrl);
      validated.push({ url: normalizedUrl, label: rawLabel || urlObj.hostname, added_at: new Date() });
    }
  }

  return validated;
};

/** Parsing keep_files (JSON array nama berkas tersimpan). Mengembalikan null jika tidak dikirim. */
const parseKeepFiles = (keepFilesRaw) => {
  if (keepFilesRaw === undefined || keepFilesRaw === null || keepFilesRaw === '') return null;

  let keepNames = keepFilesRaw;
  if (typeof keepFilesRaw === 'string') {
    try {
      keepNames = JSON.parse(keepFilesRaw);
    } catch {
      throw { statusCode: 400, message: 'Format keep_files harus berupa JSON array.' };
    }
  }
  if (!Array.isArray(keepNames)) {
    throw { statusCode: 400, message: 'keep_files harus berupa array nama berkas.' };
  }
  return new Set(keepNames.map(String));
};

/** Cek apakah user adalah Asdos pada kelas tempat tugas berada, atau Admin global. */
const isClassAsdosOrAdmin = async ({ task, userId, userRoles = [] }) => {
  const normalizedRoles = Array.isArray(userRoles) ? userRoles.map((r) => String(r).toLowerCase()) : [];
  if (normalizedRoles.includes('admin')) return true;
  if (!task || !userId) return false;

  const session = await Pertemuan.findByPk(task.pertemuan_id);
  if (!session) return false;

  const enrollment = await PraktikumUserRole.findOne({
    where: { id_user: userId, id_praktikum: session.id_praktikum },
    include: [{ model: Role, where: { deskripsi: 'asdos' } }],
  });

  return Boolean(enrollment);
};

/** Pemilik pengumpulan, Asdos kelas terkait, atau Admin. */
const resolveAccess = async ({ submission, userId, userRoles }) => {
  const isOwner = String(submission.student_id) === String(userId);
  const task = await Tugas.findById(submission.tugas_id);
  const isStaff = isOwner ? false : await isClassAsdosOrAdmin({ task, userId, userRoles });
  return { isOwner, isStaff, task };
};

/** Ringkasan kuota penyimpanan (default 100 MB) untuk user aktif. */
const getMyQuota = async (userId) => {
  const maxQuotaBytes = getMaxUserQuotaBytes();
  const usedBytes = calculateUserStorageBytes(userId);
  const remainingBytes = Math.max(maxQuotaBytes - usedBytes, 0);
  const toMB = (bytes) => parseFloat((bytes / (1024 * 1024)).toFixed(2));

  return {
    maxQuotaMB: Math.round(maxQuotaBytes / (1024 * 1024)),
    maxQuotaBytes,
    usedBytes,
    usedMB: toMB(usedBytes),
    remainingBytes,
    remainingMB: toMB(remainingBytes),
    usedPercentage: parseFloat(Math.min((usedBytes / maxQuotaBytes) * 100, 100).toFixed(1)),
  };
};

/** Submit atau resubmit tugas (multi-file + tautan eksternal + kompatibel klien single-file lama). */
const submitWork = async ({ tugas_id, studentId, uploadedFiles = [], externalLinksRaw, keepFilesRaw }) => {
  try {
    assertObjectId(tugas_id, 'ID tugas');

    const task = await Tugas.findById(tugas_id);
    if (!task) throw { statusCode: 404, message: 'Tugas tidak ditemukan.' };

    // Hanya mahasiswa yang terdaftar di kelas praktikum terkait
    const session = await Pertemuan.findByPk(task.pertemuan_id);
    if (!session) throw { statusCode: 404, message: 'Sesi pertemuan untuk tugas ini tidak ditemukan.' };

    const enrollment = await PraktikumUserRole.findOne({
      where: { id_user: studentId, id_praktikum: session.id_praktikum },
      include: [{ model: Role, where: { deskripsi: 'mahasiswa' } }],
    });
    if (!enrollment) {
      throw { statusCode: 403, message: 'Anda tidak terdaftar sebagai mahasiswa pada kelas ini.' };
    }

    const validatedLinks = parseAndValidateExternalLinks(externalLinksRaw);
    if (validatedLinks.length > 0 && task.allow_external_links === false) {
      throw { statusCode: 400, message: 'Tugas ini tidak menerima tautan eksternal.' };
    }

    const existingSubmission = await Pengumpulan.findOne({ tugas_id, student_id: studentId });
    if (isGraded(existingSubmission)) {
      throw { statusCode: 403, message: 'Pengumpulan sudah dinilai sehingga tidak dapat diubah lagi.' };
    }
    const existingFiles = getNormalizedFiles(existingSubmission);

    // Tentukan file lama yang dipertahankan vs yang dihapus.
    // Tanpa keep_files (klien lama) = mode ganti penuh.
    const keepSet = parseKeepFiles(keepFilesRaw);
    const filesToKeep = keepSet ? existingFiles.filter((f) => keepSet.has(f.filename)) : [];
    const filesToDelete = keepSet ? existingFiles.filter((f) => !keepSet.has(f.filename)) : existingFiles;

    const maxAllowedFiles = Math.min(task.max_files || MAX_SUBMISSION_FILES, MAX_SUBMISSION_FILES);
    if (filesToKeep.length + uploadedFiles.length > maxAllowedFiles) {
      throw { statusCode: 400, message: `Total berkas melebihi batas maksimal ${maxAllowedFiles} berkas untuk tugas ini.` };
    }

    // Kuota akun dihitung setelah berkas baru tertulis, dengan mengecualikan berkas lama yang akan dihapus
    const pathsToDeleteAbs = new Set(filesToDelete.map((f) => resolveStoredPath(f.path)));
    if (calculateUserStorageBytes(studentId, pathsToDeleteAbs) > getMaxUserQuotaBytes()) {
      throw { statusCode: 413, message: 'Batas kuota akun Anda (Max 100 MB) terlampaui. Hapus berkas tugas lama terlebih dahulu.' };
    }

    const newFileDocs = uploadedFiles.map((f) => ({
      filename: f.filename,
      original_name: f.originalname,
      path: f.path.replace(/\\/g, '/'),
      mimetype: f.mimetype,
      size: f.size,
      extension: path.extname(f.originalname || f.filename).toLowerCase(),
      uploaded_at: new Date(),
    }));

    const finalFiles = [...filesToKeep, ...newFileDocs];
    if (finalFiles.length === 0 && validatedLinks.length === 0) {
      throw { statusCode: 400, message: 'Unggah minimal satu berkas atau sertakan minimal satu tautan eksternal.' };
    }

    const now = new Date();
    const status = now > new Date(task.tenggat_waktu) ? 'terlambat' : 'diserahkan';

    // Field legacy `file` disinkronkan ke files[0] agar klien/halaman lama tetap berfungsi
    const updateOps = {
      $set: { files: finalFiles, external_links: validatedLinks, status, submitted_at: now },
    };
    if (finalFiles[0]) updateOps.$set.file = toLegacyFile(finalFiles[0]);
    else updateOps.$unset = { file: '' };

    const submission = await Pengumpulan.findOneAndUpdate(
      { tugas_id, student_id: studentId },
      updateOps,
      { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true, runValidators: true }
    );

    // Hapus file lama SETELAH DB berhasil disimpan (anti-orphan & anti data hilang)
    await Promise.all(filesToDelete.map((f) => safeUnlinkFile(f.path)));

    return {
      success: true,
      message: status === 'terlambat' ? 'Tugas dikumpulkan terlambat.' : 'Tugas berhasil dikumpulkan.',
      data: submission,
    };
  } catch (error) {
    // Bersihkan berkas baru yang terlanjur ditulis Multer bila proses gagal
    await cleanupUploadedFiles(uploadedFiles);
    throw error;
  }
};

const gradeWork = async ({ submissionId, nilai, feedback, asdosId, isAdmin }) => {
  assertObjectId(submissionId, 'ID pengumpulan');

  if (nilai === undefined || nilai === null || nilai === '') {
    throw { statusCode: 400, message: 'Nilai wajib diisi.' };
  }
  const score = Number(nilai);
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw { statusCode: 400, message: 'Nilai harus berupa angka antara 0 dan 100.' };
  }

  const submission = await Pengumpulan.findById(submissionId);
  if (!submission) throw { statusCode: 404, message: 'Pengumpulan tidak ditemukan.' };

  const task = await Tugas.findById(submission.tugas_id);
  if (!task) throw { statusCode: 404, message: 'Tugas tidak ditemukan.' };

  const authorized = await isClassAsdosOrAdmin({ task, userId: asdosId, userRoles: isAdmin ? ['admin'] : [] });
  if (!authorized) {
    throw { statusCode: 403, message: 'Anda tidak berwenang menilai pengumpulan pada kelas ini.' };
  }

  submission.nilai = score;
  if (feedback !== undefined) submission.feedback = String(feedback).slice(0, MAX_COMMENT_LENGTH);
  submission.status = 'dinilai';
  submission.graded_by = asdosId;
  submission.graded_at = new Date();

  await submission.save();

  return { success: true, message: 'Nilai berhasil disimpan.', data: submission };
};

const downloadFile = async ({ submissionId, fileIndex = 0, isView, requesterId, requesterRoles = [] }) => {
  assertObjectId(submissionId, 'ID pengumpulan');

  const submission = await Pengumpulan.findById(submissionId);
  if (!submission) throw { statusCode: 404, message: 'Pengumpulan tidak ditemukan.' };

  // Hanya pemilik pengumpulan, Asdos kelas terkait, atau Admin
  const { isOwner, isStaff } = await resolveAccess({ submission, userId: requesterId, userRoles: requesterRoles });
  if (!isOwner && !isStaff) {
    throw { statusCode: 403, message: 'Anda tidak memiliki izin mengakses berkas mahasiswa lain.' };
  }

  const allFiles = getNormalizedFiles(submission);
  const idx = parseInt(fileIndex, 10);
  if (Number.isNaN(idx) || idx < 0 || idx >= allFiles.length) {
    throw { statusCode: 404, message: 'Berkas tidak ditemukan pada pengumpulan ini.' };
  }

  const file = allFiles[idx];
  const filePath = resolveStoredPath(file.path);
  if (!isInsideUploads(filePath)) {
    throw { statusCode: 403, message: 'Akses ditolak: jalur berkas tidak valid.' };
  }
  if (!fs.existsSync(filePath)) {
    throw { statusCode: 404, message: 'Berkas fisik tidak ditemukan di server.' };
  }

  const mimeType = file.mimetype || 'application/octet-stream';

  // Pratinjau inline (?view=true) hanya untuk PDF & gambar (anti XSS); selain itu dipaksa unduh
  const wantsInline = isView === 'true' || isView === true;
  const isInline = wantsInline && SAFE_INLINE_MIMES.has(mimeType);

  const downloadFileName =
    file.original_name || (file.filename ? file.filename.replace(LEGACY_PREFIX_REGEX, '') : 'tugas-download');

  return {
    isInline,
    mimeType,
    filePath,
    downloadFileName,
    fileSize: fs.statSync(filePath).size,
  };
};

const deleteSubmissionFile = async ({ submissionId, fileIndex, userId, userRoles = [] }) => {
  assertObjectId(submissionId, 'ID pengumpulan');

  const submission = await Pengumpulan.findById(submissionId);
  if (!submission) throw { statusCode: 404, message: 'Pengumpulan tidak ditemukan.' };

  const { isOwner, isStaff, task } = await resolveAccess({ submission, userId, userRoles });
  if (!isOwner && !isStaff) {
    throw { statusCode: 403, message: 'Anda tidak memiliki hak akses menghapus berkas ini.' };
  }
  if (isOwner) {
    if (task && new Date() > new Date(task.tenggat_waktu)) {
      throw { statusCode: 403, message: 'Tenggat waktu telah berakhir. Berkas tidak dapat dihapus.' };
    }
    if (isGraded(submission)) {
      throw { statusCode: 403, message: 'Pengumpulan sudah dinilai sehingga berkas tidak dapat dihapus.' };
    }
  }

  const currentFiles = getNormalizedFiles(submission);
  const idx = parseInt(fileIndex, 10);
  if (Number.isNaN(idx) || idx < 0 || idx >= currentFiles.length) {
    throw { statusCode: 404, message: 'Indeks berkas tidak ditemukan.' };
  }

  const [removedFile] = currentFiles.splice(idx, 1);
  const hasLinks = Array.isArray(submission.external_links) && submission.external_links.length > 0;

  if (currentFiles.length === 0 && !hasLinks) {
    await Pengumpulan.findByIdAndDelete(submission._id);
    await safeUnlinkFile(removedFile.path);
    return {
      success: true,
      message: 'Berkas terakhir dihapus dan pengumpulan dibatalkan.',
      deletedSubmission: true,
      data: null,
    };
  }

  submission.files = currentFiles;
  submission.file = toLegacyFile(currentFiles[0]);
  await submission.save();
  await safeUnlinkFile(removedFile.path);

  return {
    success: true,
    message: 'Berkas berhasil dihapus dari pengumpulan.',
    deletedSubmission: false,
    data: submission,
  };
};

const getSubmissionsByTask = async ({ taskId, userId, userRoles = [] }) => {
  assertObjectId(taskId, 'ID tugas');

  const task = await Tugas.findById(taskId);
  if (!task) throw { statusCode: 404, message: 'Tugas tidak ditemukan.' };

  // Hanya Asdos kelas terkait atau Admin yang boleh melihat pengumpulan seluruh mahasiswa
  const authorized = await isClassAsdosOrAdmin({ task, userId, userRoles });
  if (!authorized) {
    throw { statusCode: 403, message: 'Anda bukan Asdos untuk kelas praktikum ini.' };
  }

  const submissions = await Pengumpulan.find({ tugas_id: taskId }).lean();
  const studentIds = [...new Set(submissions.map((s) => s.student_id))];
  const students = studentIds.length > 0
    ? await User.findAll({ where: { id_user: studentIds }, attributes: ['id_user', 'nama', 'nim'] })
    : [];
  const studentMap = new Map(students.map((s) => [String(s.id_user), s]));

  const enrichedSubmissions = submissions.map((sub) => {
    const student = studentMap.get(String(sub.student_id));
    return {
      ...sub,
      files: getNormalizedFiles(sub),
      external_links: sub.external_links || [],
      student_name: student ? student.nama : 'Unknown',
      student_nim: student ? student.nim : 'Unknown',
    };
  });

  return { task_title: task.judul, submissions: enrichedSubmissions };
};

const getMySubmission = async ({ taskId, userId }) => {
  assertObjectId(taskId, 'ID tugas');

  const submission = await Pengumpulan.findOne({ tugas_id: taskId, student_id: userId }).lean();
  if (!submission) throw { statusCode: 404, message: 'Belum mengumpulkan tugas.' };

  return {
    ...submission,
    files: getNormalizedFiles(submission),
    external_links: submission.external_links || [],
  };
};

const getMySubmissionsForTasks = async ({ taskIds, studentId }) => {
  const validIds = taskIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
  const submissions = await Pengumpulan.find({ student_id: studentId, tugas_id: { $in: validIds } }).lean();

  const statusMap = {};
  submissions.forEach((sub) => {
    statusMap[sub.tugas_id] = {
      status: sub.status,
      nilai: sub.nilai,
      submitted_at: sub.submitted_at,
      files_count: getNormalizedFiles(sub).length,
      links_count: sub.external_links?.length || 0,
    };
  });

  return statusMap;
};

const addComment = async ({ submissionId, text, userId, userRoles = [] }) => {
  assertObjectId(submissionId, 'ID pengumpulan');

  const cleanText = String(text ?? '').trim();
  if (!cleanText) throw { statusCode: 400, message: 'Isi komentar wajib diisi.' };
  if (cleanText.length > MAX_COMMENT_LENGTH) {
    throw { statusCode: 400, message: `Komentar maksimal ${MAX_COMMENT_LENGTH} karakter.` };
  }

  const submission = await Pengumpulan.findById(submissionId);
  if (!submission) throw { statusCode: 404, message: 'Pengumpulan tidak ditemukan.' };

  // Hanya pemilik pengumpulan dan Asdos kelas terkait/Admin yang boleh berdiskusi
  const { isOwner, isStaff } = await resolveAccess({ submission, userId, userRoles });
  if (!isOwner && !isStaff) {
    throw { statusCode: 403, message: 'Anda tidak memiliki akses ke diskusi pengumpulan ini.' };
  }

  const userRecord = await User.findByPk(userId, { attributes: ['nama'] });
  submission.comments.push({
    senderId: userId,
    senderName: userRecord ? userRecord.nama : 'User',
    text: cleanText,
  });

  await submission.save();

  return { success: true, message: 'Comment added', data: submission };
};

const deleteSubmission = async ({ submissionId, userId, userRoles = [] }) => {
  assertObjectId(submissionId, 'ID pengumpulan');

  // Mendukung ID pengumpulan, atau ID tugas milik mahasiswa yang sedang login (perilaku lama)
  let submission = await Pengumpulan.findById(submissionId);
  if (!submission) {
    submission = await Pengumpulan.findOne({ tugas_id: submissionId, student_id: userId });
  }
  if (!submission) throw { statusCode: 404, message: 'Pengumpulan tidak ditemukan.' };

  const { isOwner, isStaff, task } = await resolveAccess({ submission, userId, userRoles });
  if (!isOwner && !isStaff) {
    throw { statusCode: 403, message: 'Anda tidak memiliki hak akses untuk menghapus pengumpulan ini.' };
  }
  if (isOwner) {
    if (task && new Date() > new Date(task.tenggat_waktu)) {
      throw { statusCode: 403, message: 'Tenggat waktu telah berakhir. Pengumpulan tidak dapat dibatalkan.' };
    }
    if (isGraded(submission)) {
      throw { statusCode: 403, message: 'Pengumpulan sudah dinilai sehingga tidak dapat dibatalkan.' };
    }
  }

  // Kumpulkan SEMUA berkas fisik (files[] maupun field legacy `file`)
  const pathsToRemove = new Set(getNormalizedFiles(submission).map((f) => f.path).filter(Boolean));
  if (submission.file?.path) pathsToRemove.add(submission.file.path);

  await Pengumpulan.findByIdAndDelete(submission._id);
  await Promise.all([...pathsToRemove].map((p) => safeUnlinkFile(p)));

  return { success: true, message: 'Pengumpulan berhasil dibatalkan & seluruh berkas dihapus dari sistem.' };
};

export default {
  getMyQuota,
  submitWork,
  gradeWork,
  downloadFile,
  deleteSubmissionFile,
  getSubmissionsByTask,
  getMySubmission,
  getMySubmissionsForTasks,
  addComment,
  deleteSubmission,
};
