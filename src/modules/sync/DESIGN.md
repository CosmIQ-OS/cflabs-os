# Sync Module Design (`src/modules/sync/`)

Owns read-only external data ingestion via the pluggable `DataSourceReader` port (CSV/Excel in v1; AWS S3/RDS adapter plugged in during pilot onboarding) with partial-success reconciliation and row-level error reporting.

## Internal Decomposition
- [domain.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/sync/domain.ts): `DataSourceReader` port, pure RFC-4180 CSV parser, and `reconcileCustomerRows` / `reconcileServiceRows`. Zero I/O.
- [readers.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/sync/readers.ts): `CsvDataSourceReader` and `ExcelDataSourceReader` (`read-excel-file`).
- [index.ts](file:///c:/Users/lenovo/Documents/GitHub/cosmiq%20os/cflabs-os/src/modules/sync/index.ts): `runDataSync()` and `listSyncRuns()` enforcing `sync:run` RBAC, `withLabTransaction` RLS, `source_id` upsert reconciliation, `opted_out` consent preservation, and audit logging.

## Hard Refusals
- Never writes back to external Lab AWS systems.
- Never overwrites an existing Contact's `opted_out` consent flag.
