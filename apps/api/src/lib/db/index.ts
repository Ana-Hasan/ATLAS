import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

let client: PrismaClient | undefined;

/** Return a lazily constructed Prisma client using the API runtime URL. */
export function getDb(): PrismaClient {
  if (client) return client;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to connect to PostgreSQL");

  const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 1_000, max: 5 });
  client = new PrismaClient({ adapter });
  return client;
}

/** Close the lazily created connection pool during graceful server shutdown. */
export async function closeDb(): Promise<void> {
  if (!client) return;
  const current = client;
  client = undefined;
  await current.$disconnect();
}
