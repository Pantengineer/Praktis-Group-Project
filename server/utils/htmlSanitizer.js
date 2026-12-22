// server/utils/htmlSanitizer.js
import sanitizeHtml from 'sanitize-html';

export const MAX_INSTRUCTION_HTML_LENGTH = 20000;
export const MAX_INSTRUCTION_TEXT_LENGTH = 10000;

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
  'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'a', 'hr',
];

const SANITIZE_OPTIONS = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
  },
  allowedSchemes: ['http', 'https'],
  allowedSchemesByTag: {
    a: ['http', 'https'],
  },
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    a: (tagName, attribs) => {
      const href = (attribs.href || '').trim();
      if (!/^https?:\/\//i.test(href)) {
        // Tautan tidak aman (javascript:, data:, relatif) diubah jadi teks biasa
        return { tagName: 'span', attribs: {} };
      }
      return {
        tagName: 'a',
        attribs: { href, target: '_blank', rel: 'noopener noreferrer' },
      };
    },
  },
};

const STRIP_ALL_OPTIONS = { allowedTags: [], allowedAttributes: {} };

/**
 * Mengambil teks polos dari HTML untuk validasi isi kosong dan batas karakter.
 * Entity (&amp; dll.) didekode agar panjang dihitung seperti yang dilihat pengguna.
 */
export const extractPlainText = (html = '') => {
  if (typeof html !== 'string') return '';
  const stripped = sanitizeHtml(html, STRIP_ALL_OPTIONS)
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
  return stripped.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
};

/**
 * Mensanitasi instruksi tugas terhadap XSS dan memvalidasi panjangnya.
 * @param {string} rawInput
 * @param {{ required?: boolean, format?: 'html' | 'plain' }} options
 * @returns {{ sanitized: string, format: 'html' | 'plain', plainTextLength: number }}
 */
export const sanitizeTaskInstruction = (rawInput, options = {}) => {
  const { required = true, format = 'html' } = options;
  const normalizedFormat = format === 'plain' ? 'plain' : 'html';

  if (rawInput === undefined || rawInput === null) {
    if (required) throw { statusCode: 400, message: 'Instruksi tugas wajib diisi.' };
    return { sanitized: '', format: normalizedFormat, plainTextLength: 0 };
  }

  if (typeof rawInput !== 'string') {
    throw { statusCode: 400, message: 'Format instruksi tugas tidak valid.' };
  }

  if (normalizedFormat === 'plain') {
    // Teks polos disimpan apa adanya (tanpa tag); frontend merendernya sebagai teks, bukan HTML
    const cleanPlain = extractPlainTextKeepNewlines(rawInput);
    if (required && cleanPlain.length === 0) {
      throw { statusCode: 400, message: 'Instruksi tugas tidak boleh kosong.' };
    }
    if (cleanPlain.length > MAX_INSTRUCTION_TEXT_LENGTH) {
      throw {
        statusCode: 400,
        message: `Instruksi tugas melebihi batas maksimal ${MAX_INSTRUCTION_TEXT_LENGTH} karakter.`,
      };
    }
    return { sanitized: cleanPlain, format: 'plain', plainTextLength: cleanPlain.length };
  }

  const sanitized = sanitizeHtml(rawInput, SANITIZE_OPTIONS).trim();
  const plainText = extractPlainText(sanitized);

  if (required && plainText.length === 0) {
    throw { statusCode: 400, message: 'Instruksi tugas tidak boleh kosong.' };
  }

  if (sanitized.length > MAX_INSTRUCTION_HTML_LENGTH || plainText.length > MAX_INSTRUCTION_TEXT_LENGTH) {
    throw {
      statusCode: 400,
      message: `Instruksi tugas terlalu panjang (maksimal ${MAX_INSTRUCTION_TEXT_LENGTH} karakter teks).`,
    };
  }

  return { sanitized, format: 'html', plainTextLength: plainText.length };
};

// Teks polos: buang tag tapi pertahankan baris baru (paragraf instruksi lama)
const extractPlainTextKeepNewlines = (text) =>
  sanitizeHtml(text, STRIP_ALL_OPTIONS)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
