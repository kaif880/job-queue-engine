import { CsvCleaner } from '../src/csvCleaner';

function cleanerWith(header: string[]) {
  const c = new CsvCleaner();
  c.setHeader(header);
  return c;
}

describe('CsvCleaner', () => {
  it('trims cells, collapses whitespace and names empty headers', () => {
    const c = cleanerWith([' name ', '', 'city']);
    expect(c.header).toEqual(['name', 'column_2', 'city']);
    expect(c.processChunk([['  Ada   Lovelace ', ' x ', 'London']])).toEqual([['Ada Lovelace', 'x', 'London']]);
  });

  it('drops rows with the wrong cell count and blank rows', () => {
    const c = cleanerWith(['a', 'b']);
    const out = c.processChunk([['1', '2'], ['only-one'], ['1', '2', '3'], [' ', ''], ['3', '4']]);
    expect(out).toEqual([['1', '2'], ['3', '4']]);
    expect(c.invalidRows).toBe(3);
    expect(c.validRows).toBe(2);
  });

  it('removes duplicates, even across chunks', () => {
    const c = cleanerWith(['a']);
    c.processChunk([['x'], ['y']]);
    const second = c.processChunk([['x'], ['z']]);
    expect(second).toEqual([['z']]);
    expect(c.duplicateRows).toBe(1);
    expect(c.totalRows).toBe(4);
  });

  it('computes null counts and numeric stats only for fully numeric columns', () => {
    const c = cleanerWith(['name', 'score']);
    c.processChunk([['Ada', '10'], ['Linus', '20.5'], ['Grace', ''], ['Alan', '30']]);
    const s = c.summary();
    expect(s.validRows).toBe(4);
    expect(s.columns[0].numeric).toBeUndefined();
    expect(s.columns[1]).toEqual({ name: 'score', nulls: 1, numeric: { count: 3, min: 10, max: 30, mean: 20.1667 } });
  });

  it('gives the same result no matter how rows are chunked', () => {
    const rows = Array.from({ length: 25 }, (_, i) => [`n${i % 10}`, String(i % 7)]);
    const whole = cleanerWith(['a', 'b']);
    whole.processChunk(rows);
    const chunked = cleanerWith(['a', 'b']);
    for (let i = 0; i < rows.length; i += 4) chunked.processChunk(rows.slice(i, i + 4));
    expect(chunked.summary()).toEqual(whole.summary());
  });
});
