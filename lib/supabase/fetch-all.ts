// Enough to remove the waiting, few enough not to crowd the database.
const PAGES_AT_ONCE = 3;
const CHUNKS_AT_ONCE = 6;

/**
 * Fetch every row of a query, working around the API's silent 1,000-row cap
 * (PostgREST `max_rows`). Without this, any list longer than 1,000 rows is
 * truncated with no error, which is how clients after the letter S went missing.
 *
 * Paging with `.range()` is only reliable when the order is stable, so a
 * tie-breaker `ORDER BY id` is appended automatically. Pass `tieBreaker: null`
 * for a table that has no `id` column and order it yourself.
 *
 * @param queryBuilderFactory returns a fresh query builder each call
 * @param maxLimit maximum rows to return (default 50,000)
 * @param chunkSize rows per request (default 1,000, the API cap)
 * The first page is read on its own, since most lists fit in it. When it comes back full, the
 * following pages are read a few at a time instead of one after another.
 *
 * @param tieBreaker column appended to ORDER BY (default 'id')
 */
export async function fetchAll<T>(
  queryBuilderFactory: () => any,
  maxLimit: number = 50000,
  chunkSize: number = 1000,
  tieBreaker: string | null = 'id',
): Promise<T[]> {
  const out: T[] = [];
  const page = async (offset: number): Promise<T[]> => {
    let q = queryBuilderFactory();
    if (tieBreaker) q = q.order(tieBreaker, { ascending: true });
    const { data, error } = await q.range(offset, offset + Math.min(chunkSize, maxLimit - offset) - 1);
    if (error) throw error;
    return (data ?? []) as T[];
  };

  for (let offset = 0, atOnce = 1; offset < maxLimit; atOnce = PAGES_AT_ONCE) {
    const offsets: number[] = [];
    for (let i = 0; i < atOnce && offset < maxLimit; i += 1, offset += chunkSize) offsets.push(offset);
    for (const rows of await Promise.all(offsets.map(page))) {
      out.push(...rows);
      if (rows.length < chunkSize) return out; // the last page
    }
  }
  return out;
}

/**
 * Run a read for each piece of a long id list, a few at a time, and join the results in order.
 * For reads only: writes stay one after another so a failure stops the rest.
 */
export async function readInChunks<T, R>(items: T[], size: number, read: (part: T[]) => Promise<R[]>): Promise<R[]> {
  const parts = chunkArray(items, size);
  const out: R[] = [];
  for (let i = 0; i < parts.length; i += CHUNKS_AT_ONCE) {
    for (const rows of await Promise.all(parts.slice(i, i + CHUNKS_AT_ONCE).map(read))) out.push(...rows);
  }
  return out;
}

/** Split an array into fixed-size pieces (used to keep `.in()` lists short). */
export function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}
