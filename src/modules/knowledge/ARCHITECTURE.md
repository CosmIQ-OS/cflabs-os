# Knowledge & RAG — Architecture

**Status:** Partial (currently embedded in `catalog`)

## Purpose

Owns the document lifecycle and grounded retrieval for every agent: registry, validation, parsing, chunking, metadata, embeddings, indexes, publication, and citation-bearing retrieval.

## Owns

- `documents` registry: `lab_id`, domain, type, source, checksum, version, status, jurisdiction, effective dates
- Parser and chunker versions
- Chunks, embeddings, lexical index entries
- Corpus versions and publication state
- Retrieval logs, citations, and quality signals
- Ingestion failure records for review

## Public Facade (intended)

- Register a document and enqueue asynchronous ingestion.
- Publish, archive, or supersede a corpus version.
- `retrieve({ labId, agent, query, filters, topK })` returning chunks, citations, document versions, and scores.
- Report ingestion and retrieval health.

## Depends On

- `identity` for tenant context.
- Platform `jobs` for ingestion and embedding batches.
- Object storage for source files; PostgreSQL + pgvector for chunks.

## Emits / Consumes

- Emits: `document.uploaded`, `document.processing`, `document.published`, `document.failed`, `corpus.version.published`.
- Consumes: none (retrieval is synchronous through the facade).

## Hard Rules

1. Apply `lab_id` isolation before semantic ranking.
2. Combine vector similarity, lexical/BM25 search, metadata filters, and reranking.
3. Exclude expired or superseded documents by default; retain them for audit.
4. Never return unpublished or failed-ingestion chunks to an agent.
5. Marketing cannot retrieve pricing, margin, or restricted legal material.
6. Every answer citation resolves to a document version and source location.

## Logical Collections

| Collection | Contents | Restricted to |
| --- | --- | --- |
| Service knowledge | Catalogs, parameters, SOPs | Enquiry, Marketing (approved excerpts) |
| Historical quotations | Approved packages, outcomes | Enquiry, Commerce |
| Marketing content | Brand voice, approved/prohibited claims | Marketing |
| Legal & regulatory | Statutes, standards, contracts, policies | Compliance |

## Current Implementation

Document validation, parsing, chunking, and FTS grounding currently live in `catalog` (`document-parser.ts`, `searchLabGrounding`). This module is the target home.

## Target Layout

```text
knowledge/
  ARCHITECTURE.md
  domain/            # document, chunk, corpus, retrieval contracts
  application/       # ingest, publish, retrieve, evaluate
  infrastructure/    # parsers, embedders, vector/lexical indexes
  api/               # upload and retrieval transports
```

## Migration Notes

- Move document registry and parsing out of `catalog` without changing catalog behavior.
- Place existing FTS search behind the shared retrieval contract.
- Add retrieval eval sets before expanding the corpus.
