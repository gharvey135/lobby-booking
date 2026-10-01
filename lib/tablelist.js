// Live Tablelist client. Server-side only: the API key never leaves this file.
// Every request/response shape here is documented in TABLELIST_INTEGRATION_NOTES.md.

const BASE = 'https://api.tablelist.com/2025-03';
const TIMEOUT_MS = 8000;

export class TablelistError extends Error {
  // kind: 'auth' | 'timeout' | 'network' | 'rejected' (4xx) | 'server' (5xx) | 'config'
  constructor(kind, status, detail) {
    super(`Tablelist ${kind}${status ? ` ${status}` : ''}`);
    this.kind = kind;
    this.status = status;
    this.detail = detail;
  }
}

export function createLiveClient({ apiKey, venueId, fetchImpl = fetch }) {
  if (!apiKey || !venueId) throw new TablelistError('config', 0, 'TABLELIST_API_KEY / TABLELIST_VENUE_ID missing');

  async function request(method, path, body, attempt = 0) {
    let res;
    try {
      res = await fetchImpl(`${BASE}${path}`, {
        method,
        headers: {
          'x-tl-api-key': apiKey,
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      throw new TablelistError(timedOut ? 'timeout' : 'network', 0, String(err?.message || err));
    }

    // Only reads are retried. A retried POST could create a second reservation.
    if (res.status === 429 && method === 'GET' && attempt < 2) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 1, 2) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      return request(method, path, body, attempt + 1);
    }

    const text = await res.text();
    if (!res.ok) {
      const kind = res.status === 401 || res.status === 403 ? 'auth' : res.status >= 500 ? 'server' : 'rejected';
      throw new TablelistError(kind, res.status, text.slice(0, 500));
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new TablelistError('server', res.status, 'non-JSON response');
    }
  }

  return {
    // All TABLE admission groups for one night (YYYY-MM-DD), every status.
    // dateStart/dateEnd are required in practice: without them the API returns
    // 200 with an empty list.
    async listTableReservations(date) {
      const out = [];
      for (let skip = 0; skip < 1000; skip += 100) {
        const r = await request(
          'GET',
          `/venues/${venueId}/admission-groups?type=TABLE&dateStart=${date}&dateEnd=${date}&limit=100&skip=${skip}`
        );
        const page = r.data ?? [];
        out.push(...page);
        if (page.length < 100) break;
      }
      return out;
    },

    // POST returns the admission group at the top level (no { data } envelope
    // on single-object endpoints); tolerate either.
    async createTableReservation(body) {
      const r = await request('POST', `/venues/${venueId}/admission-groups`, { ...body, type: 'TABLE' });
      return r?.data && !Array.isArray(r.data) ? r.data : r;
    },

    async cancelReservation(id) {
      return request('PUT', `/venues/${venueId}/admission-groups/${id}`, { status: 'CANCELLED' });
    },
  };
}
