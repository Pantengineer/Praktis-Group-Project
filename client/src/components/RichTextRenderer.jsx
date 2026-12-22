// client/src/components/RichTextRenderer.jsx
import React, { useMemo } from 'react';
import DOMPurify from 'dompurify';
import '../assets/css/rich-text.css';

const HTML_TAG_REGEX = /<\/?(p|br|h[1-3]|ul|ol|li|blockquote|pre|strong|b|em|i|u|s|del|a|code|hr)\b/i;
const SAFE_URL_REGEX = /^https?:\/\//i;

const PURIFY_CONFIG = {
  ALLOWED_TAGS: [
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
    'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'a', 'hr',
  ],
  ALLOWED_ATTR: ['href', 'target', 'rel'],
  ALLOWED_URI_REGEXP: SAFE_URL_REGEX,
};

// Hook DOMPurify bersifat global: daftarkan sekali saja.
let hookRegistered = false;
const ensureLinkSecurityHook = () => {
  if (hookRegistered) return;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName !== 'A') return;
    const href = node.getAttribute('href') || '';
    if (!SAFE_URL_REGEX.test(href)) {
      node.removeAttribute('href');
      node.removeAttribute('target');
      node.removeAttribute('rel');
    } else {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
  hookRegistered = true;
};

/**
 * Menampilkan instruksi tugas.
 * - format 'html' (atau konten yang terdeteksi HTML): disanitasi DOMPurify lalu dirender.
 * - format 'plain' / tugas lama: dirender sebagai teks biasa (pre-wrap), tanpa innerHTML.
 */
const RichTextRenderer = ({
  content = '',
  format,
  emptyText = 'Tidak ada instruksi khusus.',
  className = '',
}) => {
  const isRichHtml = useMemo(() => {
    if (!content || typeof content !== 'string') return false;
    if (format === 'plain') return false;
    if (format === 'html') return true;
    return HTML_TAG_REGEX.test(content);
  }, [content, format]);

  const sanitizedHtml = useMemo(() => {
    if (!isRichHtml) return '';
    ensureLinkSecurityHook();
    return DOMPurify.sanitize(content, PURIFY_CONFIG);
  }, [content, isRichHtml]);

  if (!content || !String(content).trim()) {
    return <p className={`text-light opacity-75 mb-0 ${className}`}>{emptyText}</p>;
  }

  if (!isRichHtml) {
    return (
      <div className={`rich-text-content ${className}`} style={{ whiteSpace: 'pre-wrap' }}>
        {content}
      </div>
    );
  }

  return (
    <div
      className={`rich-text-content ${className}`}
      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
    />
  );
};

export default RichTextRenderer;
