import type { Request, RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import type { UserRole } from "@atlas/shared";
import { ApiError } from "./errors.js";
import { getVerifiedIdentity } from "./auth.js";

declare global {
  // Express exposes its request type through a global namespace augmentation.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authContext?: { userId: string; role: UserRole; requestId: string };
    }
  }
}

export function createLocalUserMiddleware(db: PrismaClient): RequestHandler {
  return async (req, _res, next) => {
    const identity = getVerifiedIdentity(req);
    if (!identity) {
      next(new ApiError(401, "UNAUTHENTICATED", "Authentication required"));
      return;
    }

    try {
      const user = await db.user.findUnique({ where: { clerkUserId: identity.clerkUserId } });
      if (!user) {
        next(new ApiError(401, "UNAUTHENTICATED", "Registration required", { reason: "REGISTRATION_REQUIRED" }));
        return;
      }
      if (user.deactivatedAt) {
        next(new ApiError(401, "UNAUTHENTICATED", "Account is deactivated"));
        return;
      }

      req.authContext = {
        userId: user.id,
        role: user.role as UserRole,
        requestId: req.requestId,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.authContext) {
      next(new ApiError(401, "UNAUTHENTICATED", "Authentication required"));
      return;
    }
    if (!roles.includes(req.authContext.role)) {
      next(new ApiError(403, "FORBIDDEN", "Operation not permitted"));
      return;
    }
    next();
  };
}

export function requireAuthContext(req: Request): NonNullable<Request["authContext"]> {
  if (!req.authContext) throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");
  return req.authContext;
}
