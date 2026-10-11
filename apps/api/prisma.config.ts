import "dotenv/config";
import { defineConfig } from "prisma/config";

const url =
  process.env.MIGRATION_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL ||
  "postgresql://invalid:invalid@localhost:5432/atlas";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: { url },
});
