// server/middleware/errorHandler.js
import multer from 'multer';

// eslint-disable-next-line no-unused-vars -- Express butuh 4 argumen untuk mengenali error handler
const errorHandler = (err, req, res, next) => {
  console.error('[Error Middleware]:', err?.message || err);

  // Error bawaan Multer
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        message: 'Ukuran berkas terlalu besar. Maksimal 10 MB per berkas.',
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        success: false,
        message: 'Jumlah berkas melebihi batas maksimal (maks 5 berkas) atau nama field unggahan tidak valid.',
      });
    }
    return res.status(400).json({
      success: false,
      message: `Gagal mengunggah berkas: ${err.message}`,
    });
  }

  // Disk server penuh
  if (err?.code === 'ENOSPC' || err?.message?.includes('ENOSPC')) {
    return res.status(507).json({
      success: false,
      message: 'Kapasitas penyimpanan server fisik telah penuh (ENOSPC). Harap hubungi Administrator.',
    });
  }

  // ObjectId MongoDB tidak valid (mis. /api/content/tugas/abc)
  if (err?.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'ID yang diberikan tidak valid.' });
  }

  // Body JSON tidak valid
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Format body JSON tidak valid.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Ukuran body request terlalu besar.' });
  }

  // Mendukung err.statusCode (baru) maupun err.status (service lama yang melempar { status, message })
  const rawStatus = Number(err?.statusCode || err?.status);
  const statusCode = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const message = err?.message || 'Internal Server Error';

  return res.status(statusCode).json({
    success: false,
    message,
    stack: process.env.NODE_ENV === 'development' ? err?.stack : undefined,
  });
};

export default errorHandler;
