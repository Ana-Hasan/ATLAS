export function assertSeedSafety(env: NodeJS.ProcessEnv = process.env): void {
  if (env.ALLOW_UNSAFE_SEED === "true") return;

  if (env.NODE_ENV === "production") {
    throw new Error(
      "Seed/reset refused in production; set ALLOW_UNSAFE_SEED=true only for an intentional break-glass operation",
    );
  }

  const value = env.DATABASE_URL;
  let hostname: string;
  try {
    const url = new URL(value ?? "");
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
      throw new Error("not postgres");
    hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    throw new Error(
      "Seed/reset refused because DATABASE_URL is missing or is not a PostgreSQL URL",
    );
  }

  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "postgres"]);
  if (!localHosts.has(hostname) && !hostname.endsWith(".localhost")) {
    throw new Error(
      "Seed/reset refused because DATABASE_URL does not point to a local database; set ALLOW_UNSAFE_SEED=true only for an intentional break-glass operation",
    );
  }
}
