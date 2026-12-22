import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { getCleanFilename } from '../../utils/fileHelpers';
import { mapApiError, plainTextToEditorHtml } from '../../utils/errorHelpers';
import { motion } from 'framer-motion';
import ClassHeaderBanner from '../../components/ClassHeaderBanner';
import RichTextEditor, { MAX_TEXT_CHARS } from '../../components/RichTextEditor';
import RichTextRenderer from '../../components/RichTextRenderer';
import '../../assets/css/rich-text.css';

const API_BASE = api.defaults.baseURL || 'http://localhost:5001';

const EMPTY_TUGAS_FORM = {
    judul: '',
    deskripsi: '',
    tenggat_waktu: '',
    allow_external_links: true,
    max_files: 5,
    file: null,
};

// Date -> nilai input datetime-local (waktu lokal browser)
const toLocalInputValue = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

// Hitung jumlah karakter teks dari HTML editor
const getPlainTextLength = (html = '') => {
    if (!html) return 0;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent || '').trim().length;
};

const formatShortDate = (value) =>
    value ? new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '-';

const isHtmlTask = (task) => task?.deskripsi_format === 'html';

const SessionDetail = () => {
    const { id_pertemuan, id_praktikum } = useParams();
    const navigate = useNavigate();

    // Data States
    const [materials, setMaterials] = useState([]);
    const [tasks, setTasks] = useState([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('materi');

    // Detail Modal State
    const [showDetailModal, setShowDetailModal] = useState(false);
    const [selectedItem, setSelectedItem] = useState(null);
    const [selectedType, setSelectedType] = useState('materi');

    // Form States
    const [materiForm, setMateriForm] = useState({ judul: '', deskripsi: '', file: null });
    const [tugasForm, setTugasForm] = useState(EMPTY_TUGAS_FORM);
    const [editingTask, setEditingTask] = useState(null);
    const [deskripsiError, setDeskripsiError] = useState('');
    const [submitting, setSubmitting] = useState(false);
    // Dipakai sebagai key input file agar bisa dikosongkan setelah submit
    const [fileInputKey, setFileInputKey] = useState(0);

    // Dinaikkan untuk memuat ulang daftar materi & tugas setelah ada perubahan
    const [reloadKey, setReloadKey] = useState(0);
    const fetchContent = useCallback(() => setReloadKey((k) => k + 1), []);

    // Guard: verify user is actually enrolled as asdos in this specific class
    useEffect(() => {
        const verifyClassRole = async () => {
            try {
                const res = await api.get(`/api/users/my-class-role/${id_praktikum}`);
                const role = res.data?.role;
                if (role !== 'asdos' && role !== 'admin') {
                    navigate(`/mahasiswa/kelas/${id_praktikum}/session/${id_pertemuan}`, { replace: true });
                }
            } catch {
                navigate('/asdos/dashboard', { replace: true });
            }
        };
        verifyClassRole();
    }, [id_praktikum, id_pertemuan, navigate]);

    useEffect(() => {
        let isActive = true;
        const loadContent = async () => {
            try {
                const [resMateri, resTugas] = await Promise.all([
                    api.get(`/api/content/materi/session/${id_pertemuan}`),
                    api.get(`/api/content/tugas/session/${id_pertemuan}`)
                ]);
                if (!isActive) return;
                setMaterials(resMateri.data);
                setTasks(resTugas.data);
            } catch (err) {
                if (!isActive) return;
                const { title, message } = mapApiError(err, 'Gagal memuat materi & tugas sesi ini.');
                toast.error(`${title}: ${message}`);
            } finally {
                if (isActive) setLoading(false);
            }
        };
        loadContent();
        return () => {
            isActive = false;
        };
    }, [id_pertemuan, reloadKey]);

    // --- HANDLERS ---

    const handleShowDetail = (item, type) => {
        setSelectedItem(item);
        setSelectedType(type);
        setShowDetailModal(true);
    };

    const handleDeleteContentFile = async (e, category, id) => {
        e.stopPropagation();
        if (!window.confirm(`Apakah Anda yakin ingin menghapus berkas ${category} ini dari sistem?`)) return;
        try {
            await api.delete(`/api/admin/files/${category}/${id}/0`);
            toast.success(`Berkas ${category} berhasil dihapus.`);
            setShowDetailModal(false);
            fetchContent();
        } catch (err) {
            const { title, message } = mapApiError(err, `Gagal menghapus berkas ${category}.`);
            toast.error(`${title}: ${message}`);
        }
    };

    const handleMateriSubmit = async (e) => {
        e.preventDefault();
        const formData = new FormData();
        formData.append('pertemuan_id', id_pertemuan);
        formData.append('judul', materiForm.judul);
        formData.append('deskripsi', materiForm.deskripsi);
        if (materiForm.file) formData.append('files', materiForm.file);

        try {
            setSubmitting(true);
            await api.post('/api/content/materi', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            toast.success('Materi berhasil diupload!');
            setMateriForm({ judul: '', deskripsi: '', file: null });
            setFileInputKey((k) => k + 1);
            fetchContent();
        } catch (err) {
            const { title, message } = mapApiError(err, 'Upload materi gagal.');
            toast.error(`${title}: ${message}`);
        } finally {
            setSubmitting(false);
        }
    };

    const resetTugasForm = () => {
        setTugasForm(EMPTY_TUGAS_FORM);
        setEditingTask(null);
        setDeskripsiError('');
        setFileInputKey((k) => k + 1);
    };

    const handleStartEdit = (e, task) => {
        e.stopPropagation();
        setActiveTab('tugas');
        setEditingTask(task);
        setDeskripsiError('');
        setFileInputKey((k) => k + 1);
        setTugasForm({
            judul: task.judul || '',
            // Tugas lama (plain text) dikonversi ke HTML agar paragraf tetap terjaga di editor
            deskripsi: isHtmlTask(task) ? (task.deskripsi || '') : plainTextToEditorHtml(task.deskripsi || ''),
            tenggat_waktu: toLocalInputValue(task.tenggat_waktu),
            allow_external_links: task.allow_external_links ?? true,
            max_files: Number(task.max_files) || 5,
            file: null,
        });
    };

    const handleTugasSubmit = async (e) => {
        e.preventDefault();

        const textLength = getPlainTextLength(tugasForm.deskripsi);
        if (textLength === 0) {
            setDeskripsiError('Instruksi tugas wajib diisi.');
            return;
        }
        if (textLength > MAX_TEXT_CHARS) {
            setDeskripsiError(`Instruksi melebihi batas maksimal ${MAX_TEXT_CHARS.toLocaleString('id-ID')} karakter.`);
            return;
        }
        const deadline = new Date(tugasForm.tenggat_waktu);
        if (Number.isNaN(deadline.getTime())) {
            toast.error('Format deadline tidak valid.');
            return;
        }
        setDeskripsiError('');

        const formData = new FormData();
        formData.append('pertemuan_id', id_pertemuan);
        formData.append('judul', tugasForm.judul);
        formData.append('deskripsi', tugasForm.deskripsi);
        formData.append('deskripsi_format', 'html');
        // Kirim sebagai ISO (UTC) agar tidak bergeser zona waktu di server
        formData.append('tenggat_waktu', deadline.toISOString());
        formData.append('allow_external_links', String(tugasForm.allow_external_links));
        formData.append('max_files', String(tugasForm.max_files));
        if (tugasForm.file) formData.append('files', tugasForm.file);

        try {
            setSubmitting(true);
            if (editingTask) {
                await api.put(`/api/content/tugas/${editingTask._id}`, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
                toast.success('Perubahan tugas berhasil disimpan!');
            } else {
                await api.post('/api/content/tugas', formData, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
                toast.success('Tugas berhasil dibuat!');
            }
            resetTugasForm();
            fetchContent();
        } catch (err) {
            const { title, message } = mapApiError(err, editingTask ? 'Gagal menyimpan perubahan tugas.' : 'Gagal membuat tugas.');
            toast.error(`${title}: ${message}`);
        } finally {
            setSubmitting(false);
        }
    };

    const containerVariants = {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { staggerChildren: 0.1 } }
    };

    const itemVariants = {
        hidden: { opacity: 0, y: 20 },
        visible: { opacity: 1, y: 0 }
    };

    const formTitle = activeTab === 'materi'
        ? 'Upload Materi Baru'
        : (editingTask ? 'Edit Tugas & Instruksi' : 'Buat Tugas & Instruksi');

    return (
        <div className="container-fluid p-4">
            {/* HEADER BANNER */}
            <ClassHeaderBanner
                id_praktikum={id_praktikum}
                activeTab="Kelola Pertemuan & Modul"
                backUrl={`/asdos/kelas/${id_praktikum}/jadwal`}
                backLabel="Kembali ke Jadwal Sesi"
            />

            <motion.div variants={containerVariants} initial="hidden" animate="visible" className="row g-4">
                {/* LEFT COLUMN: CONTENT LIST */}
                <motion.div variants={itemVariants} className="col-lg-6">

                    {/* TABS */}
                    <ul className="nav nav-pills mb-4 gap-2 border-bottom border-light border-opacity-10 pb-3">
                        <li className="nav-item">
                            <button
                                className={`nav-link rounded-pill px-4 ${activeTab === 'materi' ? 'active bg-primary text-white fw-bold shadow' : 'text-light border border-light border-opacity-25'}`}
                                onClick={() => setActiveTab('materi')}
                                style={activeTab !== 'materi' ? { background: 'rgba(255,255,255,0.05)' } : {}}
                            >
                                <i className="bi bi-file-earmark-pdf me-2"></i>Materi ({materials.length})
                            </button>
                        </li>
                        <li className="nav-item">
                            <button
                                className={`nav-link rounded-pill px-4 ${activeTab === 'tugas' ? 'active bg-primary text-white fw-bold shadow' : 'text-light border border-light border-opacity-25'}`}
                                onClick={() => setActiveTab('tugas')}
                                style={activeTab !== 'tugas' ? { background: 'rgba(255,255,255,0.05)' } : {}}
                            >
                                <i className="bi bi-pencil-square me-2"></i>Tugas ({tasks.length})
                            </button>
                        </li>
                    </ul>

                    {/* LIST AREA */}
                    {loading ? <div className="text-center text-light py-5"><div className="spinner-border text-light" role="status"></div></div> : (
                        <div className="rounded-4 p-2">
                            <div className="list-group list-group-flush bg-transparent gap-2">
                                {activeTab === 'materi' ? (
                                    materials.length === 0 ? <div className="p-5 text-center text-light opacity-50"><i className="bi bi-inbox fs-1 d-block mb-3"></i>Belum ada materi.</div> :
                                        materials.map(m => (
                                            <div
                                                key={m._id}
                                                className="glass-card rounded-4 list-group-item bg-transparent border-bottom border-light border-opacity-10 p-4"
                                                style={{ cursor: 'pointer' }}
                                                onClick={() => handleShowDetail(m, 'materi')}
                                            >
                                                <div className="d-flex align-items-center">
                                                    <div className="bg-danger bg-opacity-25 p-3 rounded-4 text-white me-4 shadow-sm">
                                                        <i className="bi bi-file-earmark-pdf fs-3"></i>
                                                    </div>
                                                    <div className="min-w-0">
                                                        <h5 className="fw-bold text-white mb-1">{m.judul}</h5>
                                                        {m.attachments && m.attachments[0] && (
                                                            <div className="d-flex align-items-center gap-2 mt-2 flex-wrap">
                                                                <a
                                                                    href={`${API_BASE}/api/content/materi/${m._id}/download/0?view=true`}
                                                                    target="_blank" rel="noopener noreferrer"
                                                                    className="badge bg-light bg-opacity-25 text-white border border-light border-opacity-25 px-3 py-2 rounded-pill text-decoration-none d-inline-block"
                                                                    onClick={(e) => e.stopPropagation()}
                                                                >
                                                                    <i className="bi bi-paperclip me-2"></i>{getCleanFilename(m.attachments[0].filename)}
                                                                </a>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-danger btn-sm rounded-pill px-2 py-1 fw-bold"
                                                                    title="Hapus Berkas Materi"
                                                                    onClick={(e) => handleDeleteContentFile(e, 'materi', m._id)}
                                                                    style={{ fontSize: '0.75rem' }}
                                                                >
                                                                    <i className="bi bi-trash3 me-1"></i>Hapus
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                ) : (
                                    tasks.length === 0 ? <div className="p-5 text-center text-light opacity-50"><i className="bi bi-inbox fs-1 d-block mb-3"></i>Belum ada tugas.</div> :
                                        tasks.map(t => {
                                            const isEditingThis = editingTask?._id === t._id;
                                            return (
                                                <div
                                                    key={t._id}
                                                    className={`glass-card rounded-4 list-group-item bg-transparent border-bottom border-light border-opacity-10 p-4 ${isEditingThis ? 'border border-info' : ''}`}
                                                    style={{ cursor: 'pointer' }}
                                                    onClick={() => handleShowDetail(t, 'tugas')}
                                                >
                                                    <div className="d-flex justify-content-between align-items-start gap-3">
                                                        <div className="d-flex align-items-center min-w-0">
                                                            <div className="bg-warning bg-opacity-25 p-3 rounded-4 text-white me-3 shadow-sm flex-shrink-0">
                                                                <i className="bi bi-clipboard-check fs-3"></i>
                                                            </div>
                                                            <div className="min-w-0">
                                                                <h5 className="fw-bold text-white mb-1 text-truncate">{t.judul}</h5>
                                                                <div className="small text-light opacity-75">
                                                                    Deadline {formatShortDate(t.tenggat_waktu)}
                                                                    {' • '}{isHtmlTask(t) ? 'Rich Text' : 'Teks Biasa'}
                                                                    {t.attachments && t.attachments[0] && (
                                                                        <> • {getCleanFilename(t.attachments[0].filename)}</>
                                                                    )}
                                                                </div>
                                                                {t.attachments && t.attachments[0] && (
                                                                    <div className="d-flex align-items-center gap-2 mt-2 flex-wrap">
                                                                        <a
                                                                            href={`${API_BASE}/api/content/tugas/${t._id}/download/0?view=true`}
                                                                            target="_blank" rel="noopener noreferrer"
                                                                            className="badge bg-light bg-opacity-25 text-white border border-light border-opacity-25 px-3 py-2 rounded-pill text-decoration-none d-inline-block"
                                                                            onClick={(e) => e.stopPropagation()}
                                                                        >
                                                                            <i className="bi bi-paperclip me-2"></i>Buka Soal
                                                                        </a>
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-danger btn-sm rounded-pill px-2 py-1 fw-bold"
                                                                            title="Hapus Lampiran Tugas"
                                                                            onClick={(e) => handleDeleteContentFile(e, 'tugas', t._id)}
                                                                            style={{ fontSize: '0.75rem' }}
                                                                        >
                                                                            <i className="bi bi-trash3 me-1"></i>Hapus
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-info btn-sm rounded-pill px-3 fw-bold flex-shrink-0"
                                                            onClick={(e) => handleStartEdit(e, t)}
                                                            aria-label={`Edit tugas ${t.judul}`}
                                                        >
                                                            <i className="bi bi-pencil me-1"></i>Edit
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })
                                )}
                            </div>
                        </div>
                    )}
                </motion.div>

                {/* RIGHT COLUMN: FORM INPUT */}
                <motion.div variants={itemVariants} className="col-lg-6">
                    <div className="glass-card static rounded-4 overflow-hidden">
                        <div className="border-bottom border-light border-opacity-25 p-4 d-flex justify-content-between align-items-center gap-2">
                            <h5 className="fw-bold mb-0 text-white">{formTitle}</h5>
                            {activeTab === 'tugas' && editingTask && (
                                <span className="badge bg-info bg-opacity-25 text-info border border-info rounded-pill px-3 py-2 text-truncate" style={{ maxWidth: '50%' }}>
                                    {editingTask.judul}
                                </span>
                            )}
                        </div>
                        <div className="p-4">
                            {activeTab === 'materi' ? (
                                /* MATERI FORM */
                                <form onSubmit={handleMateriSubmit}>
                                    <div className="mb-4">
                                        <label htmlFor="materi-judul" className="form-label small fw-bold text-light opacity-75">Judul Materi</label>
                                        <input id="materi-judul" type="text" className="form-control" required placeholder="Cth: Slide Pertemuan 1"
                                            value={materiForm.judul} onChange={e => setMateriForm({ ...materiForm, judul: e.target.value })} />
                                    </div>
                                    <div className="mb-4">
                                        <label htmlFor="materi-deskripsi" className="form-label small fw-bold text-light opacity-75">Deskripsi</label>
                                        <textarea id="materi-deskripsi" className="form-control" rows="3" placeholder="Tambahkan penjelasan singkat..."
                                            value={materiForm.deskripsi} onChange={e => setMateriForm({ ...materiForm, deskripsi: e.target.value })}></textarea>
                                    </div>
                                    <div className="mb-4">
                                        <label htmlFor="materi-file" className="form-label small fw-bold text-light opacity-75">File (PDF/PPT)</label>
                                        <input key={`materi-${fileInputKey}`} id="materi-file" type="file" className="form-control" required
                                            onChange={e => setMateriForm({ ...materiForm, file: e.target.files[0] })} />
                                    </div>
                                    <button type="submit" disabled={submitting} className="btn btn-primary w-100 fw-bold border-0 py-2 rounded-3 shadow" style={{ background: 'linear-gradient(135deg, #0d6efd, #0dcaf0)', minHeight: '44px' }}>
                                        <i className="bi bi-cloud-arrow-up me-2"></i>{submitting ? 'Mengunggah...' : 'Upload Materi'}
                                    </button>
                                </form>
                            ) : (
                                /* TUGAS FORM */
                                <form onSubmit={handleTugasSubmit}>
                                    <div className="mb-4">
                                        <label htmlFor="tugas-judul" className="form-label small fw-bold text-light opacity-75">Judul Tugas</label>
                                        <input id="tugas-judul" type="text" className="form-control" required placeholder="Cth: Tugas Praktikum 1"
                                            value={tugasForm.judul} onChange={e => setTugasForm({ ...tugasForm, judul: e.target.value })} />
                                    </div>

                                    <div className="mb-4">
                                        <label id="tugas-instruksi-label" className="form-label small fw-bold text-light opacity-75">Instruksi Tugas</label>
                                        <RichTextEditor
                                            ariaLabelledBy="tugas-instruksi-label"
                                            value={tugasForm.deskripsi}
                                            onChange={(html) => {
                                                setTugasForm((prev) => ({ ...prev, deskripsi: html }));
                                                if (deskripsiError) setDeskripsiError('');
                                            }}
                                            error={deskripsiError}
                                            disabled={submitting}
                                        />
                                    </div>

                                    <div className="row g-3 mb-3">
                                        <div className="col-sm-7">
                                            <label htmlFor="tugas-deadline" className="form-label small fw-bold text-light opacity-75">Deadline</label>
                                            <input id="tugas-deadline" type="datetime-local" className="form-control" required
                                                value={tugasForm.tenggat_waktu} onChange={e => setTugasForm({ ...tugasForm, tenggat_waktu: e.target.value })} />
                                        </div>
                                        <div className="col-sm-5">
                                            <label htmlFor="tugas-max-files" className="form-label small fw-bold text-light opacity-75">Maks Berkas (1–5)</label>
                                            <select id="tugas-max-files" className="form-select"
                                                value={tugasForm.max_files}
                                                onChange={e => setTugasForm({ ...tugasForm, max_files: Number(e.target.value) })}>
                                                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} berkas</option>)}
                                            </select>
                                        </div>
                                    </div>

                                    <div className="form-check mb-4">
                                        <input id="tugas-allow-links" type="checkbox" className="form-check-input"
                                            checked={tugasForm.allow_external_links}
                                            onChange={e => setTugasForm({ ...tugasForm, allow_external_links: e.target.checked })} />
                                        <label htmlFor="tugas-allow-links" className="form-check-label small text-light">
                                            Izinkan tautan eksternal (GitHub, Google Drive, Figma, dll.)
                                        </label>
                                    </div>

                                    <div className="mb-4">
                                        <label htmlFor="tugas-file" className="form-label small fw-bold text-light opacity-75">
                                            Lampiran Soal {editingTask ? '(kosongkan jika tidak diganti)' : '(Opsional)'}
                                        </label>
                                        <input key={`tugas-${fileInputKey}`} id="tugas-file" type="file" className="form-control"
                                            onChange={e => setTugasForm({ ...tugasForm, file: e.target.files[0] || null })} />
                                        {editingTask?.attachments?.[0] && !tugasForm.file && (
                                            <div className="small text-light opacity-75 mt-1">
                                                <i className="bi bi-paperclip me-1"></i>Saat ini: {getCleanFilename(editingTask.attachments[0].filename)}
                                            </div>
                                        )}
                                    </div>

                                    <button type="submit" disabled={submitting} className="btn btn-primary w-100 fw-bold border-0 py-2 rounded-3 shadow" style={{ background: 'linear-gradient(135deg, #0d6efd, #0dcaf0)', minHeight: '44px' }}>
                                        <i className={`bi ${editingTask ? 'bi-save' : 'bi-send-check'} me-2`}></i>
                                        {submitting ? 'Menyimpan...' : (editingTask ? 'Simpan Perubahan Tugas' : 'Buat Tugas')}
                                    </button>
                                    {editingTask && (
                                        <button type="button" disabled={submitting} className="btn btn-outline-light w-100 fw-bold py-2 rounded-3 mt-2" style={{ minHeight: '44px' }} onClick={resetTugasForm}>
                                            Batal Edit
                                        </button>
                                    )}
                                </form>
                            )}
                        </div>
                    </div>
                </motion.div>
            </motion.div>

            {/* DETAIL MODAL */}
            {showDetailModal && selectedItem && (
                <div className="modal fade show d-block" tabIndex="-1" style={{ backdropFilter: 'blur(15px)' }} onClick={() => setShowDetailModal(false)}>
                    <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-content glass-card border-light border-opacity-25 shadow-lg rounded-4 overflow-hidden">
                            <div className="modal-header border-bottom border-light border-opacity-10 p-4" style={{ background: 'rgba(255,255,255,0.05)' }}>
                                <h4 className="modal-title fw-bold text-white d-flex align-items-center m-0">
                                    <div className={`p-2 rounded-circle me-3 ${selectedType === 'materi' ? 'bg-danger text-white bg-opacity-25' : 'bg-warning text-white bg-opacity-25'}`}>
                                        <i className={`bi ${selectedType === 'materi' ? 'bi-file-earmark-pdf' : 'bi-clipboard-check'} fs-4`}></i>
                                    </div>
                                    {selectedItem.judul}
                                </h4>
                                <button type="button" className="btn-close btn-close-white opacity-75" aria-label="Tutup" onClick={() => setShowDetailModal(false)}></button>
                            </div>
                            <div className="modal-body text-white p-4">
                                {selectedType === 'tugas' && selectedItem.tenggat_waktu && (
                                    <p className="text-warning fw-bold mb-3">
                                        <i className="bi bi-clock me-2"></i>Tenggat: {new Date(selectedItem.tenggat_waktu).toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'short' })}
                                    </p>
                                )}

                                <div className="mb-4">
                                    <h6 className="fw-bold text-info mb-3 text-uppercase small">
                                        {selectedType === 'tugas' ? 'Petunjuk Tugas' : 'Deskripsi'}
                                    </h6>
                                    {selectedType === 'tugas' ? (
                                        <div className="rich-text-surface">
                                            <RichTextRenderer content={selectedItem.deskripsi} format={selectedItem.deskripsi_format} />
                                        </div>
                                    ) : (
                                        <div className="opacity-75" style={{ whiteSpace: 'pre-wrap', lineHeight: '1.6' }}>
                                            {selectedItem.deskripsi || 'Tidak ada deskripsi.'}
                                        </div>
                                    )}
                                </div>

                                {selectedType === 'tugas' && (
                                    <div className="d-flex flex-wrap gap-2 mb-4 small">
                                        <span className="badge bg-light bg-opacity-10 border border-light border-opacity-25 rounded-pill px-3 py-2">
                                            Maks {selectedItem.max_files || 5} berkas
                                        </span>
                                        <span className="badge bg-light bg-opacity-10 border border-light border-opacity-25 rounded-pill px-3 py-2">
                                            Tautan eksternal: {(selectedItem.allow_external_links ?? true) ? 'diizinkan' : 'tidak diizinkan'}
                                        </span>
                                    </div>
                                )}

                                {selectedItem.attachments && selectedItem.attachments.length > 0 && (
                                    <div className="mb-2">
                                        <h6 className="fw-bold text-info mb-3 text-uppercase small">Berkas Soal / Lampiran</h6>
                                        <div className="d-flex align-items-center gap-2 flex-wrap">
                                            <a
                                                href={`${API_BASE}/api/content/${selectedType}/${selectedItem._id}/download/0?view=true`}
                                                target="_blank" rel="noopener noreferrer"
                                                className="btn btn-outline-light rounded-pill px-4 py-2 fw-bold d-inline-flex align-items-center"
                                            >
                                                <i className="bi bi-download me-2 fs-5"></i> Buka {getCleanFilename(selectedItem.attachments[0].filename)}
                                            </a>
                                            <button
                                                type="button"
                                                className="btn btn-danger rounded-pill px-3 py-2 fw-bold d-inline-flex align-items-center"
                                                onClick={(e) => handleDeleteContentFile(e, selectedType, selectedItem._id)}
                                            >
                                                <i className="bi bi-trash3 me-1"></i> Hapus Berkas
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div className="modal-footer border-0 p-4">
                                {selectedType === 'tugas' && (
                                    <button
                                        type="button"
                                        className="btn btn-outline-info fw-bold rounded-pill px-4"
                                        onClick={(e) => { setShowDetailModal(false); handleStartEdit(e, selectedItem); }}
                                    >
                                        <i className="bi bi-pencil me-1"></i>Edit Tugas
                                    </button>
                                )}
                                <button type="button" className="btn btn-light fw-bold rounded-pill px-5" onClick={() => setShowDetailModal(false)}>Tutup</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
};

export default SessionDetail;
