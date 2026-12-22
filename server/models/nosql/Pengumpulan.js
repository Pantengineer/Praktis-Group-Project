// server/models/nosql/Pengumpulan.js
import { Schema, model } from 'mongoose';

const SubmittedFileSchema = new Schema({
  filename: { type: String, required: true },
  original_name: { type: String },
  path: { type: String, required: true },
  mimetype: { type: String },
  size: { type: Number, default: 0 },
  extension: { type: String },
  uploaded_at: { type: Date, default: Date.now },
}, { _id: false });

const ExternalLinkSchema = new Schema({
  url: { type: String, required: true, trim: true },
  label: { type: String, default: '', trim: true },
  added_at: { type: Date, default: Date.now },
}, { _id: false });

const PengumpulanSchema = new Schema({
  tugas_id: {
    type: Schema.Types.ObjectId,
    ref: 'Tugas',
    required: true,
    index: true,
  },

  student_id: {
    type: Number,
    required: true,
    index: true,
  },

  // Backward compatibility: dipertahankan untuk data lama & disinkronkan ke files[0]
  file: {
    filename: { type: String },
    path: { type: String },
    mimetype: String,
    size: Number,
  },

  // Multi-file submission (maks 5 file per pengumpulan)
  files: {
    type: [SubmittedFileSchema],
    default: [],
  },

  // Tautan eksternal (GitHub, Google Drive, demo, dll. — maks 5 link)
  external_links: {
    type: [ExternalLinkSchema],
    default: [],
  },

  status: {
    type: String,
    enum: ['diserahkan', 'dinilai', 'terlambat'],
    default: 'diserahkan',
  },

  nilai: {
    type: Number,
    min: 0,
    max: 100,
  },

  feedback: {
    type: String,
    default: '',
  },

  comments: [{
    senderId: { type: Number, required: true },
    senderName: { type: String, required: true },
    text: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  }],

  submitted_at: { type: Date, default: Date.now },
  graded_by: Number,
  graded_at: Date,
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});

// Compound index to prevent duplicate submissions
PengumpulanSchema.index({ tugas_id: 1, student_id: 1 }, { unique: true });

export default model('Pengumpulan', PengumpulanSchema);
