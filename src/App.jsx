import { useState, useMemo } from 'react'
import { ANALYZERS, ANALYZER_KEYS } from './analyzers'

// ─── Product data (raw, as stored in Azure Search index) ─────────────────────
// Descriptions contain HTML — stripped before tokenizing, as should happen in
// a clean indexing pipeline.

const PRODUCTS = [
  {
    product_id: 'DO_1862',
    name: 'ESA400',
    description:
      '<p><strong>Fine Frame Full Breakout Automatic Sliding Door&nbsp;</strong></p>\n\n' +
      '<p>For elegant and upscale applications, the ESA400 Fine Frame is a perfect marriage of beauty ' +
      'and functionality. Including full breakout capability, the ESA400 combines full view aesthetics ' +
      'with excellent weather-sealing qualities. It&rsquo;s ideal for interior or exterior applications ' +
      'such as high-end retail stores or modern office buildings.</p>',
    summary:
      'ESA400 - Stylish automatic sliding door system with weather sealing for interior or exterior entrance applications (full breakout)',
  },
  {
    product_id: 'DO_1998',
    name: 'EM Series',
    description:
      '<p><strong>Electromagnetic Door Holders</strong></p>\n\n' +
      '<p>The EM Series electromagnetic door holders with dual voltage capability and an adjustable ' +
      'catch plate provide versatility for varying applications. Add-on catch plate extensions further ' +
      'enhance its flexibility.</p>\n\n<p>Door holders ANSI/BHMA certified.</p>',
    summary:
      'EM Series - Electromagnetic door holders with dual voltage capability for superior reliability & versatility in varying applications | ANSI/BHMA certified',
  },
  {
    product_id: 'DO_2009',
    name: 'RS 120 / DRS 120',
    description:
      '<p><strong>Hardware for Manual Sliding Door Systems</strong></p>\n\n' +
      '<p>dormakaba&nbsp;offers a comprehensive line of Hardware for Manual Sliding Door Systems ' +
      'including RS 120 / RS 120 Syncro&nbsp;and&nbsp;DRS 120 designed to meet a wide range of ' +
      'application needs.</p>',
    summary:
      'RS 120 / DRS 120 - Hardware for manual sliding door systems that meet a wide range of applications with unmatched durability',
  },
  {
    // Caso B del bug: nombre almacenado SIN espacio.
    // Con standard.lucene: "IS5800" → [is5800]. Query "IS 5800" → [is, 5800] → NO MATCH.
    // Con product_code_analyzer: "IS5800" → char filter → "IS 5800" → [is, 5800]. Query "IS 5800" → [is, 5800] → MATCH.
    product_id: 'KA_71851',
    name: 'IS5800',
    description:
      '<p><strong>Electronic Access Control System</strong></p>\n\n' +
      '<p>The IS5800 is a high-security electronic locking system designed for office buildings ' +
      'and critical infrastructure. It supports multi-factor authentication and integrates ' +
      'seamlessly with existing access management platforms.</p>',
    summary:
      'IS5800 - High-security electronic access control system with multi-factor authentication for offices and critical infrastructure',
  },
  {
    // Edge case dígito→letra: "B2B" tiene dos límites (B→2 y 2→B).
    // Con product_code_analyzer: "B2B" → char filter → "B 2 B" → [b, 2, b].
    // El token "2" es ruido, pero con searchMode:all y query "B2B" → [b,2,b] → funciona.
    // Demuestra el trade-off documentado en la sección 3 del azure-search-index-configuration.md.
    product_id: 'DK_804',
    name: 'B2B Access Panel',
    description:
      '<p><strong>Commercial Grade Access Panel for B2B Installations</strong></p>\n\n' +
      '<p>The B2B Access Panel is engineered for high-traffic commercial environments. ' +
      'Its modular design allows integration with third-party security systems, ' +
      'making it the preferred choice for large-scale B2B deployments.</p>',
    summary:
      'B2B Access Panel - Modular commercial access panel for high-traffic environments and large-scale B2B security installations',
  },
]

const SEARCHABLE_FIELDS = ['product_id', 'name', 'description', 'summary']

// Preset queries chosen to demonstrate specific analyzer behaviors
const PRESETS = [
  { label: 'ESA400',    hint: 'Caso A — dato con espacio ("ESA 400"), query sin espacio' },
  { label: 'ESA 400',  hint: 'Caso A inverso — dato sin espacio ("ESA400"), query con espacio' },
  { label: 'IS5800',   hint: 'Caso B — dato sin espacio ("IS5800"), query sin espacio' },
  { label: 'IS 5800',  hint: 'Caso B — dato sin espacio ("IS5800"), query CON espacio → falla en standard.lucene' },
  { label: 'RS 120',   hint: 'Nombre con espacio y slash' },
  { label: 'RS120',    hint: 'Mismo producto, sin espacio — ¿coincide?' },
  { label: 'B2B',      hint: 'Edge case dígito→letra: product_code_analyzer genera [b,2,b]' },
  { label: 'DO_1862',  hint: 'Product ID con underscore' },
  { label: 'DO1862',   hint: 'Product ID sin underscore — combinar con searchMode:all' },
]

const MAX_TOKENS = 28
const MAX_TOKEN_CHARS = 52

function truncate(str) {
  return str.length > MAX_TOKEN_CHARS ? str.slice(0, MAX_TOKEN_CHARS) + '…' : str
}

// ─── TokenPill ────────────────────────────────────────────────────────────────

function TokenPill({ token, isMatch, inactive }) {
  const style = {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: 4,
    fontSize: 12,
    fontFamily: 'monospace',
    margin: '2px 3px 2px 0',
    ...(inactive
      ? { background: '#f1f5f9', color: '#94a3b8' }
      : isMatch
      ? { background: '#16a34a', color: '#fff', fontWeight: 700 }
      : { background: '#e2e8f0', color: '#475569' }),
  }
  return <span style={style}>{truncate(token)}</span>
}

// ─── FieldRow ─────────────────────────────────────────────────────────────────

function FieldRow({ field, value, analyzerKey, queryTokenSet, hasQuery }) {
  const analyzer = ANALYZERS[analyzerKey]

  const tokens = useMemo(
    () => analyzer.tokenize(value),
    [value, analyzerKey], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const charOut = useMemo(
    () => (analyzer.charFilter ? analyzer.charFilter(value) : null),
    [value, analyzerKey], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const shown = tokens.slice(0, MAX_TOKENS)
  const extra = tokens.length - shown.length
  const fieldHasMatch = hasQuery && shown.some((t) => queryTokenSet.has(t))

  return (
    <div style={{ display: 'flex', gap: 10, marginBottom: 9, alignItems: 'flex-start' }}>
      {/* Field label */}
      <div
        style={{
          minWidth: 82,
          fontSize: 10,
          fontWeight: 700,
          color: '#94a3b8',
          textTransform: 'uppercase',
          letterSpacing: '0.07em',
          paddingTop: 4,
          flexShrink: 0,
        }}
      >
        {field}
      </div>

      {/* Tokens + optional char filter intermediate */}
      <div style={{ flex: 1 }}>
        {charOut && charOut !== value && (
          <div style={{ fontSize: 11, fontFamily: 'monospace', color: '#7c3aed', marginBottom: 3 }}>
            <span style={{ color: '#94a3b8' }}>char filter → </span>
            <span>
              {charOut.length > 80 ? charOut.slice(0, 80) + '…' : charOut}
            </span>
          </div>
        )}
        <div>
          {shown.map((token, i) => (
            <TokenPill
              key={`${token}-${i}`}
              token={token}
              isMatch={hasQuery && queryTokenSet.has(token)}
              inactive={!hasQuery}
            />
          ))}
          {extra > 0 && (
            <span style={{ fontSize: 11, color: '#94a3b8', marginLeft: 2 }}>
              +{extra} más
            </span>
          )}
        </div>
      </div>

      {/* Per-field match indicator */}
      <div style={{ width: 18, paddingTop: 3, flexShrink: 0, textAlign: 'center' }}>
        {hasQuery && fieldHasMatch && (
          <span title={`Match en campo "${field}"`} style={{ fontSize: 14 }}>✅</span>
        )}
      </div>
    </div>
  )
}

// ─── ProductCard ──────────────────────────────────────────────────────────────

function ProductCard({ product, analyzerKey, queryTokenSet, queryTokens, hasQuery, searchMode }) {
  const analyzer = ANALYZERS[analyzerKey]

  const productMatches = useMemo(() => {
    if (!hasQuery) return false
    if (searchMode === 'all') {
      // AND: all query tokens must appear somewhere across all fields combined
      const allDocTokens = new Set()
      SEARCHABLE_FIELDS.forEach((field) =>
        analyzer.tokenize(product[field] || '').forEach((t) => allDocTokens.add(t)),
      )
      return queryTokens.every((t) => allDocTokens.has(t))
    }
    // OR: any query token in any field
    return SEARCHABLE_FIELDS.some((field) =>
      analyzer.tokenize(product[field] || '').some((t) => queryTokenSet.has(t)),
    )
  }, [product, analyzerKey, queryTokenSet, queryTokens, hasQuery, searchMode]) // eslint-disable-line react-hooks/exhaustive-deps

  const borderColor = !hasQuery ? '#e2e8f0' : productMatches ? '#16a34a' : '#fca5a5'

  return (
    <div
      style={{
        background: '#fff',
        borderRadius: 10,
        border: `2px solid ${borderColor}`,
        padding: '16px 20px',
        marginBottom: 14,
        transition: 'border-color 0.2s',
      }}
    >
      {/* Product header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 12,
        }}
      >
        <div>
          <code style={{ fontSize: 12, color: '#94a3b8', marginRight: 8 }}>
            {product.product_id}
          </code>
          <strong style={{ fontSize: 16 }}>{product.name}</strong>
        </div>
        {hasQuery && (
          <span
            style={{
              padding: '3px 12px',
              borderRadius: 20,
              fontSize: 12,
              fontWeight: 700,
              background: productMatches ? '#dcfce7' : '#fee2e2',
              color: productMatches ? '#15803d' : '#b91c1c',
              flexShrink: 0,
            }}
          >
            {productMatches ? 'MATCH' : 'NO MATCH'}
          </span>
        )}
      </div>

      {/* Field rows */}
      <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: 10 }}>
        {SEARCHABLE_FIELDS.map((field) => (
          <FieldRow
            key={field}
            field={field}
            value={product[field] || ''}
            analyzerKey={analyzerKey}
            queryTokenSet={queryTokenSet}
            hasQuery={hasQuery}
          />
        ))}
      </div>
    </div>
  )
}

// ─── App ──────────────────────────────────────────────────────────────────────

export default function App() {
  const [analyzerKey, setAnalyzerKey] = useState('standard.lucene')
  const [query, setQuery] = useState('')
  const [searchMode, setSearchMode] = useState('any')

  const analyzer = ANALYZERS[analyzerKey]

  const queryTokens = useMemo(
    () => (query.trim() ? analyzer.tokenize(query) : []),
    [query, analyzerKey], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const queryTokenSet = useMemo(() => new Set(queryTokens), [queryTokens])
  const hasQuery = queryTokens.length > 0

  const charFilterPreview = useMemo(() => {
    if (!query.trim() || !analyzer.charFilter) return null
    return analyzer.charFilter(query)
  }, [query, analyzerKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      style={{
        minHeight: '100vh',
        background: '#f8fafc',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      {/* Header */}
      <div style={{ background: '#0f172a', color: '#fff', padding: '18px 32px' }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>
          Azure Search · Analyzer Playground
        </h1>
        <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
          Simulación local · 3 productos reales dormakaba · Tokenización de campos searchable
        </p>
      </div>

      <div style={{ maxWidth: 920, margin: '0 auto', padding: '24px 20px' }}>
        {/* Control panel */}
        <div
          style={{
            background: '#fff',
            borderRadius: 10,
            border: '1px solid #e2e8f0',
            padding: '20px 24px',
            marginBottom: 22,
          }}
        >
          {/* Analyzer selector */}
          <div style={labelStyle}>Analyzer</div>
          <select
            value={analyzerKey}
            onChange={(e) => setAnalyzerKey(e.target.value)}
            style={{
              width: '100%',
              padding: '8px 12px',
              fontSize: 14,
              borderRadius: 6,
              border: '1.5px solid #cbd5e1',
              background: '#fff',
              cursor: 'pointer',
              marginBottom: 6,
            }}
          >
            {ANALYZER_KEYS.map((key) => {
              const a = ANALYZERS[key]
              return (
                <option key={key} value={key}>
                  {a.label}
                  {a.tag ? `  ·  [${a.tag}]` : ''}
                </option>
              )
            })}
          </select>

          {/* Analyzer description + tag */}
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 16 }}>
            {analyzer.tag && (
              <span
                style={{
                  flexShrink: 0,
                  padding: '1px 8px',
                  borderRadius: 4,
                  fontSize: 11,
                  fontWeight: 700,
                  background: analyzer.tagColor + '18',
                  color: analyzer.tagColor,
                  border: `1px solid ${analyzer.tagColor}40`,
                  marginTop: 2,
                }}
              >
                {analyzer.tag}
              </span>
            )}
            <p style={{ margin: 0, fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>
              {analyzer.description}
            </p>
          </div>

          {/* searchMode toggle */}
          <div style={{ marginBottom: 16 }}>
            <div style={labelStyle}>searchMode</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {['any', 'all'].map((mode) => (
                <button
                  key={mode}
                  onClick={() => setSearchMode(mode)}
                  style={{
                    padding: '5px 16px',
                    fontSize: 13,
                    fontFamily: 'monospace',
                    fontWeight: 600,
                    borderRadius: 6,
                    border: '1.5px solid',
                    cursor: 'pointer',
                    borderColor: searchMode === mode ? '#2563eb' : '#cbd5e1',
                    background: searchMode === mode ? '#eff6ff' : '#fff',
                    color: searchMode === mode ? '#1d4ed8' : '#64748b',
                  }}
                >
                  {mode}
                </button>
              ))}
              <span style={{ fontSize: 12, color: '#94a3b8' }}>
                {searchMode === 'all'
                  ? '— AND: todos los tokens deben estar presentes en el documento'
                  : '— OR: basta con que un token coincida (comportamiento por defecto de Azure)'}
              </span>
            </div>
            {searchMode === 'all' && (
              <div style={{
                marginTop: 6, fontSize: 12, color: '#15803d',
                background: '#dcfce7', borderRadius: 4, padding: '3px 10px',
                display: 'inline-block',
              }}>
                ✓ Configuración recomendada para el índice de productos
              </div>
            )}
          </div>

          {/* Query input */}
          <div style={labelStyle}>Query</div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Escribe un código o término de búsqueda…"
            style={{
              width: '100%',
              padding: '8px 12px',
              fontSize: 14,
              borderRadius: 6,
              border: '1.5px solid #cbd5e1',
              outline: 'none',
              boxSizing: 'border-box',
              marginBottom: 8,
            }}
          />

          {/* Preset buttons */}
          <div style={{ marginBottom: 12 }}>
            <span style={{ fontSize: 12, color: '#94a3b8', marginRight: 8 }}>Presets:</span>
            {PRESETS.map(({ label, hint }) => (
              <button
                key={label}
                onClick={() => setQuery(label)}
                title={hint}
                style={{
                  marginRight: 6,
                  marginBottom: 4,
                  padding: '2px 9px',
                  fontSize: 12,
                  fontFamily: 'monospace',
                  borderRadius: 4,
                  border: '1px solid #cbd5e1',
                  cursor: 'pointer',
                  background: query === label ? '#2563eb' : '#f8fafc',
                  color: query === label ? '#fff' : '#374151',
                  transition: 'background 0.15s',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Query token analysis */}
          {query.trim() && (
            <div
              style={{
                background: '#f8fafc',
                borderRadius: 6,
                padding: '10px 14px',
                borderLeft: '3px solid #2563eb',
              }}
            >
              {/* Char filter step (product_code_analyzer only) */}
              {charFilterPreview && charFilterPreview !== query && (
                <div style={{ marginBottom: 6, fontSize: 12 }}>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>char filter → </span>
                  <code
                    style={{
                      color: '#7c3aed',
                      background: '#ede9fe',
                      padding: '1px 7px',
                      borderRadius: 3,
                    }}
                  >
                    {charFilterPreview}
                  </code>
                </div>
              )}

              {/* Final query tokens */}
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginRight: 2 }}>
                  tokens →
                </span>
                {queryTokens.length > 0 ? (
                  queryTokens.map((t, i) => (
                    <span
                      key={i}
                      style={{
                        background: '#2563eb',
                        color: '#fff',
                        padding: '2px 10px',
                        borderRadius: 4,
                        fontSize: 12,
                        fontFamily: 'monospace',
                        fontWeight: 600,
                      }}
                    >
                      {t}
                    </span>
                  ))
                ) : (
                  <span style={{ fontSize: 12, color: '#94a3b8', fontStyle: 'italic' }}>
                    sin tokens (el analyzer descartó todo el input)
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Products section */}
        <div
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: '#94a3b8',
            textTransform: 'uppercase',
            letterSpacing: '0.07em',
            marginBottom: 10,
          }}
        >
          Productos — campos searchable: product_id · name · description · summary
        </div>

        {PRODUCTS.map((product) => (
          <ProductCard
            key={product.product_id}
            product={product}
            analyzerKey={analyzerKey}
            queryTokenSet={queryTokenSet}
            queryTokens={queryTokens}
            hasQuery={hasQuery}
            searchMode={searchMode}
          />
        ))}

        <p style={{ fontSize: 11, color: '#bec8d2', textAlign: 'center', marginTop: 20 }}>
          Simulación local · Los campos <code>description</code> contienen HTML en el índice real;
          se procesa como texto plano antes de tokenizar.
        </p>
      </div>
    </div>
  )
}

// ─── Shared styles ────────────────────────────────────────────────────────────

const labelStyle = {
  fontSize: 11,
  fontWeight: 700,
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  marginBottom: 6,
}
