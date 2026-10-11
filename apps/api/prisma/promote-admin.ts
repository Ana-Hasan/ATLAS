import { createLogger } from "../src/lib/logger.js";
import { closeDb, getDb } from "../src/lib/db/index.js";

async function promoteAdmin(emailArgument: string | undefined): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error("DATABASE_URL must explicitly identify the database to update.");
  }
  if (!emailArgument?.trim()) {
    throw new Error("Usage: pnpm --filter @atlas/api promote-admin <email>");
  }

  const normalizedEmail = emailArgument.trim().toLowerCase();
  const db = getDb();
  const logger = createLogger(process.env.LOG_LEVEL ?? "info");
  try {
    const existing = await db.user.findUnique({ where: { email: normalizedEmail } });
    if (!existing) throw new Error("No local user exists for the supplied email.");

    if (existing.role !== "ADMIN") {
      await db.user.update({
        where: { id: existing.id },
        data: { role: "ADMIN", updatedAt: new Date() },
      });
      logger.info({ user_id: existing.id, previous_role: existing.role, role: "ADMIN" }, "User promoted to ADMIN");
    } else {
      logger.info({ user_id: existing.id, role: "ADMIN" }, "User already has ADMIN role");
    }
    process.stdout.write("Admin role confirmed for the matching local user.\n");
  } finally {
    await closeDb();
  }
}

promoteAdmin(process.argv[2]).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Admin promotion failed.";
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
