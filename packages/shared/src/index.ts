export const CURRENT_CONSENT_VERSION = "consent-2026-10-v1" as const;

export const USER_ROLES = Object.freeze(["BUYER", "SELLER", "BROKER", "ADMIN"] as const);

export type UserRole = (typeof USER_ROLES)[number];
