CREATE TABLE "users" (
  "id" UUID NOT NULL,
  "clerk_user_id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "broker_id" TEXT,
  "consent_version" TEXT NOT NULL,
  "consent_at" TIMESTAMPTZ(6) NOT NULL,
  "deactivated_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "users_role_check" CHECK ("role" IN ('BUYER', 'SELLER', 'BROKER', 'ADMIN')),
  CONSTRAINT "users_display_name_check" CHECK (char_length("display_name") BETWEEN 1 AND 120),
  CONSTRAINT "users_email_normalized_check" CHECK ("email" = lower("email")),
  CONSTRAINT "users_broker_id_format_check" CHECK ("broker_id" IS NULL OR "broker_id" ~ '^BRK-[A-Z0-9]{6}$'),
  CONSTRAINT "users_broker_role_check" CHECK (("role" = 'BROKER') = ("broker_id" IS NOT NULL)),
  CONSTRAINT "users_consent_version_check" CHECK (char_length("consent_version") BETWEEN 1 AND 40)
);

CREATE TABLE "properties" (
  "id" UUID NOT NULL,
  "address" TEXT NOT NULL,
  "pincode" TEXT NOT NULL,
  "unit" TEXT,
  "normalized_address_key" TEXT NOT NULL,
  "property_type" TEXT NOT NULL,
  "current_owner_user_id" UUID,
  "created_by_user_id" UUID NOT NULL,
  "deleted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "properties_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "properties_address_check" CHECK (char_length("address") BETWEEN 1 AND 1000),
  CONSTRAINT "properties_pincode_check" CHECK ("pincode" ~ '^[0-9]{6}$'),
  CONSTRAINT "properties_unit_check" CHECK ("unit" IS NULL OR char_length("unit") <= 120),
  CONSTRAINT "properties_type_check" CHECK ("property_type" IN ('APARTMENT', 'HOUSE', 'PLOT', 'COMMERCIAL', 'OTHER')),
  CONSTRAINT "properties_current_owner_user_id_fkey" FOREIGN KEY ("current_owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "properties_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "transactions" (
  "id" UUID NOT NULL,
  "property_id" UUID NOT NULL,
  "buyer_user_id" UUID NOT NULL,
  "seller_user_id" UUID NOT NULL,
  "broker_user_id" UUID,
  "buyer_confirmed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "seller_confirmed_at" TIMESTAMPTZ(6),
  "broker_confirmed_at" TIMESTAMPTZ(6),
  "loan_requested" BOOLEAN NOT NULL DEFAULT false,
  "stage" TEXT NOT NULL DEFAULT 'INITIATED',
  "lender_name" TEXT,
  "loan_reference" TEXT,
  "payment_is_simulated" BOOLEAN NOT NULL DEFAULT true,
  "payment_reference" TEXT,
  "registration_reference" TEXT,
  "cancellation_reason" TEXT,
  "cancellation_note" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_by_user_id" UUID NOT NULL,
  "deleted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "transactions_participants_distinct_check" CHECK ("buyer_user_id" <> "seller_user_id" AND ("broker_user_id" IS NULL OR ("broker_user_id" <> "buyer_user_id" AND "broker_user_id" <> "seller_user_id"))),
  CONSTRAINT "transactions_broker_confirmation_check" CHECK ("broker_user_id" IS NOT NULL OR "broker_confirmed_at" IS NULL),
  CONSTRAINT "transactions_stage_check" CHECK ("stage" IN ('INITIATED', 'KYC', 'DOCUMENTS', 'LOAN_REQUESTED', 'PAYMENT', 'REGISTRATION', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT "transactions_lender_name_check" CHECK ("lender_name" IS NULL OR char_length("lender_name") BETWEEN 1 AND 200),
  CONSTRAINT "transactions_loan_reference_check" CHECK ("loan_reference" IS NULL OR char_length("loan_reference") BETWEEN 1 AND 200),
  CONSTRAINT "transactions_payment_simulated_check" CHECK ("payment_is_simulated" = true),
  CONSTRAINT "transactions_payment_reference_check" CHECK ("payment_reference" IS NULL OR "payment_reference" ~ '^SIM-[A-Z0-9]{8}$'),
  CONSTRAINT "transactions_registration_reference_check" CHECK ("registration_reference" IS NULL OR char_length("registration_reference") BETWEEN 1 AND 200),
  CONSTRAINT "transactions_cancellation_reason_check" CHECK ("cancellation_reason" IS NULL OR "cancellation_reason" IN ('BUYER_WITHDREW', 'SELLER_WITHDREW', 'DOCUMENT_ISSUE', 'FINANCING_UNAVAILABLE', 'REGISTRATION_ISSUE', 'DUPLICATE_DEAL', 'OTHER')),
  CONSTRAINT "transactions_cancellation_note_check" CHECK ("cancellation_note" IS NULL OR char_length("cancellation_note") <= 500),
  CONSTRAINT "transactions_cancel_reason_required_check" CHECK ("stage" <> 'CANCELLED' OR "cancellation_reason" IS NOT NULL),
  CONSTRAINT "transactions_version_positive_check" CHECK ("version" > 0),
  CONSTRAINT "transactions_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "transactions_buyer_user_id_fkey" FOREIGN KEY ("buyer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "transactions_seller_user_id_fkey" FOREIGN KEY ("seller_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "transactions_broker_user_id_fkey" FOREIGN KEY ("broker_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "transactions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "documents" (
  "id" UUID NOT NULL,
  "transaction_id" UUID NOT NULL,
  "property_id" UUID NOT NULL,
  "uploaded_by_user_id" UUID NOT NULL,
  "type" TEXT NOT NULL,
  "verification_status" TEXT NOT NULL DEFAULT 'PENDING',
  "verification_reason" TEXT,
  "verified_by_user_id" UUID,
  "verified_at" TIMESTAMPTZ(6),
  "supersedes_document_id" UUID,
  "storage_key" TEXT NOT NULL,
  "original_filename" TEXT NOT NULL,
  "media_type" TEXT NOT NULL,
  "size_bytes" BIGINT NOT NULL,
  "sha256_checksum" TEXT NOT NULL,
  "deleted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "documents_type_check" CHECK ("type" IN ('PAN', 'AADHAAR', 'PROPERTY_TAX_RECEIPT', 'AGREEMENT', 'REGISTERED_SALE_DEED')),
  CONSTRAINT "documents_verification_status_check" CHECK ("verification_status" IN ('PENDING', 'VERIFIED', 'REJECTED')),
  CONSTRAINT "documents_verification_reason_check" CHECK ("verification_reason" IS NULL OR char_length("verification_reason") <= 500),
  CONSTRAINT "documents_rejection_reason_required_check" CHECK ("verification_status" <> 'REJECTED' OR ("verification_reason" IS NOT NULL AND char_length(trim("verification_reason")) > 0)),
  CONSTRAINT "documents_filename_check" CHECK (char_length("original_filename") BETWEEN 1 AND 255),
  CONSTRAINT "documents_media_type_check" CHECK ("media_type" IN ('application/pdf', 'image/jpeg', 'image/png')),
  CONSTRAINT "documents_size_check" CHECK ("size_bytes" BETWEEN 1 AND 10485760),
  CONSTRAINT "documents_checksum_check" CHECK ("sha256_checksum" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "documents_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "documents_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "documents_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "documents_verified_by_user_id_fkey" FOREIGN KEY ("verified_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "documents_supersedes_document_id_fkey" FOREIGN KEY ("supersedes_document_id") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "events" (
  "id" UUID NOT NULL,
  "property_id" UUID NOT NULL,
  "transaction_id" UUID,
  "actor_user_id" UUID,
  "actor_type" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "events_actor_type_check" CHECK ("actor_type" IN ('USER', 'SYSTEM')),
  CONSTRAINT "events_actor_consistency_check" CHECK (("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL) OR ("actor_type" = 'USER' AND "actor_user_id" IS NOT NULL)),
  CONSTRAINT "events_type_check" CHECK ("type" IN ('PROPERTY_CREATED', 'TRANSACTION_CREATED', 'PARTICIPANT_CONFIRMED', 'STAGE_CHANGED', 'TRANSACTION_CANCELLED', 'DOCUMENT_UPLOADED', 'DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED', 'DOCUMENT_ACCESSED', 'ASSIGNMENT_CORRECTED', 'OWNERSHIP_UPDATED', 'BROKER_PROVISIONED', 'PROPERTY_UPDATED', 'DOCUMENT_DELETED', 'NOTIFICATION_READ')),
  CONSTRAINT "events_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "events_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "notifications" (
  "id" UUID NOT NULL,
  "recipient_user_id" UUID NOT NULL,
  "event_id" UUID NOT NULL,
  "read_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notifications_event_id_recipient_user_id_key" UNIQUE ("event_id", "recipient_user_id"),
  CONSTRAINT "notifications_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "broker_provisions" (
  "id" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "display_name" TEXT NOT NULL,
  "broker_id" TEXT NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "claimed_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "broker_provisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "broker_provisions_email_normalized_check" CHECK ("email" = lower("email")),
  CONSTRAINT "broker_provisions_display_name_check" CHECK (char_length("display_name") BETWEEN 1 AND 120),
  CONSTRAINT "broker_provisions_broker_id_check" CHECK ("broker_id" ~ '^BRK-[A-Z0-9]{6}$'),
  CONSTRAINT "broker_provisions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "broker_provisions_claimed_by_user_id_fkey" FOREIGN KEY ("claimed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "idempotency_records" (
  "id" UUID NOT NULL,
  "actor_user_id" UUID NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "route_key" TEXT NOT NULL,
  "request_hash" TEXT NOT NULL,
  "response_status" INTEGER NOT NULL,
  "response_body" JSONB NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "idempotency_records_actor_route_key_key" UNIQUE ("actor_user_id", "route_key", "idempotency_key"),
  CONSTRAINT "idempotency_records_key_length_check" CHECK (char_length("idempotency_key") BETWEEN 1 AND 128),
  CONSTRAINT "idempotency_records_hash_check" CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "idempotency_records_response_status_check" CHECK ("response_status" BETWEEN 100 AND 599),
  CONSTRAINT "idempotency_records_expiry_check" CHECK ("expires_at" = "created_at" + INTERVAL '24 hours'),
  CONSTRAINT "idempotency_records_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "users_broker_id_key" ON "users"("broker_id");
CREATE UNIQUE INDEX "users_clerk_user_id_key" ON "users"("clerk_user_id");
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_deactivated_at_idx" ON "users"("deactivated_at");
CREATE UNIQUE INDEX "broker_provisions_email_key" ON "broker_provisions"("email");
CREATE UNIQUE INDEX "broker_provisions_broker_id_key" ON "broker_provisions"("broker_id");
CREATE UNIQUE INDEX "broker_provisions_claimed_by_user_id_key" ON "broker_provisions"("claimed_by_user_id");
CREATE INDEX "broker_provisions_created_by_user_id_idx" ON "broker_provisions"("created_by_user_id");
CREATE INDEX "idempotency_records_actor_user_id_idx" ON "idempotency_records"("actor_user_id");
CREATE INDEX "idempotency_records_expires_at_idx" ON "idempotency_records"("expires_at");
