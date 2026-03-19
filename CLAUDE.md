# CLAUDE.md — Azure Search Analyzer Playground

## What Is This Project

A React web application (Vite, throwaway) that simulates locally the tokenization behavior of Azure AI Search analyzers. Created as an internal demonstration tool for the dormakaba team to visualize and verify the behavior of different analyzers before applying changes to production.

**Not connected to any Azure service.** All tokenization happens in the browser in JavaScript.

---

## Context: Why It Exists

This project arose from analysis of a search regression detected in the dormakaba product after the migration from Algolia to Azure AI Search.

### The Bug

Product searches return 0 results depending on the product code format:

- **Case A:** data is stored as `"TS 93"` (with space). User types `"TS93"` (no space). Azure Search tokenizes the query as `["ts93"]`, which does not match the indexed tokens `["ts", "93"]` → **0 results**.
- **Case B:** data is stored as `"IS5800"` (no space). User types `"IS 5800"` (with space). Azure Search tokenizes the query as `["is", "5800"]`, which does not match the indexed token `["is5800"]` → **0 results**.

### Root Cause

The `standard.lucene` analyzer (current index configuration) **does not split at letter↔digit boundaries**. The same product code tokenizes differently depending on how it's written, with or without space separator.

This demo allows visual verification of that behavior and comparison with the `product_code_analyzer` proposed as a solution.

### The Proposed Solution

A custom analyzer (`product_code_analyzer`) that applies a `PatternReplaceCharFilter` before tokenizing. The char filter inserts a space at all letter↔digit and digit↔letter boundaries, normalizing both forms to the same set of tokens:

```
"ESA400"  → char filter → "ESA 400"  → tokenize → ["esa", "400"]
"ESA 400" → char filter → "ESA 400"  → tokenize → ["esa", "400"]  ← same result
"IS5800"  → char filter → "IS 5800"  → tokenize → ["is", "5800"]
"IS 5800" → char filter → "IS 5800"  → tokenize → ["is", "5800"]  ← same result
```

Char filter definition (Azure Search REST API / definition file):

```json
{
  "charFilters": [{
    "@odata.type": "#Microsoft.Azure.Search.PatternReplaceCharFilter",
    "name": "alphanumeric_splitter",
    "pattern": "([a-zA-Z])([0-9])|([0-9])([a-zA-Z])",
    "replacement": "$1$3 $2$4"
  }],
  "analyzers": [{
    "@odata.type": "#Microsoft.Azure.Search.CustomAnalyzer",
    "name": "product_code_analyzer",
    "tokenizer": "standard_v2",
    "charFilters": ["alphanumeric_splitter"],
    "tokenFilters": ["lowercase"]
  }]
}
```

### searchMode Is Inseparable From the Custom Analyzer

The `product_code_analyzer` normalizes tokens, but without `searchMode: 'all'` (AND) short tokens like `"do"` (from `DO_1862`) generate false positives: all `DO_*` products match any query starting with `"do"`. With `searchMode: 'all'`, all query tokens must be present in the document → only the correct product matches.

The demo includes an `any` / `all` toggle precisely to demonstrate this point.

---

## Project Structure

```
azure-search-analyzer-playground/
├── CLAUDE.md               ← this file
├── README.md               ← usage instructions + demo flow
├── index.html
├── vite.config.js
├── package.json
└── src/
    ├── main.jsx
    ├── analyzers.js        ← JS implementations of each analyzer + stripHtml
    └── App.jsx             ← UI + product data + matching logic
```

---

## Technical Decisions

### Local Simulation vs Real Azure Search Call

Local simulation was chosen because:
- Does not require credentials or backend
- Works offline
- Sufficiently accurate for the use case (alphanumeric codes in English)
- Azure Search's `Analyze` API requires an existing index to test custom analyzers, adding friction for a demo

The simulation may differ from the real engine in Unicode edge cases or advanced stemming, but is accurate for the documented cases.

### HTML in Descriptions

Product `description` fields contain raw HTML (as they arrive from the real index). The `stripHtml` function in `analyzers.js` cleans them before tokenizing. This simulates the correct behavior the ingestion pipeline should have.

### Example Products

Three real dormakaba products + two invented to cover specific use cases:

| product_id | name | Use case demonstrated |
|-----------|------|--------------------------|
| `DO_1862` | `ESA400` | Case A: name without space, query with/without space |
| `DO_1998` | `EM Series` | Normal descriptive text |
| `DO_2009` | `RS 120 / DRS 120` | Name with spaces and slash |
| `KA_71851` | `IS5800` | **Case B:** name without space, query with space fails in standard.lucene |
| `DK_804` | `B2B Access Panel` | **Digit→letter edge case:** `"B2B"` → `["b","2","b"]` with product_code_analyzer |

### Simulated Searchable Fields

`product_id`, `name`, `description`, `summary` — the same fields marked as searchable in the proposed product index configuration.

---

## Implemented Analyzers

The JS implementation follows the Azure AI Search specification for each analyzer:

| Analyzer | JS Implementation |
|----------|------------------|
| `standard.lucene` | `text.toLowerCase().split(/[^a-zA-Z0-9]+/)` |
| `simple` | `text.toLowerCase().split(/[^a-zA-Z]+/)` |
| `stop` | Like simple + removes hardcoded English stop words |
| `whitespace` | `text.split(/\s+/)` without lowercase |
| `keyword` | `[text.trim()]` without transformation |
| `pattern (\W+)` | `text.toLowerCase().split(/\W+/)` — underscore is NOT a separator |
| `standardasciifolding.lucene` | Like standard + `.normalize('NFD').replace(/[\u0300-\u036f]/g, '')` |
| `product_code_analyzer` | PatternReplace char filter + standard tokenizer + lowercase |

**Note on `pattern` analyzer:** with the default separator `\W+`, underscore is `\w` (word char) and does NOT split. `"DO_1862"` → `["do_1862"]` as a single token. This may differ from what some Azure documentation shows — the JS implementation is correct per regex specification.

---

## Getting Started

```bash
npm install
npm run dev
# → http://localhost:5173
```

---

## Suggested Demo Flow for the Team

1. `standard.lucene` · preset `IS 5800` → NO MATCH with `KA_71851` (IS5800). The indexed token `["is5800"]` does not match the query's `["is", "5800"]`.
2. `product_code_analyzer` · same preset → MATCH. The char filter normalizes both forms.
3. `product_code_analyzer` · preset `DO1862` · `searchMode: any` → all five products MATCH (false positive).
4. `product_code_analyzer` · preset `DO1862` · `searchMode: all` → only `DO_1862` MATCHES ✅.
5. `product_code_analyzer` · preset `B2B` → shows the edge case `["b","2","b"]` and how it still works with AND.
6. `simple` · any product code → demonstrates why it's especially dangerous (discards all digits).
