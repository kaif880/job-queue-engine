import { createHash } from 'crypto';

export interface ColumnSummary {
  name: string;
  nulls: number;
  numeric?: { count: number; min: number; max: number; mean: number };
}

export interface CsvSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  columns: ColumnSummary[];
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const normalize = (value: string) => value.trim().replace(/\s+/g, ' ');

interface NumStats {
  count: number;
  min: number;
  max: number;
  sum: number;
  nonNumeric: number;
}

/**
 * Pure, streaming-friendly CSV cleaner. Feed it chunks of rows; it returns the cleaned rows
 * and keeps running metrics, so memory stays flat no matter how big the file is
 * (except the set of row hashes used for de-duplication).
 *
 * Cleaning rules: trim + collapse whitespace, drop rows with the wrong number of cells,
 * drop fully blank rows, drop exact duplicate rows.
 */
export class CsvCleaner {
  header: string[] = [];
  totalRows = 0;
  validRows = 0;
  invalidRows = 0;
  duplicateRows = 0;
  private seen = new Set<string>();
  private nulls: number[] = [];
  private stats: NumStats[] = [];

  get hasHeader(): boolean {
    return this.header.length > 0;
  }

  setHeader(row: string[]): void {
    this.header = row.map((cell, i) => normalize(cell) || `column_${i + 1}`);
    this.nulls = this.header.map(() => 0);
    this.stats = this.header.map(() => ({ count: 0, min: Infinity, max: -Infinity, sum: 0, nonNumeric: 0 }));
  }

  processChunk(rows: string[][]): string[][] {
    const cleaned: string[][] = [];
    for (const row of rows) {
      this.totalRows++;
      if (row.length !== this.header.length) {
        this.invalidRows++;
        continue;
      }
      const cells = row.map(normalize);
      if (cells.every((c) => c === '')) {
        this.invalidRows++;
        continue;
      }
      const fingerprint = createHash('sha1').update(cells.join('\u001f')).digest('hex');
      if (this.seen.has(fingerprint)) {
        this.duplicateRows++;
        continue;
      }
      this.seen.add(fingerprint);
      this.validRows++;
      cells.forEach((cell, i) => this.track(i, cell));
      cleaned.push(cells);
    }
    return cleaned;
  }

  private track(column: number, cell: string): void {
    if (cell === '') {
      this.nulls[column]++;
      return;
    }
    const s = this.stats[column];
    if (!NUMBER.test(cell)) {
      s.nonNumeric++;
      return;
    }
    const n = Number(cell);
    s.count++;
    s.sum += n;
    s.min = Math.min(s.min, n);
    s.max = Math.max(s.max, n);
  }

  summary(): CsvSummary {
    return {
      totalRows: this.totalRows,
      validRows: this.validRows,
      invalidRows: this.invalidRows,
      duplicateRows: this.duplicateRows,
      columns: this.header.map((name, i) => {
        const s = this.stats[i];
        const isNumeric = s.nonNumeric === 0 && s.count > 0;
        return {
          name,
          nulls: this.nulls[i],
          numeric: isNumeric
            ? { count: s.count, min: s.min, max: s.max, mean: Math.round((s.sum / s.count) * 10_000) / 10_000 }
            : undefined,
        };
      }),
    };
  }
}
