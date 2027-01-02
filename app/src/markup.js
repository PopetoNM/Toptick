// Preserve literal > operators in the Pine highlighter's serialized source.
export const escapeCode = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;')

// For HTML/SVG text and double-quoted attributes, including user-entered labels.
export const escapeHtml = (value) => escapeCode(value).replaceAll('>', '&gt;')
