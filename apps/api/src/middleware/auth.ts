import { verifyToken } from "@clerk/express";
import type { Request, RequestHandler } from "express";
import type { AppConfig } from "../config/env.js";
import { allowedOrigins } from "../config/env.js";
import { ApiError } from "./errors.js";

export type VerifiedIdentity = { clerkUserId: string };

export interface TokenVerifier {
  verify(token: string): Promise<VerifiedIdentity | null>;
}

const identities = new WeakMap<Request, VerifiedIdentity>();

export function getVerifiedIdentity(req: Request): VerifiedIdentity | undefined {
  return identities.get(req);
}

export function clearVerifiedIdentity(req: Request): void {
  identities.delete(req);
}

export function createClerkTokenVerifier(config: AppConfig): TokenVerifier {
  return {
    async verify(token) {
      try {
        const claims = await verifyToken(token, {
          secretKey: config.CLERK_SECRET_KEY,
          authorizedParties: allowedOrigins(config),
        });
        if (claims.iss !== config.CLERK_ISSUER_URL || typeof claims.sub !== "string" || !claims.sub) {
          return null;
        }
        return { clerkUserId: claims.sub };
      } catch {
        return null;
      }
    },
  };
}

function bearerToken(req: Request): string | null {
  const authorization = req.get("Authorization");
  if (!authorization) return null;
  const match = /^Bearer ([^\s]+)$/i.exec(authorization);
  return match?.[1] ?? null;
}

export function createIdentityVerificationMiddleware(verifier: TokenVerifier): RequestHandler {
  return async (req, res, next) => {
    const token = bearerToken(req);
    if (!token) {
      next(new ApiError(401, "UNAUTHENTICATED", "Authentication required"));
      return;
    }

    try {
      const identity = await verifier.verify(token);
      if (!identity) {
        next(new ApiError(401, "UNAUTHENTICATED", "Authentication required"));
        return;
      }
      identities.set(req, identity);
      res.once("finish", () => clearVerifiedIdentity(req));
      next();
    } catch {
      next(new ApiError(401, "UNAUTHENTICATED", "Authentication required"));
    }
  };
}
