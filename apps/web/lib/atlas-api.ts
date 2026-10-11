export type TokenGetter = () => Promise<string | null>;

export type AtlasUser = {
  id: string;
  email: string;
  display_name: string;
  role: "BUYER" | "SELLER" | "BROKER" | "ADMIN";
  broker_id: string | null;
  created_at: string;
};

export type AtlasError = {
  error: { code: string; message: string; details: Record<string, unknown>; request_id: string };
};

export class AtlasApiError extends Error {
  constructor(readonly status: number, readonly payload: AtlasError | null) {
    super(payload?.error.message ?? "The Atlas API request failed.");
    this.name = "AtlasApiError";
  }
}

function apiUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "");
  if (!base) throw new Error("Set NEXT_PUBLIC_API_BASE_URL to connect Atlas.");
  return `${base}/api/v1${path.startsWith("/") ? path : `/${path}`}`;
}

export async function atlasApi<T>(path: string, getToken: TokenGetter, init: RequestInit = {}): Promise<T> {
  const token = await getToken();
  if (!token) throw new AtlasApiError(401, null);

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");

  const response = await fetch(apiUrl(path), { ...init, headers, cache: "no-store" });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const payload = body && typeof body === "object" && "error" in body ? body as AtlasError : null;
    throw new AtlasApiError(response.status, payload);
  }
  return body as T;
}

export function isRegistrationRequired(error: unknown): boolean {
  return error instanceof AtlasApiError && error.status === 401 &&
    error.payload?.error.details?.reason === "REGISTRATION_REQUIRED";
}
