# Azure Search · Analyzer Playground

Interactive demonstration tool to visualize how different Azure Search analyzers tokenize text and how that affects search matching.

Created as visual support for the `docs/azure-search-index-configuration.md` document.

## Getting Started

```bash
cd tools/analyzer-demo
npm install
npm run dev
```

Opens at `http://localhost:5173`.

## What It Does

Simulates Azure Search tokenization behavior locally. For each selected analyzer:

- Shows the **generated tokens** for the query text
- Shows the **tokens for each searchable field** of the 3 example products
- Highlights in **green** tokens that match between query and field
- Indicates **MATCH / NO MATCH** per product based on the active `searchMode`

For the `product_code_analyzer`, it also shows the **intermediate state after the char filter** (for example: `ESA400` → `ESA 400` → `[esa, 400]`), making visible exactly how normalization works.

## Included Analyzers

| Analyzer | Description |
|----------|-------------|
| `standard.lucene` | Current index configuration. Root cause of the TS93/TS 93 bug. |
| `simple` | Discards digits. Worse than standard for product codes. |
| `stop` | Like simple + removes hardcoded English stop words. |
| `whitespace` | Splits on spaces only. Case sensitive. |
| `keyword` | Single token per field. Exact matching. |
| `pattern (\W+)` | Splits on non-word chars. Underscore is NOT a separator. |
| `standardasciifolding.lucene` | Like standard + ASCII normalization. |
| `product_code_analyzer` ✨ | **Proposed.** Inserts space at letter↔digit boundaries before tokenization. |

## searchMode

The `any` / `all` toggle simulates Azure Search's `searchMode` parameter:

- **`any`** (OR) — current production behavior. Only one token needs to match. Generates false positives with `product_code_analyzer` because short tokens like `"do"` appear in all `DO_*` products.
- **`all`** (AND) — recommended behavior for products. All query tokens must be present in the document. Eliminates false positives.

`product_code_analyzer` + `searchMode: all` are inseparable: the analyzer normalizes tokens, AND guarantees precision.

## Bug Demonstration (Recommended Flow)

1. **`standard.lucene`** · preset `ESA 400` → NO MATCH with product ESA400 (tokens `[esa, 400]` vs `[esa400]`)
2. **`standard.lucene`** · preset `ESA400` → MATCH (token `esa400` matches) but fails the inverse case
3. **`product_code_analyzer`** · `searchMode: any` · preset `DO1862` → all three products MATCH (false positive due to token `"do"`)
4. **`product_code_analyzer`** · `searchMode: all` · preset `DO1862` → only `DO_1862` MATCHES ✅

## Limitations

- Local JavaScript simulation. Results are accurate for documented use cases (alphanumeric codes, English editorial text), but may differ from the real Azure Search engine in Unicode edge cases or advanced stemming.
- `description` fields contain HTML in the real index. The demo processes them as plain text (HTML stripped before tokenization), which is the correct behavior proposed for the ingestion pipeline.
- Does not simulate scoring or BM25. Binary matching only (match / no match).
