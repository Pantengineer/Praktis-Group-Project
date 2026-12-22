import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { getCleanFilename } from '../../utils/fileHelpers';
import { mapApiError, formatBytes, getFileTypeLabel, getSubmissionFiles } from '../../utils/errorHelpers';
import { openProtectedFile } from '../../utils/fileViewer';
import { motion } from 'framer-motion';
import ClassHeaderBanner from '../../components/ClassHeaderBanner';
import RichTextRenderer from '../../components/RichTextRenderer';
import MultiFormatUploader from '../../components/MultiFormatUploader';
import '../../assets/css/rich-text.css';

const API_BASE = api.defaults.baseURL || 'http://localhost:5001';
const EMPTY_LIST = [];

const formatDate = (dateString) => {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleString('id-ID', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
};

const getDisplayName = (file) => file.original_name || getCleanFilename(file.filename) || 'Berkas';

const TugasUpload = () => {
    const { id_praktikum, id_tugas } = useParams();

    const [task, setTask] = useState(null);
    const [submission, setSubmission] = useState(null);
    const [quota, setQuota] = useState(null);
    const [loading, setLoading] = useState(true);

    // Upload State
    const [uploading, setUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [serverError, setServerError] = useState(null);
    const [busyAction, setBusyAction] = useState(false);
    const [commentText, setCommentText] = useState('');

    const fetchQuota = useCallback(async () => {
        try {
            const res = await api.get('/api/submission/me/quota');
            setQuota(res.data);
        } catch {
            // Endpoint kuota opsional: jika gagal, bar kuota disembunyikan
            setQuota(null);
        }
    }, []);

    const fetchSubmission = useCallback(async () => {
        try {
            const subRes = await api.get(`/api/submission/me/${id_tugas}`);
            setSubmission(subRes.data);
        } catch (err) {
            if (err.response?.status !== 404) {
                const { title, message } = mapApiError(err, 'Gagal memuat status pengumpulan.');
                toast.error(`${title}: ${message}`);
            }
            setSubmission(null);
        }
    }, [id_tugas]);

    // Muat awal: detail tugas, lalu status pengumpulan & kuota
    useEffect(() => {
        let isActive = true;
        const loadInitial = async () => {
            try {
                const taskRes = await api.get(`/api/content/tugas/${id_tugas}`);
                if (!isActive) return;
                setTask(taskRes.data);
                await Promise.all([fetchSubmission(), fetchQuota()]);
            } catch (err) {
                if (!isActive) return;
                if (err.response?.status !== 404) {
                    const { title, message } = mapApiError(err, 'Gagal memuat informasi tugas.');
                    toast.error(`${title}: ${message}`);
                }
                setTask(null);
            } finally {
                if (isActive) setLoading(false);
            }
        };
        loadInitial();
        return () => {
            isActive = false;
        };
    }, [id_tugas, fetchSubmission, fetchQuota]);

    const refreshAfterChange = useCallback(async () => {
        await Promise.all([fetchSubmission(), fetchQuota()]);
    }, [fetchSubmission, fetchQuota]);

    // Data awal uploader (referensi stabil agar tidak memicu reset)
    const existingFiles = useMemo(() => (submission ? getSubmissionFiles(submission) : EMPTY_LIST), [submission]);
    const existingLinks = useMemo(
        () => (Array.isArray(submission?.external_links) ? submission.external_links : EMPTY_LIST),
        [submission]
    );
    const isMultiFileSubmission = Array.isArray(submission?.files) && submission.files.length > 0;

    // --- HANDLERS ---

    const handleSubmitUpload = async ({ newFiles, keepFileNames, externalLinks, isResubmit }) => {
        setServerError(null);
        setUploading(true);
        setUploadProgress(0);

        try {
            const formData = new FormData();
            formData.append('tugas_id', id_tugas);
            newFiles.forEach((file) => formData.append('files', file));
            formData.append('external_links', JSON.stringify(externalLinks));
            if (isResubmit) formData.append('keep_files', JSON.stringify(keepFileNames));

            await api.post('/api/submission', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
                onUploadProgress: (evt) => {
                    if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
                },
            });

            toast.success(isResubmit ? 'Pengumpulan berhasil diperbarui!' : 'Tugas berhasil dikumpulkan!');
            await refreshAfterChange();
            return true;
        } catch (err) {
            setServerError(mapApiError(err, 'Gagal mengunggah pengumpulan.'));
            return false;
        } finally {
            setUploading(false);
            setUploadProgress(0);
        }
    };

    const handleOpenSubmissionFile = async (file, idx) => {
        const endpoint = isMultiFileSubmission
            ? `/api/submission/${submission._id}/files/${idx}/download?view=true`
            : `/api/submission/${submission._id}/download?view=true`;
        const result = await openProtectedFile(endpoint, getDisplayName(file));
        if (!result.ok) toast.error(`${result.title}: ${result.message}`);
    };

    const handleDeleteSingleFile = async (file, idx) => {
        if (!submission) return;
        if (!window.confirm(`Hapus berkas "${getDisplayName(file)}" dari pengumpulan?`)) return;

        try {
            setBusyAction(true);
            const res = await api.delete(`/api/submission/${submission._id}/files/${idx}`);
            if (res.data?.deletedSubmission) {
                toast.success('Berkas terakhir dihapus. Pengumpulan dibatalkan.');
            } else {
                toast.success('Berkas berhasil dihapus.');
            }
            await refreshAfterChange();
        } catch (err) {
            const { title, message } = mapApiError(err, 'Gagal menghapus berkas.');
            toast.error(`${title}: ${message}`);
        } finally {
            setBusyAction(false);
        }
    };

    const handleDeleteSubmission = async () => {
        if (!submission) return;
        if (!window.confirm('Apakah Anda yakin ingin membatalkan pengumpulan dan menghapus semua berkas tugas ini?')) return;

        try {
            setBusyAction(true);
            await api.delete(`/api/submission/${submission._id}`);
            toast.success('Pengumpulan berhasil dibatalkan dan semua berkas dihapus.');
            setSubmission(null);
            setServerError(null);
            fetchQuota();
        } catch (err) {
            const { title, message } = mapApiError(err, 'Gagal menghapus pengumpulan.');
            toast.error(`${title}: ${message}`);
        } finally {
            setBusyAction(false);
        }
    };

    const handleSendComment = async () => {
        if (!commentText.trim() || !submission) return;

        try {
            await api.post(`/api/submission/${submission._id}/comment`, { text: commentText });
            setCommentText('');
            fetchSubmission();
        } catch (err) {
            const { title, message } = mapApiError(err, 'Gagal mengirim komentar.');
            toast.error(`${title}: ${message}`);
        }
    };

    const containerVariants = {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { staggerChildren: 0.08 } }
    };

    const itemVariants = {
        hidden: { opacity: 0, y: 15 },
        visible: { opacity: 1, y: 0 }
    };

    if (loading) {
        return (
            <div className="text-center py-5 text-light">
                <div className="spinner-border text-light" role="status">
                    <span className="visually-hidden">Loading tugas...</span>
                </div>
                <p className="opacity-75 mt-3 small">Memuat informasi tugas...</p>
            </div>
        );
    }

    if (!task) {
        return (
            <div className="glass-card static rounded-4 p-4 text-white text-center">
                <i className="bi bi-exclamation-circle fs-1 d-block mb-3 text-danger"></i>
                Tugas tidak ditemukan
            </div>
        );
    }

    const isClosed = new Date() > new Date(task.tenggat_waktu);
    const isGraded = submission?.nilai !== null && submission?.nilai !== undefined;
    const submittedFiles = existingFiles;
    const submittedLinks = existingLinks;
    const allowExternalLinks = task.allow_external_links ?? true;
    const maxFiles = Number(task.max_files) || 5;

    return (
        <div className="container-fluid px-0">
            {/* HEADER BANNER */}
            <ClassHeaderBanner
                id_praktikum={id_praktikum}
                activeTab={`Pengumpulan: ${task.judul}`}
                backUrl={`/mahasiswa/kelas/${id_praktikum}/tugas`}
                backLabel="Kembali ke Daftar Tugas"
            />

            <motion.div variants={containerVariants} initial="hidden" animate="visible" className="row g-4">
                {/* LEFT COLUMN: Task Details */}
                <motion.div variants={itemVariants} className="col-lg-7">
                    <div className="glass-card static rounded-4 p-4 mb-4">
                        <h5 className="fw-bold text-white mb-2 d-flex align-items-center">
                            <i className="bi bi-file-earmark-text me-2 text-info"></i>Petunjuk Tugas
                        </h5>

                        <p className="text-warning fw-bold small mb-3">
                            <i className="bi bi-clock me-2"></i>Tenggat: {formatDate(task.tenggat_waktu)}
                            {isClosed && <span className="badge bg-danger ms-2">Ditutup</span>}
                        </p>

                        <div className="rich-text-surface mb-4">
                            <RichTextRenderer
                                content={task.deskripsi}
                                format={task.deskripsi_format}
                                emptyText="Tidak ada deskripsi khusus."
                            />
                        </div>

                        {/* Task Attachments (Soal) */}
                        {task.attachments && task.attachments.length > 0 && (
                            <div>
                                <h6 className="fw-bold text-light mb-2">Berkas Soal / Lampiran</h6>
                                <div className="d-flex flex-column gap-2">
                                    {task.attachments.map((file, idx) => (
                                        <div
                                            key={file.filename || idx}
                                            className="mfu-file-row"
                                        >
                                            <div className="d-flex align-items-center gap-2 min-w-0">
                                                <span className="file-type-tag">{getFileTypeLabel(file.filename || '')}</span>
                                                <span className="mfu-file-name text-white fw-bold">{getCleanFilename(file.filename) || 'Berkas'}</span>
                                            </div>
                                            <a
                                                href={`${API_BASE}/api/content/tugas/${task._id}/download/${idx}?view=true`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn btn-outline-light btn-sm rounded-pill px-3 fw-bold flex-shrink-0"
                                            >
                                                Buka Soal <i className="bi bi-box-arrow-up-right ms-1"></i>
                                            </a>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* DISCUSSION THREAD / COMMENTS */}
                    {submission && (
                        <div className="glass-card static rounded-4 p-4">
                            <h5 className="fw-bold text-white mb-3 d-flex align-items-center">
                                <i className="bi bi-chat-left-text me-2 text-warning"></i>Diskusi & Feedback Asdos
                            </h5>

                            {submission.feedback && (
                                <div className="p-3 rounded-3 mb-3 border border-info border-opacity-50" style={{ background: 'rgba(13,202,240,0.08)' }}>
                                    <small className="fw-bold text-info d-block mb-1">Feedback Asdos</small>
                                    <p className="text-light mb-0 small" style={{ whiteSpace: 'pre-wrap' }}>{submission.feedback}</p>
                                </div>
                            )}

                            <div className="d-flex flex-column gap-3 mb-4 overflow-y-auto pe-2" style={{ maxHeight: '300px' }}>
                                {(!submission.comments || submission.comments.length === 0) ? (
                                    <div className="text-center py-4 text-light opacity-50 small">
                                        Belum ada komentar pada pengumpulan ini.
                                    </div>
                                ) : (
                                    submission.comments.map((c, idx) => (
                                        <div key={idx} className="p-3 rounded-3" style={{ background: 'rgba(255,255,255,0.04)' }}>
                                            <div className="d-flex justify-content-between align-items-center mb-1">
                                                <strong className="text-white small">{c.senderName || c.user_name || 'User'}</strong>
                                                <small className="text-light opacity-50" style={{ fontSize: '0.75rem' }}>
                                                    {(c.createdAt || c.created_at) ? new Date(c.createdAt || c.created_at).toLocaleString('id-ID', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) : ''}
                                                </small>
                                            </div>
                                            <p className="text-light opacity-75 mb-0 small" style={{ whiteSpace: 'pre-wrap' }}>{c.text}</p>
                                        </div>
                                    ))
                                )}
                            </div>

                            <div className="input-group">
                                <input
                                    type="text"
                                    className="form-control bg-dark text-white border-light border-opacity-25 shadow-none"
                                    placeholder="Tulis pesan atau pertanyaan..."
                                    aria-label="Tulis komentar"
                                    value={commentText}
                                    onChange={(e) => setCommentText(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleSendComment(); }}
                                />
                                <button
                                    className="btn btn-primary fw-bold px-4"
                                    type="button"
                                    onClick={handleSendComment}
                                    disabled={!commentText.trim()}
                                >
                                    <i className="bi bi-send me-1"></i> Kirim
                                </button>
                            </div>
                        </div>
                    )}
                </motion.div>

                {/* RIGHT COLUMN: Submission Status & Upload Form */}
                <motion.div variants={itemVariants} className="col-lg-5">
                    <div className="glass-card static rounded-4 p-4 mb-4">
                        <h5 className="fw-bold text-white mb-3 d-flex align-items-center">
                            <i className="bi bi-cloud-arrow-up me-2 text-success"></i>Pengumpulan Tugas
                        </h5>

                        {/* STATUS PENGUMPULAN */}
                        {submission && (
                            <div className="p-3 rounded-3 mb-4 border border-light border-opacity-10" style={{ background: 'rgba(255,255,255,0.04)' }}>
                                <div className="d-flex justify-content-between align-items-center mb-2 gap-2">
                                    <small className="text-light fw-bold text-uppercase" style={{ fontSize: '0.75rem' }}>Status Pengumpulan</small>
                                    {isGraded ? (
                                        <span className="badge bg-primary text-white border border-primary px-3 py-1 rounded-pill fw-bold">
                                            Nilai: {submission.nilai}/100
                                        </span>
                                    ) : submission.status === 'terlambat' ? (
                                        <span className="badge bg-warning bg-opacity-25 text-warning border border-warning px-3 py-1 rounded-pill fw-bold">
                                            Terlambat
                                        </span>
                                    ) : (
                                        <span className="badge bg-success bg-opacity-25 text-success border border-success px-3 py-1 rounded-pill fw-bold">
                                            Terkumpul
                                        </span>
                                    )}
                                </div>

                                <div className="text-light opacity-75 small mb-3">
                                    Waktu Kirim: {formatDate(submission.submitted_at)}
                                </div>

                                {submittedFiles.length > 0 && (
                                    <ul className="list-unstyled d-flex flex-column gap-2 mb-2">
                                        {submittedFiles.map((file, idx) => {
                                            const name = getDisplayName(file);
                                            return (
                                                <li key={file.filename || idx} className="mfu-file-row">
                                                    <button
                                                        type="button"
                                                        className="btn btn-link p-0 text-start text-decoration-none d-flex align-items-center gap-2 min-w-0 flex-grow-1"
                                                        onClick={() => handleOpenSubmissionFile(file, idx)}
                                                        aria-label={`Buka berkas ${name}`}
                                                    >
                                                        <span className="file-type-tag">{getFileTypeLabel(name)}</span>
                                                        <span className="min-w-0">
                                                            <span className="mfu-file-name d-block text-white">{name}</span>
                                                            {file.size ? <span className="mfu-file-meta">{formatBytes(file.size)}</span> : null}
                                                        </span>
                                                    </button>
                                                    {!isClosed && !isGraded && isMultiFileSubmission && (
                                                        <button
                                                            type="button"
                                                            className="mfu-icon-btn"
                                                            onClick={() => handleDeleteSingleFile(file, idx)}
                                                            disabled={busyAction || uploading}
                                                            aria-label={`Hapus berkas ${name}`}
                                                            title="Hapus berkas ini"
                                                        >
                                                            <i className="bi bi-trash3" aria-hidden="true"></i>
                                                        </button>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}

                                {submittedLinks.length > 0 && (
                                    <div className="d-flex flex-wrap gap-2 mb-2">
                                        {submittedLinks.map((link, idx) => (
                                            <a
                                                key={`${link.url}-${idx}`}
                                                href={link.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="file-chip is-link"
                                                title={link.url}
                                            >
                                                <i className="bi bi-link-45deg" aria-hidden="true"></i>
                                                <span className="file-chip-name">{link.label || link.url}</span>
                                            </a>
                                        ))}
                                    </div>
                                )}

                                {!isClosed && !isGraded && (
                                    <button
                                        type="button"
                                        onClick={handleDeleteSubmission}
                                        disabled={busyAction || uploading}
                                        className="btn btn-outline-danger btn-sm rounded-pill w-100 mt-2 fw-bold"
                                        style={{ minHeight: '36px' }}
                                    >
                                        <i className="bi bi-trash3 me-1"></i> Batal Kumpul & Hapus Semua Berkas
                                    </button>
                                )}
                            </div>
                        )}

                        {/* FORM UNGGAH / PERBARUI */}
                        {isClosed ? (
                            !submission && (
                                <div className="alert alert-danger bg-danger bg-opacity-25 text-white border border-danger border-opacity-25 rounded-3 mb-0" role="alert">
                                    Tenggat waktu pengumpulan tugas telah berakhir.
                                </div>
                            )
                        ) : isGraded ? (
                            <div className="alert alert-info bg-info bg-opacity-10 text-light border border-info border-opacity-25 rounded-3 mb-0 small">
                                Pengumpulan sudah dinilai sehingga tidak dapat diubah lagi.
                            </div>
                        ) : (
                            <div className={submission ? 'pt-3 border-top border-light border-opacity-10' : ''}>
                                {submission && (
                                    <h6 className="fw-bold text-light mb-3">Kirim Ulang / Perbarui Pengumpulan</h6>
                                )}
                                <MultiFormatUploader
                                    key={submission ? `${submission._id}-${submission.submitted_at}` : 'new'}
                                    existingFiles={isMultiFileSubmission ? existingFiles : EMPTY_LIST}
                                    existingLinks={existingLinks}
                                    allowExternalLinks={allowExternalLinks}
                                    maxFiles={maxFiles}
                                    quota={quota}
                                    isResubmit={Boolean(submission)}
                                    uploading={uploading}
                                    uploadProgress={uploadProgress}
                                    serverError={serverError}
                                    onClearServerError={() => setServerError(null)}
                                    onSubmit={handleSubmitUpload}
                                />
                            </div>
                        )}
                    </div>
                </motion.div>
            </motion.div>
        </div>
    );
};

export default TugasUpload;
