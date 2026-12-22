// server/models/nosql/Tugas.js
import { Schema, model } from 'mongoose';

const TugasSchema = new Schema({
  // THE LINK TO SQL:
  pertemuan_id: {
    type: Number, // SQL IDs are numbers (BigInt), so Number works here
    required: true,
    index: true,
  },

  judul: { type: String, required: true, trim: true },
  deskripsi: { type: String, default: '' },
  deskripsi_format: {
    type: String,
    enum: ['plain', 'html'],
    default: 'plain', // Backward compatible untuk dokumen tugas lama
  },
  tenggat_waktu: { type: Date, required: true }, // Deadline

  // Konfigurasi opsi pengumpulan (opsional & backward compatible)
  allow_external_links: { type: Boolean, default: true },
  max_files: { type: Number, default: 5, min: 1, max: 5 },

  // Lampiran soal dari Asdos
  attachments: [{
    filename: String,
    path: String,
    mimetype: String,
    size: Number,
  }],

  created_by: { type: Number, required: true }, // Store the Asdos User ID
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

export default model('Tugas', TugasSchema);
