import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { closeDb, getDb } from "../src/lib/db/index.js";
import { assertSeedSafety } from "../src/lib/db/seed-safety.js";
import { seedDatabase } from "./seed.js";

export async function resetDatabaseWithClient(db: PrismaClient): Promise<void> {
  await db.$transaction(async (transaction) => {
    await transaction.$executeRawUnsafe(
      'ALTER TABLE "events" DISABLE TRIGGER "events_append_only_rows"',
    );
    await transaction.$executeRawUnsafe(
      'ALTER TABLE "events" DISABLE TRIGGER "events_append_only_truncate"',
    );
    await transaction.$executeRawUnsafe(
      'TRUNCATE TABLE "notifications", "idempotency_records", "documents", "events", "transactions", "broker_provisions", "properties", "users"',
    );
    await transaction.$executeRawUnsafe(
      'ALTER TABLE "events" ENABLE TRIGGER "events_append_only_rows"',
    );
    await transaction.$executeRawUnsafe(
      'ALTER TABLE "events" ENABLE TRIGGER "events_append_only_truncate"',
    );
  });
  await seedDatabase(db);
}

export async function resetAndSeedDatabase(): Promise<void> {
  assertSeedSafety();
  const db = getDb();
  try {
    await resetDatabaseWithClient(db);
  } finally {
    await closeDb();
  }
}

async function main(): Promise<void> {
  await resetAndSeedDatabase();
  console.info("Atlas database reset and synthetic seed applied.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Reset failed");
    process.exitCode = 1;
  });
}
