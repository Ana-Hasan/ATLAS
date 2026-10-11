import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CURRENT_CONSENT_VERSION } from "@atlas/shared";
import { atlasApi } from "../lib/atlas-api";
import { RegisterScreen } from "../app/register/register-screen";
import { MeScreen } from "../app/me/me-screen";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "buyer@example.invalid",
  display_name: "Atlas Buyer",
  role: "BUYER" as const,
  broker_id: null,
  created_at: "2026-10-11T12:00:00.000Z",
};

describe("Clerk-backed Atlas profile flow", () => {
  it("renders the registration role and consent state for a signed-in identity without a local profile", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example.invalid");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: {
        code: "UNAUTHENTICATED",
        message: "Registration required",
        details: { reason: "REGISTRATION_REQUIRED" },
        request_id: "00000000-0000-4000-8000-000000000002",
      },
    }), { status: 401, headers: { "Content-Type": "application/json" } })));
    render(<RegisterScreen getToken={async () => "session-token"} displayName="Clerk User" />);
    expect(await screen.findByRole("heading", { name: "Set up your Atlas profile" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Buyer/)).toBeChecked();
    expect(screen.getByLabelText(/Seller/)).toBeInTheDocument();
    expect(screen.getByText("Consent wording placeholder")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Version: ${CURRENT_CONSENT_VERSION}`))).toBeInTheDocument();
  });

  it("renders who-am-I fields from the API response", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example.invalid");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...user, role: "BROKER", broker_id: "BRK-ABC123" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
    render(<MeScreen getToken={async () => "session-token"} />);
    expect(await screen.findByRole("heading", { name: "Welcome, Atlas Buyer" })).toBeInTheDocument();
    expect(screen.getByText("BROKER")).toBeInTheDocument();
    expect(screen.getByText("BRK-ABC123")).toBeInTheDocument();
  });

  it("submits the shared consent version and selected self-registration role", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example.invalid");
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        return new Response(JSON.stringify(user), { status: 201, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ error: {
        code: "UNAUTHENTICATED", message: "Registration required", details: { reason: "REGISTRATION_REQUIRED" },
        request_id: "00000000-0000-4000-8000-000000000002",
      } }), { status: 401, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const onRegistered = vi.fn();
    render(<RegisterScreen getToken={async () => "session-token"} displayName="Clerk Display Name" onRegistered={onRegistered} />);
    await screen.findByRole("heading", { name: "Set up your Atlas profile" });
    fireEvent.click(screen.getByLabelText(/Seller/));
    fireEvent.click(screen.getByLabelText(/I accept the displayed consent placeholder/));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Atlas" }));
    await waitFor(() => expect(onRegistered).toHaveBeenCalledTimes(1));
    const postCall = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(postCall).toBeDefined();
    const headers = new Headers(postCall?.[1]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer session-token");
    expect(headers.get("Idempotency-Key")).toBeTruthy();
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
      display_name: "Clerk Display Name",
      role: "SELLER",
      consent_version: CURRENT_CONSENT_VERSION,
    });
  });

  it("attaches the Clerk session token to API requests", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example.invalid");
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(user), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await atlasApi("/me", async () => "clerk-session-token");
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.headers).toBeInstanceOf(Headers);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer clerk-session-token");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://api.example.invalid/api/v1/me");
  });
});
