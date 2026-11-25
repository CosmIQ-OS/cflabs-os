# Catalog Module Design (`src/modules/catalog/`)

Owns Lab-scoped **Services** (with configurable `IntakeQuestion[]`) and **Knowledge Base** entries (structured FAQs and uploaded PDF/Markdown/TXT documents) used to ground Enquiry AI responses.

## Internal Decomposition
- [domain.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/catalog/domain.ts): Pure Zod schemas (`IntakeQuestion`, `ServiceInput`, `FaqInput`), upload validation (`.pdf`, `.md`, `.txt`, <= 5 MB), and document text chunking. Zero DB/network imports.
- [document-parser.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/catalog/document-parser.ts): Thin infrastructure adapter wrapping `unpdf` for PDF text extraction and UTF-8 decoding for Markdown/TXT.
- [index.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/catalog/index.ts): Public module facade enforcing `catalog:*` / `kb:*` RBAC, `withLabTransaction` RLS isolation, audit logging, and `searchLabGrounding()` (PostgreSQL FTS + acronym ILIKE fallback).

## Hard Refusals
- Never stores or returns pricing, discount, or margin rules (isolated in the `pricing` schema).
- Never reads or writes across `lab_id` boundaries.
