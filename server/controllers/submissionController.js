// server/controllers/submissionController.js
import fs from 'node:fs';
import submissionService from '../services/submissionService.js';
import { buildContentDisposition, cleanupUploadedFiles, collectUploadedFiles } from '../utils/uploadConfig.js';

const getRoles = (req) => req.user?.roles || [];

const getMyQuota = async (req, res, next) => {
  try {
    const quota = await submissionService.getMyQuota(req.user.id);
    return res.json(quota);
  } catch (error) {
    return next(error);
  }
};

const submitWork = async (req, res, next) => {
  const uploadedFiles = collectUploadedFiles(req);
  try {
    const { tugas_id, external_links, keep_files } = req.body || {};

    if (!tugas_id) {
      await cleanupUploadedFiles(uploadedFiles);
      return res.status(400).json({ success: false, message: 'ID tugas wajib disertakan.' });
    }

    const result = await submissionService.submitWork({
      tugas_id,
      studentId: req.user.id,
      uploadedFiles,
      externalLinksRaw: external_links,
      keepFilesRaw: keep_files,
    });

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};

const gradeWork = async (req, res, next) => {
  try {
    const { submissionId } = req.params;
    const { nilai, feedback } = req.body || {};

    const result = await submissionService.gradeWork({
      submissionId,
      nilai,
      feedback,
      asdosId: req.user.id,
      isAdmin: getRoles(req).includes('admin'),
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
};

const downloadFile = async (req, res, next) => {
  try {
    const { submissionId, fileIndex } = req.params;

    const filePayload = await submissionService.downloadFile({
      submissionId,
      fileIndex: fileIndex ?? 0,
      isView: req.query.view,
      requesterId: req.user.id,
      requesterRoles: getRoles(req),
    });

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.setHeader('Content-Type', filePayload.mimeType);
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition(filePayload.isInline ? 'inline' : 'attachment', filePayload.downloadFileName)
    );
    res.setHeader('Content-Length', filePayload.fileSize);

    const stream = fs.createReadStream(filePayload.filePath);
    stream.on('error', (err) => {
      console.error('Stream error:', err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, message: 'Gagal mengunduh berkas.' });
      } else {
        res.destroy();
      }
    });
    return stream.pipe(res);
  } catch (error) {
    return next(error);
  }
};

const deleteSubmissionFile = async (req, res, next) => {
  try {
    const { submissionId, fileIndex } = req.params;
    const result = await submissionService.deleteSubmissionFile({
      submissionId,
      fileIndex,
      userId: req.user.id,
      userRoles: getRoles(req),
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
};

const getSubmissionsByTask = async (req, res, next) => {
  try {
    const result = await submissionService.getSubmissionsByTask({
      taskId: req.params.taskId,
      userId: req.user.id,
      userRoles: getRoles(req),
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
};

const getMySubmission = async (req, res, next) => {
  try {
    const submission = await submissionService.getMySubmission({
      taskId: req.params.taskId,
      userId: req.user.id,
    });
    return res.json(submission);
  } catch (error) {
    return next(error);
  }
};

const getMySubmissionsForTasks = async (req, res, next) => {
  try {
    const { taskIds } = req.body || {};
    if (!Array.isArray(taskIds)) {
      return res.status(400).json({ success: false, message: 'Invalid taskIds' });
    }

    const statusMap = await submissionService.getMySubmissionsForTasks({ taskIds, studentId: req.user.id });
    return res.json(statusMap);
  } catch (error) {
    return next(error);
  }
};

const addComment = async (req, res, next) => {
  try {
    const result = await submissionService.addComment({
      submissionId: req.params.submissionId,
      text: req.body?.text,
      userId: req.user.id,
      userRoles: getRoles(req),
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
};

const deleteSubmission = async (req, res, next) => {
  try {
    const result = await submissionService.deleteSubmission({
      submissionId: req.params.submissionId,
      userId: req.user.id,
      userRoles: getRoles(req),
    });
    return res.json(result);
  } catch (error) {
    return next(error);
  }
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
