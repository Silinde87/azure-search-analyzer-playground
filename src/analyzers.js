// ─── Utilities ────────────────────────────────────────────────────────────────

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'may', 'might', 'must', 'can', 'not', 'no', 'nor', 'its', 'it', 'this',
  'that', 'these', 'those', 'each', 'both', 'few', 'more', 'most', 'other',
  'some', 'such', 'than', 'too', 'very', 'just', 'as', 'if', 'so', 'yet',
  'either', 'neither', 's',
])

/**
 * Strips HTML tags and decodes common HTML entities.
 * Simulates what should happen before indexing (and what DOES happen in Azure
 * Search's internal text extraction for certain field types).
 */
export function stripHtml(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&rsquo;/gi, "'")
    .replace(/&ldquo;/gi, '"')
    .replace(/&rdquo;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * standard.lucene / standard_v2 tokenizer:
 * splits on anything that is not an ASCII letter or digit.
 * Does NOT split at letter↔digit boundaries.
 */
function stdTokens(text) {
  return text.toLowerCase().split(/[^a-zA-Z0-9]+/).filter(Boolean)
}

/**
 * PatternReplaceCharFilter (alphanumeric_splitter):
 * Inserts a space at every letter↔digit boundary (in both directions).
 * This is the key transformation in product_code_analyzer.
 *
 * Pattern: ([a-zA-Z])([0-9])|([0-9])([a-zA-Z])
 * Replacement: $1$3 $2$4
 *
 * Works with 4 capture groups: groups 1+2 for letter→digit,
 * groups 3+4 for digit→letter. One pair will always be undefined.
 */
function applyCharFilter(text) {
  return text.replace(
    /([a-zA-Z])([0-9])|([0-9])([a-zA-Z])/g,
    (_, p1, p2, p3, p4) => (p1 ?? p3) + ' ' + (p2 ?? p4),
  )
}

// ─── Analyzer definitions ─────────────────────────────────────────────────────

export const ANALYZERS = {
  'standard.lucene': {
    label: 'standard.lucene',
    tag: 'actual',
    tagColor: '#dc2626',
    description:
      'Divide en letras y dígitos; no separa en el límite letra↔dígito. ' +
      '"TS93" → [ts93] ≠ "TS 93" → [ts, 93]. Root cause del bug.',
    tokenize: (text) => stdTokens(stripHtml(text)),
  },

  'simple': {
    label: 'simple',
    tag: null,
    description:
      'Divide en cualquier carácter no-letra. Descarta dígitos completamente. ' +
      '"TS93" → [ts], "DO_41127" → [do]. Peor que standard para códigos.',
    tokenize: (text) =>
      stripHtml(text)
        .toLowerCase()
        .split(/[^a-zA-Z]+/)
        .filter(Boolean),
  },

  'stop': {
    label: 'stop',
    tag: null,
    description:
      'Como simple + elimina stop words inglesas (the, and, for, is…). ' +
      'Igual de inútil para códigos de producto.',
    tokenize: (text) =>
      stripHtml(text)
        .toLowerCase()
        .split(/[^a-zA-Z]+/)
        .filter((t) => t && !STOP_WORDS.has(t)),
  },

  'whitespace': {
    label: 'whitespace',
    tag: null,
    description:
      'Divide solo en espacios en blanco. Case sensitive. No normaliza mayúsculas. ' +
      '"TS93" → [TS93] (sin split), "TS 93" → [TS, 93].',
    tokenize: (text) => stripHtml(text).split(/\s+/).filter(Boolean),
  },

  'keyword': {
    label: 'keyword',
    tag: null,
    description:
      'Todo el valor como un único token, sin ninguna transformación. ' +
      'Matching exacto y case sensitive. "ESA400" ≠ "esa400".',
    tokenize: (text) => {
      const t = stripHtml(text).trim()
      return t ? [t] : []
    },
  },

  'pattern': {
    label: 'pattern (\\W+)',
    tag: null,
    description:
      'Divide en caracteres no-word (\\W+). El underscore es \\w, NO es separador. ' +
      '"DO_1862" → [do_1862]. "TS93" → [ts93] (sin split en letra↔dígito).',
    tokenize: (text) =>
      stripHtml(text)
        .toLowerCase()
        .split(/\W+/)
        .filter(Boolean),
  },

  'standardasciifolding.lucene': {
    label: 'standardasciifolding.lucene',
    tag: null,
    description:
      'Como standard.lucene + normalización ASCII (é→e, ü→u, ñ→n, &rsquo;→). ' +
      'No resuelve el límite letra↔dígito.',
    tokenize: (text) =>
      stdTokens(
        stripHtml(text)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, ''),
      ),
  },

  'product_code_analyzer': {
    label: 'product_code_analyzer',
    tag: 'propuesto',
    tagColor: '#7c3aed',
    description:
      'CharFilter inserta espacio en límite letra↔dígito antes de tokenizar. ' +
      '"ESA400" y "ESA 400" producen los mismos tokens → [esa, 400]. Resuelve el bug.',
    tokenize: (text) => stdTokens(applyCharFilter(stripHtml(text))),
    // charFilter exposes the intermediate state for educational display
    charFilter: (text) => applyCharFilter(stripHtml(text)),
  },
}

export const ANALYZER_KEYS = Object.keys(ANALYZERS)
