import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { closeDb, getDb } from "../src/lib/db/index.js";
import { assertSeedSafety } from "../src/lib/db/seed-safety.js";

const uid = (group: number, number: number) =>
  `${group.toString().padStart(8, "0")}-0000-4000-8000-${number.toString().padStart(12, "0")}`;
const baseTime = Date.parse("2026-10-08T00:00:00.000Z");
const at = (minutes: number) => new Date(baseTime + minutes * 60_000);

const ids = {
  users: { admin: uid(1, 1), buyer: uid(1, 2), seller: uid(1, 3), broker: uid(1, 4) },
  properties: Array.from({ length: 7 }, (_, index) => uid(2, index + 1)),
  transactions: Array.from({ length: 8 }, (_, index) => uid(3, index + 1)),
  provisions: uid(4, 1),
};

const users = [
  {
    id: ids.users.admin,
    clerkUserId: "seed_clerk_admin",
    email: "admin@atlas-seed.example.invalid",
    displayName: "Atlas Seed Admin",
    role: "ADMIN",
    brokerId: null,
    consentVersion: "seed-v1",
    consentAt: at(0),
    createdAt: at(0),
    updatedAt: at(0),
  },
  {
    id: ids.users.buyer,
    clerkUserId: "seed_clerk_buyer",
    email: "buyer@atlas-seed.example.invalid",
    displayName: "Atlas Seed Buyer",
    role: "BUYER",
    brokerId: null,
    consentVersion: "seed-v1",
    consentAt: at(0),
    createdAt: at(0),
    updatedAt: at(0),
  },
  {
    id: ids.users.seller,
    clerkUserId: "seed_clerk_seller",
    email: "seller@atlas-seed.example.invalid",
    displayName: "Atlas Seed Seller",
    role: "SELLER",
    brokerId: null,
    consentVersion: "seed-v1",
    consentAt: at(0),
    createdAt: at(0),
    updatedAt: at(0),
  },
  {
    id: ids.users.broker,
    clerkUserId: "seed_clerk_broker",
    email: "broker@atlas-seed.example.invalid",
    displayName: "Atlas Seed Broker",
    role: "BROKER",
    brokerId: "BRK-SEED01",
    consentVersion: "seed-v1",
    consentAt: at(0),
    createdAt: at(0),
    updatedAt: at(0),
  },
];

const properties = ids.properties.map((id, index) => ({
  id,
  address: `Atlas Seed Property ${index + 1}, Fictional District`,
  pincode: `10000${index + 1}`,
  unit: `Seed Unit ${index + 1}`,
  normalizedAddressKey: `atlas seed property ${index + 1} fictional district 10000${index + 1} seed unit ${index + 1}`,
  propertyType: index % 2 === 0 ? "APARTMENT" : "HOUSE",
  currentOwnerUserId: index === 6 ? ids.users.buyer : null,
  createdByUserId: ids.users.buyer,
  createdAt: at(index),
  updatedAt: at(index),
}));

const stages = [
  "INITIATED",
  "KYC",
  "DOCUMENTS",
  "LOAN_REQUESTED",
  "PAYMENT",
  "REGISTRATION",
  "COMPLETED",
  "CANCELLED",
] as const;
const transitionCounts = [0, 1, 2, 3, 3, 4, 5, 1] as const;
const transactions = stages.map((stage, index) => {
  const hasBroker = index === 0;
  const transactionId = ids.transactions[index]!;
  const propertyId = index === 7 ? ids.properties[6]! : ids.properties[index]!;
  const isCancelled = stage === "CANCELLED";
  const hasPayment = stage === "REGISTRATION" || stage === "COMPLETED";
  const hasLoan = stage === "LOAN_REQUESTED";
  const transitionCount = transitionCounts[index]!;
  const latest = transitionCount ? at(62 + index * 10 + transitionCount - 1) : at(60 + index * 10);
  return {
    id: transactionId,
    propertyId,
    buyerUserId: ids.users.buyer,
    sellerUserId: ids.users.seller,
    brokerUserId: hasBroker ? ids.users.broker : null,
    buyerConfirmedAt: at(60 + index * 10),
    sellerConfirmedAt: index === 0 || isCancelled ? null : at(61 + index * 10),
    brokerConfirmedAt: null,
    loanRequested: hasLoan,
    stage,
    lenderName: null,
    loanReference: null,
    paymentIsSimulated: true,
    paymentReference: hasPayment ? `SIM-SEED${index.toString().padStart(4, "0")}` : null,
    registrationReference: stage === "COMPLETED" ? "SEED-REG-0007" : null,
    cancellationReason: isCancelled ? "DUPLICATE_DEAL" : null,
    cancellationNote: null,
    version:
      index === 0
        ? 1
        : index === 1
          ? 2
          : index === 2
            ? 3
            : index === 3 || index === 4
              ? 4
              : index === 5
                ? 5
                : index === 6
                  ? 6
                  : 2,
    createdByUserId: ids.users.buyer,
    createdAt: at(60 + index * 10),
    updatedAt: latest,
  };
});

type SeedDocument = {
  id: string;
  transactionId: string;
  propertyId: string;
  uploadedByUserId: string;
  type: string;
  verificationStatus: string;
  verificationReason: string | null;
  verifiedByUserId: string | null;
  verifiedAt: Date | null;
  supersedesDocumentId: string | null;
  storageKey: string;
  originalFilename: string;
  mediaType: string;
  sizeBytes: bigint;
  sha256Checksum: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const documentRows: SeedDocument[] = [];
let documentNumber = 1;
for (const [transactionIndex, transaction] of transactions.entries()) {
  const types: string[] = [];
  if (transactionIndex >= 2 && transactionIndex <= 6) types.push("PAN");
  if (transactionIndex >= 3 && transactionIndex <= 6)
    types.push("PROPERTY_TAX_RECEIPT", "AGREEMENT");
  if (transactionIndex === 5) types.push("REGISTERED_SALE_DEED");
  if (transactionIndex === 6) types.push("REGISTERED_SALE_DEED");

  for (const type of types) {
    const id = uid(5, documentNumber++);
    const verified = !(transactionIndex === 5 && type === "REGISTERED_SALE_DEED");
    const checksum = createHash("sha256").update(`atlas-synthetic-seed:${id}`).digest("hex");
    documentRows.push({
      id,
      transactionId: transaction.id,
      propertyId: transaction.propertyId,
      uploadedByUserId: type === "PROPERTY_TAX_RECEIPT" ? ids.users.seller : ids.users.buyer,
      type,
      verificationStatus: verified ? "VERIFIED" : "PENDING",
      verificationReason: null,
      verifiedByUserId: verified ? ids.users.admin : null,
      verifiedAt: verified ? at(65 + transactionIndex * 10) : null,
      supersedesDocumentId: null,
      storageKey: `seed/placeholder/${id}`,
      originalFilename: `synthetic-${type.toLowerCase()}.pdf`,
      mediaType: "application/pdf",
      sizeBytes: 128n,
      sha256Checksum: checksum,
      deletedAt: null,
      createdAt: at(63 + transactionIndex * 10),
      updatedAt: at(65 + transactionIndex * 10),
    });
  }
}

type SeedEvent = {
  id: string;
  propertyId: string;
  transactionId: string | null;
  actorUserId: string | null;
  actorType: "USER" | "SYSTEM";
  type: string;
  payload: object;
  createdAt: Date;
};
const events: SeedEvent[] = [];
let eventNumber = 1;
const eventId = () => uid(6, eventNumber++);
const notifiable: Array<{ eventId: string; recipients: string[]; createdAt: Date }> = [];
const addEvent = (event: Omit<SeedEvent, "id">, recipients: string[] = []) => {
  const id = eventId();
  events.push({ id, ...event });
  if (recipients.length) notifiable.push({ eventId: id, recipients, createdAt: event.createdAt });
};

for (const property of properties) {
  addEvent({
    propertyId: property.id,
    transactionId: null,
    actorUserId: ids.users.buyer,
    actorType: "USER",
    type: "PROPERTY_CREATED",
    payload: { property_id: property.id },
    createdAt: property.createdAt,
  });
}

for (const [index, transaction] of transactions.entries()) {
  addEvent({
    propertyId: transaction.propertyId,
    transactionId: transaction.id,
    actorUserId: ids.users.buyer,
    actorType: "USER",
    type: "TRANSACTION_CREATED",
    payload: { property_id: transaction.propertyId, transaction_id: transaction.id },
    createdAt: transaction.createdAt,
  });

  const history: Array<{ from: string; to: string; recipients: string[] }> = [];
  if (index >= 1 && index <= 6)
    history.push({ from: "INITIATED", to: "KYC", recipients: [ids.users.buyer, ids.users.admin] });
  if (index >= 2 && index <= 6)
    history.push({ from: "KYC", to: "DOCUMENTS", recipients: [ids.users.buyer, ids.users.seller] });
  if (index === 3)
    history.push({ from: "DOCUMENTS", to: "LOAN_REQUESTED", recipients: [ids.users.buyer] });
  if (index >= 4 && index <= 6)
    history.push({ from: "DOCUMENTS", to: "PAYMENT", recipients: [ids.users.buyer] });
  if (index >= 5 && index <= 6)
    history.push({
      from: "PAYMENT",
      to: "REGISTRATION",
      recipients: [ids.users.seller, ids.users.admin],
    });
  if (index === 6)
    history.push({
      from: "REGISTRATION",
      to: "COMPLETED",
      recipients: [ids.users.buyer, ids.users.seller],
    });

  for (const [historyIndex, transition] of history.entries()) {
    const timestamp = at(62 + index * 10 + historyIndex);
    addEvent(
      {
        propertyId: transaction.propertyId,
        transactionId: transaction.id,
        actorUserId: null,
        actorType: "SYSTEM",
        type: "STAGE_CHANGED",
        payload: {
          transaction_id: transaction.id,
          from_stage: transition.from,
          to_stage: transition.to,
        },
        createdAt: timestamp,
      },
      transition.recipients,
    );
  }

  if (index === 6) {
    addEvent({
      propertyId: transaction.propertyId,
      transactionId: transaction.id,
      actorUserId: ids.users.admin,
      actorType: "USER",
      type: "OWNERSHIP_UPDATED",
      payload: {
        property_id: transaction.propertyId,
        transaction_id: transaction.id,
        buyer_user_id: ids.users.buyer,
      },
      createdAt: at(70 + index * 10),
    });
  }

  if (index === 7) {
    addEvent(
      {
        propertyId: transaction.propertyId,
        transactionId: transaction.id,
        actorUserId: ids.users.buyer,
        actorType: "USER",
        type: "TRANSACTION_CANCELLED",
        payload: { transaction_id: transaction.id, reason: "DUPLICATE_DEAL" },
        createdAt: at(62 + index * 10),
      },
      [ids.users.seller, ids.users.admin],
    );
  }
}

for (const transaction of transactions) {
  if (transaction.sellerConfirmedAt) {
    addEvent({
      propertyId: transaction.propertyId,
      transactionId: transaction.id,
      actorUserId: ids.users.seller,
      actorType: "USER",
      type: "PARTICIPANT_CONFIRMED",
      payload: { transaction_id: transaction.id, role: "SELLER" },
      createdAt: transaction.sellerConfirmedAt,
    });
  }
}

for (const document of documentRows) {
  addEvent({
    propertyId: document.propertyId,
    transactionId: document.transactionId,
    actorUserId: document.uploadedByUserId,
    actorType: "USER",
    type: "DOCUMENT_UPLOADED",
    payload: { document_id: document.id, transaction_id: document.transactionId },
    createdAt: document.createdAt,
  });
  if (document.verificationStatus === "VERIFIED") {
    addEvent({
      propertyId: document.propertyId,
      transactionId: document.transactionId,
      actorUserId: ids.users.admin,
      actorType: "USER",
      type: "DOCUMENT_VERIFIED",
      payload: { document_id: document.id, transaction_id: document.transactionId },
      createdAt: document.verifiedAt ?? document.updatedAt,
    });
  }
}

const notifications = notifiable.flatMap((item, index) =>
  item.recipients.map((recipientUserId, recipientIndex) => ({
    id: uid(7, index * 10 + recipientIndex + 1),
    recipientUserId,
    eventId: item.eventId,
    readAt: null,
    createdAt: item.createdAt,
  })),
);

export const SEED_EXPECTED_COUNTS = {
  users: 4,
  properties: 7,
  transactions: 8,
  documents: 15,
  events: 70,
  notifications: 34,
  broker_provisions: 1,
  idempotency_records: 0,
} as const;

export async function seedDatabase(db: PrismaClient): Promise<void> {
  await db.user.createMany({ data: users, skipDuplicates: true });
  await db.property.createMany({ data: properties, skipDuplicates: true });
  await db.brokerProvision.createMany({
    data: [
      {
        id: ids.provisions,
        email: "broker@atlas-seed.example.invalid",
        displayName: "Atlas Seed Broker",
        brokerId: "BRK-SEED01",
        createdByUserId: ids.users.admin,
        claimedByUserId: ids.users.broker,
        createdAt: at(0),
      },
    ],
    skipDuplicates: true,
  });
  await db.transaction.createMany({ data: transactions, skipDuplicates: true });
  await db.document.createMany({ data: documentRows, skipDuplicates: true });
  // Events are ordinary INSERTs protected by the append-only database trigger.
  await db.event.createMany({ data: events, skipDuplicates: true });
  await db.notification.createMany({ data: notifications, skipDuplicates: true });
}

async function main(): Promise<void> {
  assertSeedSafety();
  const db = getDb();
  try {
    await seedDatabase(db);
    console.info("Atlas synthetic seed applied.");
  } finally {
    await closeDb();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Seed failed");
    process.exitCode = 1;
  });
}
