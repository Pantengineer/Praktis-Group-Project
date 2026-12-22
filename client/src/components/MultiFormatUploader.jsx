// client/src/components/MultiFormatUploader.jsx
// State awal diambil dari props. Untuk mereset form setelah data submission berubah,
// parent memberi `key` baru (mis. berdasarkan submission._id + submitted_at).
import React, { useRef, useState } from 'react';
import { getCleanFilename } from '../utils/fileHelpers';
import { formatBytes, getFileTypeLabel } from '../utils/errorHelpers';
import '../assets/css/rich-text.css';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_TOTAL_REQUEST_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_LINKS = 5;
const EMPTY_LIST = [];

const ALLOWED_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.txt', '.md',
  '.ppt', '.pptx', '.xls', '.xlsx', '.csv',
  '.png', '.jpg', '.jpeg', '.webp',
  '.zip',
  '.json', '.py', '.c', '.cpp', '.h', '.java', '.sql', '.css', '.xml',
];

const BLOCKED_EXTENSIONS = [
  '.exe', '.msi', '.dll', '.bat', '.cmd', '.sh', '.ps1', '.php', '.js', '.mjs',
  '.cjs', '.ts', '.jsx', '.tsx', '.html', '.htm', '.svg', '.jar', '.apk',
];

const FORMAT_LINE = 'PDF DOCX TXT MD PPTX XLSX CSV PNG JPG WEBP ZIP PY JAVA C++ JSON SQL';

const getExtension = (filename = '') => {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? `.${parts.pop()}` : '';
};

const MultiFormatUploader = ({
  existingFiles = EMPTY_LIST,
  existingLinks = EMPTY_LIST,
  allowExternalLinks = true,
  maxFiles = 5,
  quota = null,
  isResubmit = false,
  uploading = false,
  uploadProgress = 0,
  serverError = null,
  onClearServerError,
  onSubmit,
}) => {
  const fileInputRef = useRef(null);

  const [keptFiles, setKeptFiles] = useState(existingFiles);
  const [newFiles, setNewFiles] = useState([]);
  const [links, setLinks] = useState(existingLinks);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkLabelInput, setLinkLabelInput] = useState('');
  const [clientError, setClientError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const totalFilesCount = keptFiles.length + newFiles.length;
  const newFilesTotalBytes = newFiles.reduce((sum, f) => sum + (f.size || 0), 0);
  const isFull = totalFilesCount >= maxFiles;
  const dropDisabled = uploading || isFull;

  const clearErrors = () => {
    setClientError('');
    onClearServerError?.();
  };

  const validateAndAddFiles = (incomingList) => {
    clearErrors();
    const incoming = Array.from(incomingList || []);
    if (incoming.length === 0) return;

    const accepted = [];
    const errors = [];
    let runningCount = totalFilesCount;
    let runningNewBytes = newFilesTotalBytes;

    for (const file of incoming) {
      const ext = getExtension(file.name);

      if (!ext || BLOCKED_EXTENSIONS.includes(ext)) {
        errors.push(`"${file.name}" diblokir demi keamanan.`);
        continue;
      }
      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        errors.push(`Format "${ext}" pada "${file.name}" tidak didukung.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        errors.push(`"${file.name}" melebihi batas 10 MB per berkas (${formatBytes(file.size)}).`);
        continue;
      }
      if (newFiles.some((f) => f.name === file.name && f.size === file.size)) continue;
      if (runningCount + 1 > maxFiles) {
        errors.push(`Maksimal ${maxFiles} berkas per pengumpulan (termasuk berkas tersimpan).`);
        break;
      }
      if (runningNewBytes + file.size > MAX_TOTAL_REQUEST_BYTES) {
        errors.push('Total ukuran berkas baru melebihi batas 25 MB dalam satu kali kirim.');
        break;
      }

      accepted.push(file);
      runningCount += 1;
      runningNewBytes += file.size;
    }

    if (accepted.length > 0) setNewFiles((prev) => [...prev, ...accepted]);
    if (errors.length > 0) setClientError(errors.join(' '));
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (dropDisabled) return;
    validateAndAddFiles(e.dataTransfer.files);
  };

  const openFilePicker = () => {
    if (!dropDisabled) fileInputRef.current?.click();
  };

  const handleAddLink = () => {
    clearErrors();
    const trimmedUrl = linkUrlInput.trim();
    if (!trimmedUrl) return;

    if (links.length >= MAX_LINKS) {
      setClientError(`Maksimal ${MAX_LINKS} tautan eksternal per pengumpulan.`);
      return;
    }
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setClientError('Tautan eksternal wajib diawali http:// atau https://');
      return;
    }

    let parsed;
    try {
      parsed = new URL(trimmedUrl);
    } catch {
      setClientError('Format URL tautan eksternal tidak valid.');
      return;
    }

    const normalized = parsed.toString();
    if (links.some((l) => l.url === normalized)) {
      setClientError('Tautan tersebut sudah ditambahkan.');
      return;
    }

    setLinks((prev) => [...prev, { url: normalized, label: linkLabelInput.trim() || parsed.hostname }]);
    setLinkUrlInput('');
    setLinkLabelInput('');
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    clearErrors();

    if (totalFilesCount === 0 && links.length === 0) {
      setClientError('Pilih minimal satu berkas atau tambahkan minimal satu tautan eksternal.');
      return;
    }

    const ok = await onSubmit({
      newFiles,
      keepFileNames: keptFiles.map((f) => f.filename),
      externalLinks: links,
      isResubmit,
    });

    if (ok) setNewFiles([]);
  };

  const quotaPct = Number(quota?.usedPercentage) || 0;
  const quotaBarClass = quotaPct >= 90 ? 'bg-danger' : quotaPct >= 75 ? 'bg-warning' : 'bg-info';
  const errorMessage = clientError || serverError?.message;
  const errorTitle = clientError ? null : serverError?.title;

  return (
    <form onSubmit={handleFormSubmit} noValidate>
      {/* KUOTA AKUN (100 MB) */}
      {quota && (
        <div className="mb-3">
          <div className="d-flex justify-content-between align-items-center small mb-1">
            <span className="fw-bold text-white">Kuota Akun</span>
            <span className="text-light">
              {quota.usedMB} MB / {quota.maxQuotaMB} MB (sisa {quota.remainingMB} MB)
            </span>
          </div>
          <div className="progress bg-dark bg-opacity-50" style={{ height: '6px' }}>
            <div
              className={`progress-bar ${quotaBarClass}`}
              role="progressbar"
              aria-label="Penggunaan kuota akun"
              style={{ width: `${Math.min(quotaPct, 100)}%` }}
              aria-valuenow={quotaPct}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        </div>
      )}

      {/* INLINE ERROR (klien atau server) — daftar berkas yang valid tetap dipertahankan */}
      {errorMessage && (
        <div className="mfu-error-alert mb-3" role="alert">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <div className="min-w-0">
              {errorTitle && (
                <div className="fw-bold mb-1">
                  <i className="bi bi-exclamation-triangle-fill text-warning me-2" aria-hidden="true"></i>
                  {errorTitle}
                </div>
              )}
              <div>
                {!errorTitle && (
                  <i className="bi bi-exclamation-triangle-fill text-warning me-2" aria-hidden="true"></i>
                )}
                {errorMessage}
              </div>
            </div>
            <button
              type="button"
              className="btn-close btn-close-white btn-sm flex-shrink-0"
              aria-label="Tutup pesan kesalahan"
              onClick={clearErrors}
            />
          </div>
        </div>
      )}

      {/* DROPZONE */}
      <div
        role="button"
        tabIndex={dropDisabled ? -1 : 0}
        aria-disabled={dropDisabled}
        aria-label="Area unggah berkas tugas. Tekan Enter untuk memilih berkas, atau seret berkas ke sini."
        className={`mfu-dropzone mb-3 ${isDragging ? 'is-dragging' : ''} ${dropDisabled ? 'is-disabled' : ''}`}
        onClick={openFilePicker}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openFilePicker();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dropDisabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ALLOWED_EXTENSIONS.join(',')}
          className="d-none"
          tabIndex={-1}
          disabled={dropDisabled}
          onChange={(e) => {
            validateAndAddFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="fw-bold text-white mb-1">
          <i className="bi bi-cloud-arrow-up text-info me-2" aria-hidden="true"></i>
          {isFull ? `Batas ${maxFiles} berkas tercapai` : 'Seret & lepas berkas, atau klik memilih'}
        </div>
        <div className="small text-light mb-2">
          Maks {maxFiles} berkas ({totalFilesCount}/{maxFiles}) • 10 MB/file • 25 MB total
        </div>
        <div className="mfu-formats">{FORMAT_LINE}</div>
      </div>

      {/* BERKAS DIPILIH: tersimpan (resubmit) + baru */}
      {totalFilesCount > 0 && (
        <div className="mb-3">
          <div className="small fw-bold text-white mb-2">Berkas Dipilih</div>
          <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
            {keptFiles.map((f) => {
              const name = f.original_name || getCleanFilename(f.filename);
              return (
                <li key={`kept-${f.filename}`} className="mfu-file-row">
                  <div className="d-flex align-items-center gap-2 min-w-0">
                    <span className="file-type-tag">{getFileTypeLabel(name)}</span>
                    <span className="mfu-file-name" title={name}>{name}</span>
                    <small className="mfu-file-meta text-nowrap">
                      {f.size ? `• ${formatBytes(f.size)} ` : ''}• Tersimpan
                    </small>
                  </div>
                  <button
                    type="button"
                    className="mfu-icon-btn"
                    title="Buang berkas ini saat mengirim ulang"
                    aria-label={`Buang berkas tersimpan ${name}`}
                    disabled={uploading}
                    onClick={() => {
                      setKeptFiles((prev) => prev.filter((k) => k.filename !== f.filename));
                      clearErrors();
                    }}
                  >
                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                  </button>
                </li>
              );
            })}
            {newFiles.map((file, idx) => (
              <li key={`new-${file.name}-${file.size}`} className="mfu-file-row">
                <div className="d-flex align-items-center gap-2 min-w-0">
                  <span className="file-type-tag">{getFileTypeLabel(file.name)}</span>
                  <span className="mfu-file-name" title={file.name}>{file.name}</span>
                  <small className="mfu-file-meta text-nowrap">
                    • {formatBytes(file.size)} • Siap diunggah
                  </small>
                </div>
                <button
                  type="button"
                  className="mfu-icon-btn"
                  title="Batal unggah berkas ini"
                  aria-label={`Batal unggah berkas ${file.name}`}
                  disabled={uploading}
                  onClick={() => {
                    setNewFiles((prev) => prev.filter((_, i) => i !== idx));
                    clearErrors();
                  }}
                >
                  <i className="bi bi-x-lg" aria-hidden="true"></i>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* TAUTAN EKSTERNAL */}
      {allowExternalLinks && (
        <div className="mb-3">
          <label htmlFor="mfu-link-url" className="form-label small fw-bold text-white mb-2">
            Tautan Eksternal (maks {MAX_LINKS})
          </label>
          <div className="d-flex flex-wrap gap-2 mb-2">
            <input
              id="mfu-link-url"
              type="url"
              className="form-control form-control-sm flex-grow-1"
              style={{ minWidth: '180px', flexBasis: '55%' }}
              placeholder="https://github.com/..."
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddLink();
                }
              }}
              disabled={uploading || links.length >= MAX_LINKS}
            />
            <input
              type="text"
              className="form-control form-control-sm"
              style={{ flex: '1 1 110px' }}
              placeholder="Label"
              maxLength={100}
              value={linkLabelInput}
              onChange={(e) => setLinkLabelInput(e.target.value)}
              disabled={uploading || links.length >= MAX_LINKS}
              aria-label="Label tautan eksternal (opsional)"
            />
            <button
              type="button"
              className="btn btn-primary btn-sm rounded-pill px-4 fw-bold"
              onClick={handleAddLink}
              disabled={uploading || !linkUrlInput.trim() || links.length >= MAX_LINKS}
            >
              Tambah
            </button>
          </div>

          {links.length > 0 && (
            <ul className="list-unstyled d-flex flex-column gap-1 mb-0">
              {links.map((item) => (
                <li key={item.url} className="d-flex align-items-center justify-content-between gap-2 min-w-0">
                  <span className="mfu-link-item text-truncate" title={item.url}>
                    <i className="bi bi-box-arrow-up-right" aria-hidden="true"></i>
                    <span className="text-truncate">
                      {item.label || 'Tautan'} — {item.url}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="mfu-icon-btn"
                    aria-label={`Hapus tautan ${item.label || item.url}`}
                    disabled={uploading}
                    onClick={() => setLinks((prev) => prev.filter((l) => l.url !== item.url))}
                  >
                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* PROGRESS UPLOAD */}
      {uploading && (
        <div className="mb-3">
          <div className="small text-light mb-1">Mengunggah pengumpulan... {uploadProgress}%</div>
          <div className="progress bg-dark bg-opacity-50" style={{ height: '8px' }}>
            <div
              className="progress-bar progress-bar-striped progress-bar-animated bg-info"
              role="progressbar"
              aria-label="Progres unggahan"
              style={{ width: `${uploadProgress}%` }}
              aria-valuenow={uploadProgress}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        </div>
      )}

      <button
        type="submit"
        className="btn btn-primary rounded-pill fw-bold w-100 py-2 d-flex align-items-center justify-content-center gap-2"
        style={{ minHeight: '44px' }}
        disabled={uploading || (totalFilesCount === 0 && links.length === 0)}
      >
        {uploading ? (
          <>
            <span className="spinner-border spinner-border-sm" aria-hidden="true"></span>
            <span>Mengunggah... ({uploadProgress}%)</span>
          </>
        ) : (
          <span>{isResubmit ? 'Perbarui Pengumpulan' : 'Kumpulkan Tugas'}</span>
        )}
      </button>
    </form>
  );
};

export default MultiFormatUploader;
