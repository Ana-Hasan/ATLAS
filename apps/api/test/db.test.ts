import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { closeDb, getDb } from "../src/lib/db/index.js";
import { assertSeedSafety } from "../src/lib/db/seed-safety.js";
import { resetDatabaseWithClient } from "../prisma/reset.js";
import { seedDatabase, SEED_EXPECTED_COUNTS } from "../prisma/seed.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required for real-Postgres tests");
const pool = new Pool({ connectionString, connectionTimeoutMillis: 2_000, max: 4 });
const fixture = randomUUID();
const ids = {
  admin: randomUUID(),
  buyer: randomUUID(),
  seller: randomUUID(),
  broker: randomUUID(),
  property: randomUUID(),
  transaction: randomUUID(),
  document: randomUUID(),
  event: randomUUID(),
  notification: randomUUID(),
  provision: randomUUID(),
  idempotency: randomUUID(),
};

const expectedChecks = [
  "users_role_check",
  "users_display_name_check",
  "users_email_normalized_check",
  "users_broker_id_format_check",
  "users_broker_role_check",
  "users_consent_version_check",
  "properties_address_check",
  "properties_pincode_check",
  "properties_unit_check",
  "properties_type_check",
  "transactions_participants_distinct_check",
  "transactions_broker_confirmation_check",
  "transactions_stage_check",
  "transactions_lender_name_check",
  "transactions_loan_reference_check",
  "transactions_payment_simulated_check",
  "transactions_payment_reference_check",
  "transactions_registration_reference_check",
  "transactions_cancellation_reason_check",
  "transactions_cancellation_note_check",
  "transactions_cancel_reason_required_check",
  "transactions_version_positive_check",
  "documents_type_check",
  "documents_verification_status_check",
  "documents_verification_reason_check",
  "documents_rejection_reason_required_check",
  "documents_filename_check",
  "documents_media_type_check",
  "documents_size_check",
  "documents_checksum_check",
  "events_actor_type_check",
  "events_actor_consistency_check",
  "events_type_check",
  "broker_provisions_email_normalized_check",
  "broker_provisions_display_name_check",
  "broker_provisions_broker_id_check",
  "idempotency_records_key_length_check",
  "idempotency_records_hash_check",
  "idempotency_records_response_status_check",
  "idempotency_records_expiry_check",
].sort();

const requiredMigrations = [
  "202610080001_initial_schema",
  "202610080002_indexes_and_event_guard",
  "202610080003_disjoint_event_actor_checks",
] as const;

async function insertFixtureRows(): Promise<void> {
  await pool.query(
    `INSERT INTO users (id, clerk_user_id, email, display_name, role, broker_id, consent_version, consent_at)
     VALUES
       ($1, $2, $3, 'Fixture Admin', 'ADMIN', NULL, 'test-v1', now()),
       ($4, $5, $6, 'Fixture Buyer', 'BUYER', NULL, 'test-v1', now()),
       ($7, $8, $9, 'Fixture Seller', 'SELLER', NULL, 'test-v1', now()),
       ($10, $11, $12, 'Fixture Broker', 'BROKER', 'BRK-FIXT01', 'test-v1', now())`,
    [
      ids.admin,
      `clerk_admin_${fixture}`,
      `admin_${fixture}@example.invalid`,
      ids.buyer,
      `clerk_buyer_${fixture}`,
      `buyer_${fixture}@example.invalid`,
      ids.seller,
      `clerk_seller_${fixture}`,
      `seller_${fixture}@example.invalid`,
      ids.broker,
      `clerk_broker_${fixture}`,
      `broker_${fixture}@example.invalid`,
    ],
  );
  await pool.query(
    `INSERT INTO properties (id, address, pincode, normalized_address_key, property_type, created_by_user_id)
     VALUES ($1, 'Fixture Address', '100001', $2, 'HOUSE', $3)`,
    [ids.property, `fixture ${fixture}`, ids.buyer],
  );
  await pool.query(
    `INSERT INTO transactions (id, property_id, buyer_user_id, seller_user_id, created_by_user_id)
     VALUES ($1, $2, $3, $4, $3)`,
    [ids.transaction, ids.property, ids.buyer, ids.seller],
  );
  await pool.query(
    `INSERT INTO documents (id, transaction_id, property_id, uploaded_by_user_id, type, storage_key, original_filename, media_type, size_bytes, sha256_checksum)
     VALUES ($1, $2, $3, $4, 'AGREEMENT', $5, 'fixture.pdf', 'application/pdf', 1, repeat('a', 64))`,
    [ids.document, ids.transaction, ids.property, ids.buyer, `fixture/${fixture}`],
  );
  await pool.query(
    `INSERT INTO events (id, property_id, transaction_id, actor_user_id, actor_type, type, payload)
     VALUES ($1, $2, $3, $4, 'USER', 'TRANSACTION_CREATED', '{}'::jsonb)`,
    [ids.event, ids.property, ids.transaction, ids.buyer],
  );
  await pool.query(
    "INSERT INTO notifications (id, recipient_user_id, event_id) VALUES ($1, $2, $3)",
    [ids.notification, ids.buyer, ids.event],
  );
  await pool.query(
    "INSERT INTO broker_provisions (id, email, display_name, broker_id, created_by_user_id, claimed_by_user_id) VALUES ($1, $2, 'Fixture Broker', 'BRK-TEST01', $3, $4)",
    [ids.provision, `provision_${fixture}@example.invalid`, ids.admin, ids.broker],
  );
  await pool.query(
    `INSERT INTO idempotency_records (id, actor_user_id, idempotency_key, route_key, request_hash, response_status, response_body, expires_at, created_at)
     VALUES ($1, $2, $3, 'POST:/fixture', repeat('b', 64), 201, '{}'::jsonb, $4::timestamptz + interval '24 hours', $4::timestamptz)`,
    [ids.idempotency, ids.buyer, fixture, new Date("2026-10-08T00:00:00Z")],
  );
}

async function expectCheckFailure(
  client: PoolClient,
  constraint: string,
  sql: string,
  values: unknown[] = [],
): Promise<void> {
  await client.query("SAVEPOINT check_case");
  let caught: unknown;
  try {
    await client.query(sql, values);
  } catch (error) {
    caught = error;
  }
  await client.query("ROLLBACK TO SAVEPOINT check_case");
  await client.query("RELEASE SAVEPOINT check_case");
  expect(caught, `${constraint} should reject the row`).toBeDefined();
  expect((caught as { code?: string }).code).toBe("23514");
  expect((caught as { constraint?: string }).constraint).toBe(constraint);
}

function columnsFromSchemaMmd(contents: string): Map<string, string[]> {
  const tables = new Map<string, string[]>();
  for (const match of contents.matchAll(/^    ([a-z_]+) \{\r?\n([\s\S]*?)^    \}/gm)) {
    const columns = match[2]!
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/)[1])
      .filter((column): column is string => Boolean(column));
    tables.set(match[1]!, columns.sort());
  }
  return tables;
}

describe("PostgreSQL schema and constraints", () => {
  beforeAll(async () => {
    await pool.query("SELECT 1");
    await insertFixtureRows();
  });

  it("has the required migrations applied in order and matches schema.mmd tables and columns", async () => {
    const migrations = await pool.query<{
      migration_name: string;
      finished_at: Date | null;
      rolled_back_at: Date | null;
    }>(
      "SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY migration_name",
    );
    const requiredHistory = migrations.rows.filter((row) =>
      requiredMigrations.includes(row.migration_name as (typeof requiredMigrations)[number]),
    );
    expect(requiredHistory.map((row) => row.migration_name)).toEqual(requiredMigrations);
    expect(requiredHistory.every((row) => row.finished_at && !row.rolled_back_at)).toBe(true);
    expect(
      requiredHistory.every(
        (row, index) => index === 0 || row.finished_at! >= requiredHistory[index - 1]!.finished_at!,
      ),
    ).toBe(true);

    const diagram = columnsFromSchemaMmd(
      await readFile(new URL("../../../docs/schema.mmd", import.meta.url), "utf8"),
    );
    const actualTables = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name`,
    );
    expect(actualTables.rows.map((row) => row.table_name)).toEqual([...diagram.keys()].sort());

    for (const [table, expectedColumns] of diagram) {
      const result = await pool.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY column_name",
        [table],
      );
      expect(
        result.rows.map((row) => row.column_name),
        table,
      ).toEqual(expectedColumns);
    }
  });

  it("stores stage values identical to transitions.yaml in its CHECK constraint", async () => {
    const transitionDoc = parse(
      await readFile(new URL("../../../docs/transitions.yaml", import.meta.url), "utf8"),
    ) as { stages: string[] };
    const constraint = await pool.query<{ definition: string }>(
      `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid = 'transactions'::regclass AND conname = 'transactions_stage_check'`,
    );
    const databaseStages = [...constraint.rows[0]!.definition.matchAll(/'([^']+)'/g)].map(
      (match) => match[1],
    );
    expect(databaseStages).toEqual(transitionDoc.stages);
  });

  it("defines explicit RESTRICT behavior for every foreign key", async () => {
    const result = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM pg_constraint WHERE contype = 'f' AND confdeltype = 'r' AND confupdtype = 'r'",
    );
    const foreignKeys = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM pg_constraint WHERE contype = 'f'",
    );
    expect(Number(result.rows[0]!.count)).toBeGreaterThan(0);
    expect(result.rows[0]!.count).toBe(foreignKeys.rows[0]!.count);
  });

  it("covers and rejects every declared CHECK violation while accepting the fixture rows", async () => {
    const client = await pool.connect();
    const violations: Array<[string, string, unknown[]]> = [
      ["users_role_check", "UPDATE users SET role = 'INVALID' WHERE id = $1", [ids.buyer]],
      ["users_display_name_check", "UPDATE users SET display_name = '' WHERE id = $1", [ids.buyer]],
      [
        "users_email_normalized_check",
        "UPDATE users SET email = upper(email) WHERE id = $1",
        [ids.buyer],
      ],
      [
        "users_broker_id_format_check",
        "UPDATE users SET role = 'BROKER', broker_id = 'BAD' WHERE id = $1",
        [ids.buyer],
      ],
      [
        "users_broker_role_check",
        "UPDATE users SET role = 'SELLER', broker_id = 'BRK-ABC123' WHERE id = $1",
        [ids.buyer],
      ],
      [
        "users_consent_version_check",
        "UPDATE users SET consent_version = '' WHERE id = $1",
        [ids.buyer],
      ],
      [
        "properties_address_check",
        "UPDATE properties SET address = '' WHERE id = $1",
        [ids.property],
      ],
      [
        "properties_pincode_check",
        "UPDATE properties SET pincode = '12345x' WHERE id = $1",
        [ids.property],
      ],
      [
        "properties_unit_check",
        "UPDATE properties SET unit = repeat('x', 121) WHERE id = $1",
        [ids.property],
      ],
      [
        "properties_type_check",
        "UPDATE properties SET property_type = 'INVALID' WHERE id = $1",
        [ids.property],
      ],
      [
        "transactions_participants_distinct_check",
        "UPDATE transactions SET seller_user_id = buyer_user_id WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_broker_confirmation_check",
        "UPDATE transactions SET broker_user_id = NULL, broker_confirmed_at = now() WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_stage_check",
        "UPDATE transactions SET stage = 'INVALID' WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_lender_name_check",
        "UPDATE transactions SET lender_name = '' WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_loan_reference_check",
        "UPDATE transactions SET loan_reference = repeat('x', 201) WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_payment_simulated_check",
        "UPDATE transactions SET payment_is_simulated = false WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_payment_reference_check",
        "UPDATE transactions SET payment_reference = 'LIVE-PAYMENT' WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_registration_reference_check",
        "UPDATE transactions SET registration_reference = '' WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_cancellation_reason_check",
        "UPDATE transactions SET cancellation_reason = 'INVALID' WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_cancellation_note_check",
        "UPDATE transactions SET cancellation_note = repeat('x', 501) WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_cancel_reason_required_check",
        "UPDATE transactions SET stage = 'CANCELLED', cancellation_reason = NULL WHERE id = $1",
        [ids.transaction],
      ],
      [
        "transactions_version_positive_check",
        "UPDATE transactions SET version = 0 WHERE id = $1",
        [ids.transaction],
      ],
      [
        "documents_type_check",
        "UPDATE documents SET type = 'INVALID' WHERE id = $1",
        [ids.document],
      ],
      [
        "documents_verification_status_check",
        "UPDATE documents SET verification_status = 'INVALID' WHERE id = $1",
        [ids.document],
      ],
      [
        "documents_verification_reason_check",
        "UPDATE documents SET verification_reason = repeat('x', 501) WHERE id = $1",
        [ids.document],
      ],
      [
        "documents_rejection_reason_required_check",
        "UPDATE documents SET verification_status = 'REJECTED', verification_reason = NULL WHERE id = $1",
        [ids.document],
      ],
      [
        "documents_filename_check",
        "UPDATE documents SET original_filename = '' WHERE id = $1",
        [ids.document],
      ],
      [
        "documents_media_type_check",
        "UPDATE documents SET media_type = 'text/plain' WHERE id = $1",
        [ids.document],
      ],
      ["documents_size_check", "UPDATE documents SET size_bytes = 0 WHERE id = $1", [ids.document]],
      [
        "documents_checksum_check",
        "UPDATE documents SET sha256_checksum = 'not-a-checksum' WHERE id = $1",
        [ids.document],
      ],
      [
        "events_actor_type_check",
        "INSERT INTO events (id, property_id, transaction_id, actor_user_id, actor_type, type, payload) VALUES ($1, $2, $3, $4, 'INVALID', 'TRANSACTION_CREATED', '{}'::jsonb)",
        [randomUUID(), ids.property, ids.transaction, ids.buyer],
      ],
      [
        "events_actor_consistency_check",
        "INSERT INTO events (id, property_id, transaction_id, actor_user_id, actor_type, type, payload) VALUES ($1, $2, $3, $4, 'SYSTEM', 'TRANSACTION_CREATED', '{}'::jsonb)",
        [randomUUID(), ids.property, ids.transaction, ids.buyer],
      ],
      [
        "events_actor_consistency_check",
        "INSERT INTO events (id, property_id, transaction_id, actor_user_id, actor_type, type, payload) VALUES ($1, $2, $3, NULL, 'USER', 'TRANSACTION_CREATED', '{}'::jsonb)",
        [randomUUID(), ids.property, ids.transaction],
      ],
      [
        "events_type_check",
        "INSERT INTO events (id, property_id, transaction_id, actor_user_id, actor_type, type, payload) VALUES ($1, $2, $3, $4, 'USER', 'INVALID', '{}'::jsonb)",
        [randomUUID(), ids.property, ids.transaction, ids.buyer],
      ],
      [
        "broker_provisions_email_normalized_check",
        "UPDATE broker_provisions SET email = upper(email) WHERE id = $1",
        [ids.provision],
      ],
      [
        "broker_provisions_display_name_check",
        "UPDATE broker_provisions SET display_name = '' WHERE id = $1",
        [ids.provision],
      ],
      [
        "broker_provisions_broker_id_check",
        "UPDATE broker_provisions SET broker_id = 'INVALID' WHERE id = $1",
        [ids.provision],
      ],
      [
        "idempotency_records_key_length_check",
        "UPDATE idempotency_records SET idempotency_key = '' WHERE id = $1",
        [ids.idempotency],
      ],
      [
        "idempotency_records_hash_check",
        "UPDATE idempotency_records SET request_hash = 'bad' WHERE id = $1",
        [ids.idempotency],
      ],
      [
        "idempotency_records_response_status_check",
        "UPDATE idempotency_records SET response_status = 99 WHERE id = $1",
        [ids.idempotency],
      ],
      [
        "idempotency_records_expiry_check",
        "UPDATE idempotency_records SET expires_at = expires_at + interval '1 second' WHERE id = $1",
        [ids.idempotency],
      ],
    ];

    try {
      await client.query("BEGIN");
      for (const [constraint, sql, values] of violations)
        await expectCheckFailure(client, constraint, sql, values);
      const checks = await client.query<{ conname: string }>(
        "SELECT conname FROM pg_constraint WHERE contype = 'c' AND conrelid <> 0 AND connamespace = 'public'::regnamespace ORDER BY conname",
      );
      expect(checks.rows.map((row) => row.conname)).toEqual(expectedChecks);

      const actorChecks = await client.query<{ conname: string; definition: string }>(
        "SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid = 'events'::regclass AND conname IN ('events_actor_type_check', 'events_actor_consistency_check') ORDER BY conname",
      );
      expect(actorChecks.rows.map((row) => row.conname)).toEqual([
        "events_actor_consistency_check",
        "events_actor_type_check",
      ]);
      expect(
        actorChecks.rows.find((row) => row.conname === "events_actor_type_check")!.definition,
      ).toContain("'USER'");
      expect(
        actorChecks.rows.find((row) => row.conname === "events_actor_type_check")!.definition,
      ).toContain("'SYSTEM'");
      const consistency = actorChecks.rows.find(
        (row) => row.conname === "events_actor_consistency_check",
      )!.definition;
      expect(consistency).toContain("actor_user_id IS NULL");
      expect(consistency).toContain("actor_user_id IS NOT NULL");
    } finally {
      try {
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  });

  it("allows ordinary event inserts and rejects UPDATE, DELETE, and TRUNCATE", async () => {
    const event = randomUUID();
    await pool.query(
      "INSERT INTO events (id, property_id, transaction_id, actor_user_id, actor_type, type, payload) VALUES ($1, $2, $3, $4, 'USER', 'TRANSACTION_CREATED', '{}'::jsonb)",
      [event, ids.property, ids.transaction, ids.buyer],
    );
    for (const sql of [
      "UPDATE events SET type = 'PROPERTY_CREATED' WHERE id = $1",
      "DELETE FROM events WHERE id = $1",
    ]) {
      let caught: unknown;
      try {
        await pool.query(sql, sql.includes("$1") ? [event] : []);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeDefined();
      expect((caught as { code?: string }).code).toBe("55000");
      expect((caught as { message?: string }).message).toContain("events are append-only");
    }

    let truncateError: unknown;
    try {
      await pool.query("TRUNCATE TABLE events");
    } catch (error) {
      truncateError = error;
    }
    expect(truncateError).toBeDefined();
    expect((truncateError as { code?: string }).code).toBe("0A000");
    expect((truncateError as { message?: string }).message).toContain(
      "cannot truncate a table referenced in a foreign key constraint",
    );

    let appendOnlyError: unknown;
    try {
      await pool.query("TRUNCATE TABLE notifications, events");
    } catch (error) {
      appendOnlyError = error;
    }
    expect(appendOnlyError).toBeDefined();
    expect((appendOnlyError as { code?: string }).code).toBe("55000");
    expect((appendOnlyError as { message?: string }).message).toContain("events are append-only");
    const eventStillExists = await pool.query("SELECT 1 FROM events WHERE id = $1", [event]);
    expect(eventStillExists.rowCount).toBe(1);
  });

  it("enforces one active transaction per property, while terminal deals release the slot", async () => {
    const propertyId = randomUUID();
    await pool.query(
      "INSERT INTO properties (id, address, pincode, normalized_address_key, property_type, created_by_user_id) VALUES ($1, 'Concurrency Fixture', '100001', $2, 'HOUSE', $3)",
      [propertyId, `concurrency ${fixture}`, ids.buyer],
    );
    const first = randomUUID();
    const second = randomUUID();
    const create = (id: string) =>
      pool.query(
        "INSERT INTO transactions (id, property_id, buyer_user_id, seller_user_id, created_by_user_id) VALUES ($1, $2, $3, $4, $3)",
        [id, propertyId, ids.buyer, ids.seller],
      );
    const outcomes = await Promise.allSettled([create(first), create(second)]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find(
      (outcome) => outcome.status === "rejected",
    ) as PromiseRejectedResult;
    expect((rejected.reason as { code?: string }).code).toBe("23505");
    expect((rejected.reason as { constraint?: string }).constraint).toBe(
      "transactions_one_active_per_property_key",
    );

    const activeId = outcomes[0]!.status === "fulfilled" ? first : second;
    await pool.query("DELETE FROM transactions WHERE id = $1", [activeId]);
    await pool.query(
      "INSERT INTO transactions (id, property_id, buyer_user_id, seller_user_id, created_by_user_id, stage, cancellation_reason) VALUES ($1, $2, $3, $4, $3, 'CANCELLED', 'OTHER')",
      [randomUUID(), propertyId, ids.buyer, ids.seller],
    );
    await pool.query(
      "INSERT INTO transactions (id, property_id, buyer_user_id, seller_user_id, created_by_user_id, stage) VALUES ($1, $2, $3, $4, $3, 'COMPLETED')",
      [randomUUID(), propertyId, ids.buyer, ids.seller],
    );
    await pool.query(
      "INSERT INTO transactions (id, property_id, buyer_user_id, seller_user_id, created_by_user_id) VALUES ($1, $2, $3, $4, $3)",
      [randomUUID(), propertyId, ids.buyer, ids.seller],
    );
    const slots = await pool.query(
      "SELECT count(*)::int AS count FROM transactions WHERE property_id = $1 AND stage NOT IN ('COMPLETED', 'CANCELLED')",
      [propertyId],
    );
    expect(slots.rows[0]!.count).toBe(1);
    await pool.query("DELETE FROM transactions WHERE property_id = $1", [propertyId]);
    await pool.query("DELETE FROM properties WHERE id = $1", [propertyId]);
  });

  it("rejects duplicate active address keys and allows reuse after soft deletion", async () => {
    const second = randomUUID();
    await expect(
      pool.query(
        "INSERT INTO properties (id, address, pincode, normalized_address_key, property_type, created_by_user_id) VALUES ($1, 'Duplicate Fixture', '100001', $2, 'HOUSE', $3)",
        [second, `fixture ${fixture}`, ids.buyer],
      ),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: "properties_normalized_address_key_active_key",
    });
    await pool.query("UPDATE properties SET deleted_at = now() WHERE id = $1", [ids.property]);
    await pool.query(
      "INSERT INTO properties (id, address, pincode, normalized_address_key, property_type, created_by_user_id) VALUES ($1, 'Duplicate Fixture', '100001', $2, 'HOUSE', $3)",
      [second, `fixture ${fixture}`, ids.buyer],
    );
  });

  it("blocks deletion of referenced users, properties, transactions, and documents", async () => {
    for (const [table, id] of [
      ["users", ids.buyer],
      ["properties", ids.property],
      ["transactions", ids.transaction],
    ] as const) {
      await expect(pool.query(`DELETE FROM "${table}" WHERE id = $1`, [id])).rejects.toMatchObject({
        code: "23503",
      });
    }

    const replacement = randomUUID();
    await pool.query(
      `INSERT INTO documents (id, transaction_id, property_id, uploaded_by_user_id, type, supersedes_document_id, storage_key, original_filename, media_type, size_bytes, sha256_checksum)
       VALUES ($1, $2, $3, $4, 'AGREEMENT', $5, $6, 'replacement.pdf', 'application/pdf', 1, repeat('c', 64))`,
      [
        replacement,
        ids.transaction,
        ids.property,
        ids.buyer,
        ids.document,
        `replacement/${fixture}`,
      ],
    );
    await expect(
      pool.query("DELETE FROM documents WHERE id = $1", [ids.document]),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("rejects missing foreign-key targets", async () => {
    await expect(
      pool.query(
        "INSERT INTO notifications (id, recipient_user_id, event_id) VALUES ($1, $2, $3)",
        [randomUUID(), ids.buyer, randomUUID()],
      ),
    ).rejects.toMatchObject({ code: "23503", constraint: "notifications_event_id_fkey" });
  });

  it("refuses seed operations in production and remote environments without the exact override", () => {
    expect(() =>
      assertSeedSafety({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://atlas:atlas@localhost:5432/atlas",
      }),
    ).toThrow(/production/);
    expect(() =>
      assertSeedSafety({
        NODE_ENV: "test",
        DATABASE_URL: "postgresql://atlas:atlas@db.example.com/atlas",
      }),
    ).toThrow(/local database/);
    expect(() =>
      assertSeedSafety({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://atlas:atlas@remote.example/atlas",
        ALLOW_UNSAFE_SEED: "true",
      }),
    ).not.toThrow();
    expect(() =>
      assertSeedSafety({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://atlas:atlas@remote.example/atlas",
        ALLOW_UNSAFE_SEED: "TRUE",
      }),
    ).toThrow();
  });

  it("exits before connecting when the seed CLI is run in production", () => {
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://atlas:atlas@localhost:5432/atlas",
    };
    delete environment.ALLOW_UNSAFE_SEED;
    const child = spawnSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
      cwd: process.cwd(),
      env: environment,
      encoding: "utf8",
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain("Seed/reset refused in production");
    expect(child.stderr).not.toContain("ECONNREFUSED");
  });

  it("seeds eight deterministic stage examples idempotently", async () => {
    const db = getDb();
    await resetDatabaseWithClient(db);

    const countSnapshot = async () => {
      const pairs = await Promise.all(
        Object.keys(SEED_EXPECTED_COUNTS).map(async (table) => {
          const result = await pool.query<{ count: string }>(
            `SELECT count(*)::text AS count FROM "${table}"`,
          );
          return [table, Number(result.rows[0]!.count)] as const;
        }),
      );
      return Object.fromEntries(pairs);
    };
    const expected = { ...SEED_EXPECTED_COUNTS };
    expect(await countSnapshot()).toEqual(expected);
    const firstSnapshot = await Promise.all([
      pool.query("SELECT * FROM users ORDER BY id"),
      pool.query("SELECT * FROM properties ORDER BY id"),
      pool.query("SELECT * FROM transactions ORDER BY id"),
      pool.query("SELECT * FROM documents ORDER BY id"),
      pool.query("SELECT * FROM events ORDER BY id"),
      pool.query("SELECT * FROM notifications ORDER BY id"),
      pool.query("SELECT * FROM broker_provisions ORDER BY id"),
      pool.query("SELECT * FROM idempotency_records ORDER BY id"),
    ]);
    await seedDatabase(db);
    expect(await countSnapshot()).toEqual(expected);
    const secondSnapshot = await Promise.all([
      pool.query("SELECT * FROM users ORDER BY id"),
      pool.query("SELECT * FROM properties ORDER BY id"),
      pool.query("SELECT * FROM transactions ORDER BY id"),
      pool.query("SELECT * FROM documents ORDER BY id"),
      pool.query("SELECT * FROM events ORDER BY id"),
      pool.query("SELECT * FROM notifications ORDER BY id"),
      pool.query("SELECT * FROM broker_provisions ORDER BY id"),
      pool.query("SELECT * FROM idempotency_records ORDER BY id"),
    ]);
    expect(secondSnapshot.map((result) => result.rows)).toEqual(
      firstSnapshot.map((result) => result.rows),
    );
    const seededStages = await pool.query<{ stage: string }>(
      "SELECT stage FROM transactions ORDER BY stage",
    );
    expect(seededStages.rows.map((row) => row.stage).sort()).toEqual(
      [
        "CANCELLED",
        "COMPLETED",
        "DOCUMENTS",
        "INITIATED",
        "KYC",
        "LOAN_REQUESTED",
        "PAYMENT",
        "REGISTRATION",
      ].sort(),
    );
    await closeDb();
  });
});

beforeAll(async () => {
  const foreignKeys = await pool.query<{
    conname: string;
    confdeltype: string;
    confupdtype: string;
  }>("SELECT conname, confdeltype, confupdtype FROM pg_constraint WHERE contype = 'f'");
  expect(foreignKeys.rows.length).toBeGreaterThan(0);
});

afterAll(async () => {
  await pool.end();
  await closeDb();
});
