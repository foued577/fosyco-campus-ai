/** Client HTTP : cookies de session, en-tête CSRF, erreurs typées, flux SSE. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, public details?: unknown) { super(code); }
}

async function request<T>(method: string, url: string, body?: unknown, isForm = false): Promise<T> {
  const headers: Record<string, string> = { 'x-fosyco-csrf': '1' };
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`/api${url}`, { method, headers, credentials: 'same-origin', body: isForm ? (body as FormData) : body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'network_error');
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  if (!res.ok) {
    const j = ct.includes('json') ? await res.json().catch(() => ({})) : {};
    throw new ApiError(res.status, j.error ?? `http_${res.status}`, j.details);
  }
  if (ct.includes('json')) return res.json();
  // Une route /api qui renvoie du HTML = proxy mal configuré : erreur explicite plutôt qu'un plantage
  if (ct.includes('text/html')) throw new ApiError(502, 'api_unreachable');
  return (await res.blob()) as T;
}

export const api = {
  get: <T>(u: string) => request<T>('GET', u),
  post: <T>(u: string, b?: unknown) => request<T>('POST', u, b ?? {}),
  put: <T>(u: string, b?: unknown) => request<T>('PUT', u, b ?? {}),
  patch: <T>(u: string, b?: unknown) => request<T>('PATCH', u, b ?? {}),
  del: <T>(u: string, b?: unknown) => request<T>('DELETE', u, b),
  upload: <T>(u: string, form: FormData) => request<T>('POST', u, form, true),
  blob: (u: string, b: unknown) => request<Blob>('POST', u, b),
};

export interface TurnDone { reply: string; ended: boolean; aborted: boolean; simulationId: string }

/** Tour d'entretien en streaming (POST + text/event-stream) */
export async function streamTurn(simId: string, body: { content?: string; input_mode?: 'text' | 'voice'; end?: boolean; metrics?: { think_ms?: number; speak_ms?: number } }, onToken: (t: string) => void, signal?: AbortSignal): Promise<TurnDone> {
  let res: Response;
  try {
    res = await fetch(`/api/simulations/${simId}/turn`, {
      method: 'POST', credentials: 'same-origin', signal,
      headers: { 'content-type': 'application/json', 'x-fosyco-csrf': '1' }, body: JSON.stringify(body),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { reply: '', ended: false, aborted: true, simulationId: simId };
    throw new ApiError(0, 'network_error');
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new ApiError(res.status, j.error ?? `http_${res.status}`);
  }
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = ''; let done: TurnDone | null = null;
  try {
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (!ev || !data) continue;
        const j = JSON.parse(data);
        if (ev === 'token') onToken(j.t);
        else if (ev === 'done') done = j;
        else if (ev === 'error') throw new ApiError(503, j.error);
      }
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { reply: '', ended: false, aborted: true, simulationId: simId };
    throw e;
  }
  if (!done) throw new ApiError(0, 'stream_interrupted');
  return done;
}
