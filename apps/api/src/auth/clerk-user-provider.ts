import { createClerkClient } from "@clerk/express";
import type { AppConfig } from "../config/env.js";

export type VerifiedClerkProfile = {
  primaryEmail: string | null;
  primaryEmailVerified: boolean;
  displayName: string | null;
};

export interface ClerkUserProvider {
  getProfile(clerkUserId: string): Promise<VerifiedClerkProfile>;
}

export function createClerkUserProvider(config: AppConfig): ClerkUserProvider {
  const clerk = createClerkClient({
    secretKey: config.CLERK_SECRET_KEY,
    publishableKey: config.CLERK_PUBLISHABLE_KEY,
  });

  return {
    async getProfile(clerkUserId) {
      const user = await clerk.users.getUser(clerkUserId);
      const primary = user.emailAddresses.find((email) => email.id === user.primaryEmailAddressId);
      const displayName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
      return {
        primaryEmail: primary?.emailAddress ?? null,
        primaryEmailVerified: primary?.verification?.status === "verified",
        displayName: displayName || user.username || null,
      };
    },
  };
}
