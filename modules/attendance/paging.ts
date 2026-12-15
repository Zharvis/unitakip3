// Reading past PostgREST's limits: its 1000-row cap per response, and how many ids one `in`
// filter can carry in a URL. Shared by Attendance's reads.
import "server-only";
import { check } from "@/lib/action";

const PAGE_SIZE = 1000;
const ID_CHUNK = 200;

/**
 * Paginates a PostgREST query (past its 1000-row cap) until a page comes back shorter than
 * `PAGE_SIZE`. The query must be in a stable order.
 */
export async function readAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string; details?: string | null } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data } = check(await fetchPage(offset, offset + PAGE_SIZE - 1));
    all.push(...data);
    if (data.length < PAGE_SIZE) return all;
  }
}

/**
 * Reads a PostgREST query past its 1000-row cap by keyset: `fetchPage` returns up to `limit` rows
 * ordered by `id`, after `afterId` (from the start when null), until a page comes back short.
 * Unlike `readAllPages`' offsets, no page makes the database walk the rows of the ones before.
 *
 *   readAllById((after, limit) => {
 *     const q = supabase.from("t").select("id, …").order("id").limit(limit);
 *     return after === null ? q : q.gt("id", after);
 *   });
 */
export async function readAllById<T extends { id: number }>(
  fetchPage: (afterId: number | null, limit: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string; details?: string | null } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let afterId: number | null = null; ; ) {
    const { data }: { data: T[] } = check(await fetchPage(afterId, PAGE_SIZE));
    all.push(...data);
    if (data.length < PAGE_SIZE) return all;
    afterId = data[data.length - 1].id;
  }
}

/** `ids` in slices short enough for one `in` filter. */
export function chunked(ids: readonly number[]): (readonly number[])[] {
  const chunks: (readonly number[])[] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
  return chunks;
}
