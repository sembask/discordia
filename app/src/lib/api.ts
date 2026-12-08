// Cliente HTTP autenticado do Discordia (funciona na web e no app desktop).

import { isWeb, settings, siteOf } from './settings';
import type { ChatFile } from './call';

const TOKEN_KEY = 'discordia.token';

export class ApiClientError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Armazenamento indisponível
  }
}

/** URL HTTP base do servidor (ex.: https://discordia.seudominio.com). */
export function apiOrigin(): string {
  if (isWeb) return location.origin;
  return siteOf(settings.get().serverUrl) ?? 'http://localhost:8787';
}

/** URL WebSocket do servidor. */
export function wsOrigin(): string {
  return settings.get().serverUrl;
}

/** URL completa de um arquivo servido pelo Discordia. */
export function resolveFileUrl(file: ChatFile, download = false): string {
  const base = apiOrigin();
  return `${base}${file.url}${download ? '?download=1' : ''}`;
}

export async function apiFetch<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  const token = options.token !== undefined ? options.token : getToken();
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${apiOrigin()}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiClientError(0, 'Não foi possível conectar ao servidor.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(res.status, data?.error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

/** Sobe um arquivo em partes usando o token do usuário (pra canais de texto e DMs). */
export function uploadAuthedFile(
  file: File,
  onProgress: (fraction: number) => void,
): { promise: Promise<ChatFile>; abort: () => void } {
  const token = getToken();
  const ctrl = new AbortController();
  let uploadId: string | null = null;
  let cancelled = false;

  const promise = (async () => {
    if (!token) throw new Error('Faça login para enviar arquivos.');
    const base = apiOrigin();
    const startRes = await fetch(`${base}/files/start`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ name: file.name, size: file.size, mime: file.type || 'application/octet-stream' }),
      signal: ctrl.signal,
    });
    const started = await startRes.json().catch(() => ({}));
    if (!startRes.ok) throw new Error(started?.error || 'Não foi possível iniciar o envio.');
    uploadId = started.upload as string;
    const chunkBytes = Number(started.chunkBytes || 8 * 1024 * 1024);

    if (file.size === 0) {
      const putRes = await fetch(`${base}/files/upload/${uploadId}?offset=0`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}` },
        body: new Uint8Array(0),
        signal: ctrl.signal,
      });
      const res = await putRes.json().catch(() => ({}));
      if (!putRes.ok || !res.done) throw new Error(res?.error || 'Falha no envio.');
      onProgress(1);
      return res.file as ChatFile;
    }

    let offset = 0;
    while (offset < file.size) {
      const end = Math.min(file.size, offset + chunkBytes);
      const chunk = file.slice(offset, end);
      const putRes = await fetch(`${base}/files/upload/${uploadId}?offset=${offset}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}` },
        body: chunk,
        signal: ctrl.signal,
      });
      const res = await putRes.json().catch(() => ({}));
      if (!putRes.ok) throw new Error(res?.error || 'Falha ao enviar parte do arquivo.');
      offset = end;
      onProgress(offset / file.size);
      if (res.done) return res.file as ChatFile;
    }
    throw new Error('Envio incompleto.');
  })().catch((err) => {
    if (cancelled) throw new Error('cancelado');
    throw err;
  });

  return {
    promise,
    abort() {
      cancelled = true;
      ctrl.abort();
      if (uploadId && token) {
        void fetch(`${apiOrigin()}/files/upload/${uploadId}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}` },
        }).catch(() => {});
      }
    },
  };
}

export function serverInviteLink(code: string): string {
  return `${apiOrigin()}/?convite=${encodeURIComponent(code)}`;
}

export function readQueryParam(key: string): string {
  return new URLSearchParams(location.search).get(key) ?? '';
}

export function clearQueryParams(...keys: string[]) {
  const params = new URLSearchParams(location.search);
  let changed = false;
  for (const k of keys) {
    if (params.has(k)) {
      params.delete(k);
      changed = true;
    }
  }
  if (!changed) return;
  const qs = params.toString();
  history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
}
