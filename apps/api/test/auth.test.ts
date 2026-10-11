import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Writable } from "node:stream";
import { Router } from "express";
import pino, { type Logger } from "pino";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { CURRENT_CONSENT_VERSION, USER_ROLES, type UserRole } from "@atlas/shared";
import type { AppConfig } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { getDb } from "../src/lib/db/index.js";
import type { ClerkUserProvider, VerifiedClerkProfile } from "../src/auth/clerk-user-provider.js";
import type { TokenVerifier, VerifiedIdentity } from "../src/middleware/auth.js";
import { createRoleTestRouter } from "./support/role-routes.js";

const db = getDb();
const apiDirectory = resolve(fileURLToPath(new URL("../", import.meta.url)));
const trackedUserIds = new Set<string>();
const trackedClerkIds = new Set<string>();
const trackedProvisionIds = new Set<string>();
const tokenProfiles = new Map<string, VerifiedIdentity>();
const profiles = new Map<string, VerifiedClerkProfile>();

const config = {
  NODE_ENV: "test",
  PORT: 4000,
  DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://atlas:atlas@localhost:5432/atlas",
  CLERK_SECRET_KEY: "sk_test_replace-me",
  CLERK_PUBLISHABLE_KEY: "pk_test_replace-me",
  CLERK_ISSUER_URL: "https://clerk.example.invalid",
  OBJECT_STORAGE_ENDPOINT: "https://s3.example.invalid",
  OBJECT_STORAGE_REGION: "us-east-1",
  OBJECT_STORAGE_BUCKET: "atlas-private",
  OBJECT_STORAGE_ACCESS_KEY_ID: "replace-me",
  OBJECT_STORAGE_SECRET_ACCESS_KEY: "replace-me",
  CORS_ALLOWED_ORIGINS: "http://localhost:3000,https://atlas.example.invalid",
  RATE_LIMIT_REDIS_URL: "redis://localhost:6379",
  LOG_LEVEL: "silent",
  APP_BASE_URL: "http://localhost:3000",
} satisfies AppConfig;

function makeIdentity(profile: VerifiedClerkProfile, clerkUserId = `user_${randomUUID()}`) {
  const token = `test-token-${randomUUID()}`;
  tokenProfiles.set(token, { clerkUserId });
  profiles.set(clerkUserId, profile);
  trackedClerkIds.add(clerkUserId);
  return { token, clerkUserId };
}

function makeApp(options: {
  rateLimit?: { windowMs: number; limit: number };
  db?: PrismaClient;
  logger?: Logger;
  testRoutes?: Router;
} = {}) {
  const verifier: TokenVerifier = {
    verify: vi.fn(async (token) => tokenProfiles.get(token) ?? null),
  };
  const clerkUsers: ClerkUserProvider = {
    getProfile: vi.fn(async (clerkUserId) => profiles.get(clerkUserId) ?? {
      primaryEmail: null,
      primaryEmailVerified: false,
      displayName: null,
    }),
  };
  const app = createApp({
    config,
    logger: options.logger ?? pino({ level: "silent" }),
    version: "2.0.0",
    readinessCheck: async () => undefined,
    registrationRateLimitOverride: options.rateLimit,
    tokenVerifier: verifier,
    clerkUsers,
    db: options.db ?? db,
    testRoutes: options.testRoutes,
  });
  return { app, verifier };
}

function registrationBody(role: "BUYER" | "SELLER" = "BUYER", additions: Record<string, unknown> = {}) {
  return {
    display_name: "Untrusted browser name",
    role,
    consent_version: CURRENT_CONSENT_VERSION,
    ...additions,
  };
}

function register(app: ReturnType<typeof makeApp>["app"], token: string, body: Record<string, unknown> = registrationBody()) {
  return request(app)
    .post("/api/v1/auth/register")
    .set("Authorization", `Bearer ${token}`)
    .set("Idempotency-Key", randomUUID())
    .send(body);
}

async function createUser(role: UserRole, email = `fixture-${randomUUID()}@atlas.example.invalid`, deactivated = false) {
  const user = await db.user.create({
    data: {
      clerkUserId: `fixture_${randomUUID()}`,
      email,
      displayName: `Fixture ${role}`,
      role,
      brokerId: role === "BROKER" ? `BRK-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}` : null,
      consentVersion: CURRENT_CONSENT_VERSION,
      consentAt: new Date(),
      deactivatedAt: deactivated ? new Date() : null,
    },
  });
  trackedUserIds.add(user.id);
  trackedClerkIds.add(user.clerkUserId);
  return user;
}

async function createProvision(email: string) {
  const creator = await createUser("ADMIN");
  const provision = await db.brokerProvision.create({
    data: {
      email,
      displayName: "Provisioned Broker",
      brokerId: `BRK-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`,
      createdByUserId: creator.id,
    },
  });
  trackedProvisionIds.add(provision.id);
  return provision;
}

function withToken(token: string) {
  return { Authorization: `Bearer ${token}` };
}

describe("Chunk 3 authentication and role resolution (BR-25, BR-26, P-01, AC-18, NFR-07)", () => {
  it("rejects missing, malformed, expired, and wrong-signature tokens without echoing credentials", async () => {
    const { app } = makeApp();
    for (const authorization of [undefined, "Bearer", "Basic malformed", "Bearer expired-token", "Bearer wrong-signature-token"]) {
      const call = request(app).get("/api/v1/me");
      if (authorization) call.set("Authorization", authorization);
      const response = await call.expect(401);
      expect(response.body.error).toMatchObject({ code: "UNAUTHENTICATED", details: {} });
      expect(JSON.stringify(response.body)).not.toContain("expired-token");
      expect(JSON.stringify(response.body)).not.toContain("wrong-signature-token");
      expect(JSON.stringify(response.body)).not.toContain("stack");
    }
  });

  it("allows an authenticated unregistered identity only to register; protected routes require a local row", async () => {
    const identity = makeIdentity({
      primaryEmail: `new-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: "Verified Name",
    });
    const { app } = makeApp();
    const profile = await register(app, identity.token).expect(201);
    expect(profile.body.display_name).toBe("Verified Name");
    const me = await request(app).get("/api/v1/me").set(withToken(identity.token)).expect(200);
    expect(me.body.id).toBe(profile.body.id);

    const otherIdentity = makeIdentity({
      primaryEmail: `not-registered-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: "Unregistered",
    });
    const protectedResponse = await request(app)
      .get("/api/v1/unknown-protected-route")
      .set(withToken(otherIdentity.token))
      .expect(401);
    expect(protectedResponse.body.error).toMatchObject({
      code: "UNAUTHENTICATED",
      details: { reason: "REGISTRATION_REQUIRED" },
    });
  });

  it.each(["BUYER", "SELLER"] as const)("registers %s using Clerk identity data and stores consent", async (role) => {
    const identity = makeIdentity({
      primaryEmail: `register-${role.toLowerCase()}-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: `Clerk ${role} Name`,
    });
    const { app } = makeApp();
    const response = await register(app, identity.token, registrationBody(role)).expect(201);
    expect(response.body).toEqual({
      id: expect.any(String),
      email: expect.stringMatching(new RegExp(`^register-${role.toLowerCase()}-.*@atlas\\.example\\.invalid$`)),
      display_name: `Clerk ${role} Name`,
      role,
      broker_id: null,
      created_at: expect.any(String),
    });
    const row = await db.user.findUnique({ where: { clerkUserId: identity.clerkUserId } });
    expect(row).toMatchObject({ role, consentVersion: CURRENT_CONSENT_VERSION });
    expect(row?.consentAt.getTime()).toBeGreaterThan(0);
    expect(row?.email).toBe(response.body.email);
    trackedUserIds.add(row!.id);
  });

  it.each([
    ["ADMIN", "role must not grant ADMIN"],
    ["BROKER", "role must not grant BROKER"],
    ["UNKNOWN", "role must be recognized"],
  ])("rejects a disallowed self-registration role (%s)", async (role) => {
    const identity = makeIdentity({
      primaryEmail: `invalid-role-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: "No User",
    });
    const { app } = makeApp();
    const response = await register(app, identity.token, registrationBody("BUYER", { role })).expect(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
    expect(await db.user.findUnique({ where: { clerkUserId: identity.clerkUserId } })).toBeNull();
  });

  it("rejects unknown request fields, missing consent, and unknown consent versions", async () => {
    const identity = makeIdentity({
      primaryEmail: `invalid-body-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: "No User",
    });
    const { app } = makeApp();
    for (const body of [
      registrationBody("BUYER", { email: "attacker@example.invalid" }),
      { display_name: "Browser", role: "BUYER" },
      registrationBody("BUYER", { consent_version: "unknown-version" }),
    ]) {
      const response = await register(app, identity.token, body).expect(400);
      expect(response.body.error.code).toBe("VALIDATION_FAILED");
      expect(await db.user.findUnique({ where: { clerkUserId: identity.clerkUserId } })).toBeNull();
    }
  });

  it("returns PRECONDITION_FAILED when the Clerk identity lacks a verified primary email", async () => {
    const identity = makeIdentity({
      primaryEmail: null,
      primaryEmailVerified: false,
      displayName: "No Email",
    });
    const { app } = makeApp();
    const response = await register(app, identity.token).expect(422);
    expect(response.body.error).toMatchObject({
      code: "PRECONDITION_FAILED",
      details: { missing: ["verified_email"] },
    });
    expect(await db.user.findUnique({ where: { clerkUserId: identity.clerkUserId } })).toBeNull();
  });

  it("keeps registration idempotent and never changes an existing role", async () => {
    const identity = makeIdentity({
      primaryEmail: `repeat-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: "Clerk Profile Name",
    });
    const { app } = makeApp();
    const first = await register(app, identity.token, registrationBody("BUYER")).expect(201);
    const second = await register(app, identity.token, registrationBody("SELLER")).expect(200);
    expect(second.body).toEqual(first.body);
    const rows = await db.user.findMany({ where: { clerkUserId: identity.clerkUserId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.role).toBe("BUYER");
    trackedUserIds.add(rows[0]!.id);
  });

  it("handles concurrent duplicate registration without creating duplicate rows or returning 500", async () => {
    const identity = makeIdentity({
      primaryEmail: `concurrent-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: "Concurrent User",
    });
    const { app } = makeApp();
    const [first, second] = await Promise.all([
      register(app, identity.token, registrationBody("BUYER")),
      register(app, identity.token, registrationBody("BUYER")),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(first.body.id).toBe(second.body.id);
    expect(await db.user.count({ where: { clerkUserId: identity.clerkUserId } })).toBe(1);
    trackedUserIds.add(first.body.id as string);
  });

  it("claims a broker provision using the verified primary email and ignores the requested role", async () => {
    const email = `broker-${randomUUID()}@atlas.example.invalid`;
    const provision = await createProvision(email);
    const identity = makeIdentity({ primaryEmail: email, primaryEmailVerified: true, displayName: "Verified Broker" });
    const { app } = makeApp();
    const response = await register(app, identity.token, registrationBody("BUYER")).expect(201);
    expect(response.body).toMatchObject({ role: "BROKER", broker_id: provision.brokerId, display_name: "Verified Broker" });
    const claimed = await db.brokerProvision.findUnique({ where: { id: provision.id } });
    expect(claimed?.claimedByUserId).toBe(response.body.id);
    trackedUserIds.add(response.body.id as string);
  });

  it("does not match an unverified primary email to a broker provision", async () => {
    const email = `unverified-${randomUUID()}@atlas.example.invalid`;
    const provision = await createProvision(email);
    const identity = makeIdentity({ primaryEmail: email, primaryEmailVerified: false, displayName: "Unverified" });
    const { app } = makeApp();
    const response = await register(app, identity.token).expect(422);
    expect(response.body.error.code).toBe("PRECONDITION_FAILED");
    expect((await db.brokerProvision.findUnique({ where: { id: provision.id } }))?.claimedByUserId).toBeNull();
    expect(await db.user.findUnique({ where: { clerkUserId: identity.clerkUserId } })).toBeNull();
  });

  it("allows at most one concurrent registration to claim a broker provision", async () => {
    const email = `broker-race-${randomUUID()}@atlas.example.invalid`;
    const provision = await createProvision(email);
    const firstIdentity = makeIdentity({ primaryEmail: email, primaryEmailVerified: true, displayName: "Broker A" });
    const secondIdentity = makeIdentity({ primaryEmail: email, primaryEmailVerified: true, displayName: "Broker B" });
    const { app } = makeApp();
    const responses = await Promise.all([
      register(app, firstIdentity.token, registrationBody("BUYER")),
      register(app, secondIdentity.token, registrationBody("SELLER")),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const brokerUser = await db.user.findFirst({ where: { email, role: "BROKER" } });
    const matchingProvision = await db.brokerProvision.findUnique({ where: { id: provision.id } });
    expect(brokerUser).not.toBeNull();
    expect(matchingProvision?.claimedByUserId).toBe(brokerUser?.id);
    trackedUserIds.add(brokerUser!.id);
  });

  it("uses the local database role instead of any ADMIN claim represented by the token", async () => {
    const user = await createUser("BUYER");
    const identity = makeIdentity({
      primaryEmail: user.email,
      primaryEmailVerified: true,
      displayName: user.displayName,
    }, user.clerkUserId);
    const token = "token-with-admin-claim";
    tokenProfiles.set(token, { clerkUserId: identity.clerkUserId });
    const { app } = makeApp({ testRoutes: createRoleTestRouter() });
    await request(app).get("/api/v1/__test/roles/admin").set(withToken(token)).expect(403);
    await request(app).get("/api/v1/__test/roles/buyer").set(withToken(token)).expect(200);
  });

  it("rejects deactivated users as unauthenticated", async () => {
    const user = await createUser("SELLER", undefined, true);
    const identity = makeIdentity({
      primaryEmail: user.email,
      primaryEmailVerified: true,
      displayName: user.displayName,
    }, user.clerkUserId);
    const { app } = makeApp();
    const response = await request(app).get("/api/v1/me").set(withToken(identity.token)).expect(401);
    expect(response.body.error).toMatchObject({ code: "UNAUTHENTICATED", details: {} });
  });

  it("enforces the complete role matrix on test-only protected routes", async () => {
    const users = new Map<UserRole, { token: string }>();
    for (const role of USER_ROLES) {
      const user = await createUser(role);
      const identity = makeIdentity({ primaryEmail: user.email, primaryEmailVerified: true, displayName: user.displayName }, user.clerkUserId);
      users.set(role, identity);
    }
    const { app } = makeApp({ testRoutes: createRoleTestRouter() });
    await request(app).get("/api/v1/__test/roles/buyer").expect(401);
    for (const [callerRole, identity] of users) {
      for (const targetRole of USER_ROLES) {
        const expectedStatus = callerRole === targetRole ? 200 : 403;
        await request(app)
          .get(`/api/v1/__test/roles/${targetRole.toLowerCase()}`)
          .set(withToken(identity.token))
          .expect(expectedStatus);
      }
    }
  });

  it("returns exactly the OpenAPI profile fields for each role", async () => {
    const { app } = makeApp();
    for (const role of USER_ROLES) {
      const user = await createUser(role);
      const identity = makeIdentity({ primaryEmail: user.email, primaryEmailVerified: true, displayName: user.displayName }, user.clerkUserId);
      const response = await request(app).get("/api/v1/me").set(withToken(identity.token)).expect(200);
      expect(Object.keys(response.body).sort()).toEqual(["broker_id", "created_at", "display_name", "email", "id", "role"]);
      expect(response.body).toEqual({
        id: user.id,
        email: user.email,
        display_name: user.displayName,
        role,
        broker_id: user.brokerId,
        created_at: user.createdAt.toISOString(),
      });
    }
  });

  it("returns RATE_LIMITED for registration IP limits before token verification", async () => {
    const { app, verifier } = makeApp({ rateLimit: { windowMs: 60_000, limit: 1 } });
    await request(app).post("/api/v1/auth/register").set("X-Forwarded-For", "198.51.100.10").expect(401);
    const response = await request(app)
      .post("/api/v1/auth/register")
      .set("X-Forwarded-For", "198.51.100.10")
      .expect(429);
    expect(response.body.error).toMatchObject({ code: "RATE_LIMITED", details: {} });
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it("enforces the registration per-user limit after successful token verification", async () => {
    const identity = makeIdentity({
      primaryEmail: `user-limit-${randomUUID()}@atlas.example.invalid`,
      primaryEmailVerified: true,
      displayName: "User Limit",
    });
    const { app, verifier } = makeApp({ rateLimit: { windowMs: 60_000, limit: 1 } });
    await register(app, identity.token).set("X-Forwarded-For", "198.51.100.20").expect(201);
    const response = await register(app, identity.token).set("X-Forwarded-For", "198.51.100.21").expect(429);
    expect(response.body.error.code).toBe("RATE_LIMITED");
    expect(verifier.verify).toHaveBeenCalledTimes(2);
  });

  it("logs request ID and user ID without email, token, or authorization header", async () => {
    const email = `private-${randomUUID()}@atlas.example.invalid`;
    const token = `private-token-${randomUUID()}`;
    const identity = makeIdentity({ primaryEmail: email, primaryEmailVerified: true, displayName: "Private User" });
    tokenProfiles.set(token, { clerkUserId: identity.clerkUserId });
    const lines: string[] = [];
    const sink = new Writable({ write(chunk, _encoding, callback) { lines.push(chunk.toString()); callback(); } });
    const { app } = makeApp({ logger: pino({ level: "info" }, sink) });
    await register(app, token).expect(201);
    const output = lines.join("\n");
    const user = await db.user.findUnique({ where: { clerkUserId: identity.clerkUserId } });
    expect(output).toContain("request_id");
    expect(output).toContain(user!.id);
    expect(output).not.toContain(email);
    expect(output).not.toContain(token);
    expect(output).not.toContain("Authorization");
    trackedUserIds.add(user!.id);
  });

  it("does not mount test-only routes in a production app", async () => {
    const user = await createUser("BUYER");
    const identity = makeIdentity({ primaryEmail: user.email, primaryEmailVerified: true, displayName: user.displayName }, user.clerkUserId);
    const productionApp = createApp({
      config: { ...config, NODE_ENV: "production" },
      logger: pino({ level: "silent" }),
      version: "2.0.0",
      readinessCheck: async () => undefined,
      tokenVerifier: { verify: async () => ({ clerkUserId: identity.clerkUserId }) },
      clerkUsers: { getProfile: async () => ({ primaryEmail: null, primaryEmailVerified: false, displayName: null }) },
      db,
      testRoutes: createRoleTestRouter(),
    });
    await request(productionApp).get("/api/v1/__test/roles/buyer").set(withToken("production-token")).expect(404);
  });

  it("promotes an existing user idempotently by CLI, rejects unknown email, and exposes no HTTP route", async () => {
    const user = await createUser("SELLER");
    const runCli = (email: string) => spawnSync(
      process.execPath,
      ["--import", "tsx", "prisma/promote-admin.ts", email],
      { cwd: apiDirectory, env: process.env, encoding: "utf8", timeout: 20_000 },
    );
    const promoted = runCli(user.email);
    expect(promoted.status).toBe(0);
    expect(`${promoted.stdout}${promoted.stderr}`).not.toContain(user.email);
    expect(await db.user.findUnique({ where: { id: user.id } })).toMatchObject({ role: "ADMIN" });
    const repeated = runCli(user.email);
    expect(repeated.status).toBe(0);
    expect((await db.user.findUnique({ where: { id: user.id } }))?.role).toBe("ADMIN");

    const missing = runCli(`absent-${randomUUID()}@atlas.example.invalid`);
    expect(missing.status).toBe(1);
    expect(`${missing.stdout}${missing.stderr}`).toContain("No local user exists");
    expect(`${missing.stdout}${missing.stderr}`).not.toContain("absent-");

    const identity = makeIdentity({ primaryEmail: user.email, primaryEmailVerified: true, displayName: user.displayName }, user.clerkUserId);
    const { app } = makeApp();
    await request(app).post("/api/v1/admin/promote-admin").set(withToken(identity.token)).send({ email: "x" }).expect(404);
  });

  it("refuses the admin CLI without an explicitly configured database target", () => {
    const child = spawnSync(process.execPath, ["--import", "tsx", "prisma/promote-admin.ts", "person@example.invalid"], {
      cwd: apiDirectory,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(child.status).toBe(1);
    expect(`${child.stdout}${child.stderr}`).toContain("DATABASE_URL must explicitly identify");
  });
});

afterAll(async () => {
  if (trackedUserIds.size > 0) {
    await db.brokerProvision.updateMany({
      where: { claimedByUserId: { in: [...trackedUserIds] } },
      data: { claimedByUserId: null },
    });
  }
  if (trackedProvisionIds.size > 0) {
    await db.brokerProvision.deleteMany({ where: { id: { in: [...trackedProvisionIds] } } });
  }
  if (trackedClerkIds.size > 0) {
    await db.user.deleteMany({ where: { clerkUserId: { in: [...trackedClerkIds] } } });
  }
});
