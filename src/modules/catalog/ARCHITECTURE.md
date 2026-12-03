# Catalog & MDM — Architecture

**Status:** Existing

## Purpose

Owns canonical lab-scoped services, parameters, categories, common-test sets, intake questions, and service bundles. It is the master-data authority for product and parameter identity.

## Owns

- `services` and configurable `IntakeQuestion[]`
- `products`, `parameters`, `categories`
- Category basic/common test mappings
- Service bundles and package composition
- Canonical IDs and legacy alias mappings
- Structured FAQs (display content; retrieval moves to `knowledge`)

## Public Facade (intended)

- Resolve a product/question to canonical product, category, and parameter IDs.
- Return intake questions for a service.
- Return common tests for a category (used by the Custom tier).
- Look up tier eligibility metadata (`STANDARD | CUSTOM | BASIC`).
- Manage service and parameter master data.

## Depends On

- `identity` for tenant context.
- `knowledge` for document-backed grounding after migration.

## Emits / Consumes

- Emits: `catalog.service.updated`, `catalog.parameter.updated`.
- Consumes: `document.published` when indexing catalog documents.

## Hard Rules

1. Never store or return pricing, discount, or margin rules; those belong to `commerce`.
2. Never read or write across `lab_id` boundaries.
3. Canonical IDs are stable; legacy identifiers remain aliases, never overwrites.
4. Intake questions are versioned when their meaning changes.

## Current Implementation

- `domain.ts`: Zod schemas, upload validation, chunking.
- `document-parser.ts`: PDF/Markdown/TXT extraction.
- `index.ts`: catalog/KB facade, RLS, audit, FTS grounding.

## Target Layout

```text
catalog/
  ARCHITECTURE.md
  domain/            # service, parameter, category, intake policies
  application/       # master-data use cases
  infrastructure/    # persistence, import/sync adapters
  api/               # transport adapters
```

## Migration Notes

- Hand document storage, parsing, and retrieval to `knowledge`.
- Keep FAQ authoring here; retrieve published content through `knowledge`.
- Add explicit category-to-common-test mappings for the Custom tier.
