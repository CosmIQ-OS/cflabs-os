/**
 * CONTRACT: SyncDataSourceReaders (Infrastructure Adapters — see DESIGN.md §7.8)
 *
 * GUARANTEES:
 *   - Implements `DataSourceReader` for CSV text and Excel (`.xlsx`) buffers.
 *   - Produces normalized lowercase snake_case header keys for `SyncReconciler`.
 *
 * EXPECTS:
 *   - Valid UTF-8 CSV text or `.xlsx` buffer.
 *
 * FAILURE BEHAVIOR:
 *   - Corrupt `.xlsx` file → throws `ValidationError`.
 */

import { readSheet } from "read-excel-file/node";
import { ValidationError } from "@/shared/errors";
import {
  parseCsvText,
  type DataSourceReader,
  type RawSyncRow,
} from "./domain";

export function createCsvDataSourceReader(csvText: string): DataSourceReader {
  return {
    async readRows(): Promise<RawSyncRow[]> {
      return parseCsvText(csvText);
    },
  };
}

export function createExcelDataSourceReader(buffer: Buffer): DataSourceReader {
  return {
    async readRows(): Promise<RawSyncRow[]> {
      try {
        const sheetRows = await readSheet(buffer);
        if (sheetRows.length < 2) return [];
        const headers = sheetRows[0]!.map((cell) =>
          String(cell ?? "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, "_"),
        );
        return sheetRows.slice(1).map((row) => {
          const obj: RawSyncRow = {};
          headers.forEach((h, idx) => {
            if (h) {
              const val = row[idx];
              obj[h] = val === null || val === undefined ? "" : String(val).trim();
            }
          });
          return obj;
        });
      } catch {
        throw new ValidationError("Could not parse the uploaded Excel (.xlsx) file");
      }
    },
  };
}
