// In-memory bearer token (never stored in localStorage/sessionStorage) paired with HttpOnly session cookie
let memoryToken: string | null = null;
let memoryAdminToken: string | null = null;

export function setMemoryToken(token: string | null) {
  memoryToken = token;
}

export function setMemoryAdminToken(token: string | null) {
  memoryAdminToken = token;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { useAdminToken?: boolean } = {}
): Promise<T> {
  const { useAdminToken, headers, ...rest } = options;
  const activeToken = useAdminToken ? memoryAdminToken : memoryToken;

  const mergedHeaders: Record<string, string> = {
    'X-Requested-With': 'DukaFlow',
    ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
    ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
    ...(headers as Record<string, string> | undefined),
  };

  const res = await fetch(path, {
    ...rest,
    credentials: 'include',
    headers: mergedHeaders,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    throw new ApiError((data.error as string) || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}
