import { randomUUID } from "node:crypto";
import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { PrismaClient, User } from "@prisma/client";
import { CURRENT_CONSENT_VERSION } from "@atlas/shared";
import type { ClerkUserProvider } from "../auth/clerk-user-provider.js";
import { clearVerifiedIdentity, getVerifiedIdentity } from "../middleware/auth.js";
import { ApiError } from "../middleware/errors.js";
import { requireAuthContext } from "../middleware/user-context.js";

const registerBody = z.object({
  display_name: z.string().trim().min(1).max(120),
  role: z.enum(["BUYER", "SELLER"]),
  consent_version: z.literal(CURRENT_CONSENT_VERSION),
}).strict();

const userResponse = (user: {
  id: string;
  email: string;
  displayName: string;
  role: string;
  brokerId: string | null;
  createdAt: Date;
}) => ({
  id: user.id,
  email: user.email,
  display_name: user.displayName,
  role: user.role,
  broker_id: user.brokerId,
  created_at: user.createdAt.toISOString(),
});

function requiredIdempotencyKey(req: Request): void {
  const key = req.get("Idempotency-Key");
  if (!key || key.length > 128) {
    throw new ApiError(400, "VALIDATION_FAILED", "A valid Idempotency-Key header is required");
  }
}

async function createOrReturnUser(
  db: PrismaClient,
  profile: { email: string; displayName: string },
  clerkUserId: string,
  requestedRole: "BUYER" | "SELLER",
): Promise<{ user: User; created: boolean }> {
  try {
    return await db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { clerkUserId } });
      if (existing?.deactivatedAt) {
        throw new ApiError(401, "UNAUTHENTICATED", "Account is deactivated");
      }
      if (existing) return { user: existing, created: false };

      const id = randomUUID();
      const user = await tx.user.create({
        data: {
          id,
          clerkUserId,
          email: profile.email,
          displayName: profile.displayName,
          role: requestedRole,
          consentVersion: CURRENT_CONSENT_VERSION,
          consentAt: new Date(),
        },
      });

      const claim = await tx.brokerProvision.updateMany({
        where: { email: profile.email, claimedByUserId: null },
        data: { claimedByUserId: id },
      });
      if (claim.count === 1) {
        const provision = await tx.brokerProvision.findUnique({ where: { email: profile.email } });
        if (provision) {
          const broker = await tx.user.update({
            where: { id },
            data: { role: "BROKER", brokerId: provision.brokerId },
          });
          return { user: broker, created: true };
        }
      }
      return { user, created: true };
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const existing = await db.user.findUnique({ where: { clerkUserId } });
      if (existing) return { user: existing, created: false };
      throw new ApiError(409, "STAGE_CONFLICT", "Registration conflicts with an existing account");
    }
    throw error;
  }
}

export function createRegisterHandler(db: PrismaClient, clerkUsers: ClerkUserProvider): RequestHandler {
  return async (req, res, next) => {
    const identity = getVerifiedIdentity(req);
    try {
      requiredIdempotencyKey(req);
      const parsed = registerBody.safeParse(req.body);
      if (!parsed.success) {
        throw new ApiError(400, "VALIDATION_FAILED", "Request validation failed", {
          fields: parsed.error.issues.map((issue) => issue.path.join(".")),
        });
      }
      if (!identity) throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");

      let profile;
      try {
        profile = await clerkUsers.getProfile(identity.clerkUserId);
      } catch {
        throw new ApiError(500, "INTERNAL", "Internal server error");
      }
      if (!profile.primaryEmail || !profile.primaryEmailVerified) {
        throw new ApiError(422, "PRECONDITION_FAILED", "A verified primary email is required", {
          missing: ["verified_email"],
        });
      }

      const email = profile.primaryEmail.trim().toLowerCase();
      const fromEmail = email.split("@", 1)[0] ?? "Atlas user";
      const displayName = (profile.displayName?.trim() || fromEmail).slice(0, 120);
      const result = await createOrReturnUser(
        db,
        { email, displayName },
        identity.clerkUserId,
        parsed.data.role,
      );
      req.log?.info({ request_id: req.requestId, user_id: result.user.id }, "Local user registration resolved");
      res.status(result.created ? 201 : 200).json(userResponse(result.user));
    } catch (error) {
      next(error);
    } finally {
      if (identity) clearVerifiedIdentity(req);
    }
  };
}

export function createMeRouter(db: PrismaClient): Router {
  const router = Router();
  router.get("/me", async (req, res, next) => {
    const { userId } = requireAuthContext(req);
    try {
      const user = await db.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new ApiError(401, "UNAUTHENTICATED", "Registration required", { reason: "REGISTRATION_REQUIRED" });
      }
      if (user.deactivatedAt) throw new ApiError(401, "UNAUTHENTICATED", "Account is deactivated");
      res.status(200).json(userResponse(user));
    } catch (error) {
      next(error);
    }
  });
  return router;
}
