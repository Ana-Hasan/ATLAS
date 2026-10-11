CREATE UNIQUE INDEX "properties_normalized_address_key_active_key"
  ON "properties"("normalized_address_key") WHERE "deleted_at" IS NULL;
CREATE INDEX "properties_current_owner_user_id_idx" ON "properties"("current_owner_user_id");
CREATE INDEX "properties_created_by_user_id_idx" ON "properties"("created_by_user_id");
CREATE INDEX "properties_created_at_id_idx" ON "properties"("created_at" DESC, "id" DESC);
CREATE INDEX "properties_deleted_at_created_at_id_idx" ON "properties"("deleted_at", "created_at" DESC, "id" DESC);
CREATE INDEX "properties_address_idx" ON "properties"("address");
CREATE INDEX "properties_property_type_created_at_id_idx" ON "properties"("property_type", "created_at" DESC, "id" DESC);

CREATE UNIQUE INDEX "documents_storage_key_key" ON "documents"("storage_key");
CREATE INDEX "documents_transaction_id_idx" ON "documents"("transaction_id");
CREATE INDEX "documents_property_id_created_at_id_idx" ON "documents"("property_id", "created_at" DESC, "id" DESC);
CREATE INDEX "documents_uploaded_by_user_id_idx" ON "documents"("uploaded_by_user_id");
CREATE INDEX "documents_verified_by_user_id_idx" ON "documents"("verified_by_user_id");
CREATE INDEX "documents_supersedes_document_id_idx" ON "documents"("supersedes_document_id");
CREATE INDEX "documents_transaction_type_status_created_idx" ON "documents"("transaction_id", "type", "verification_status", "created_at" DESC);
CREATE INDEX "documents_deleted_at_idx" ON "documents"("deleted_at");

CREATE INDEX "transactions_property_id_idx" ON "transactions"("property_id");
CREATE INDEX "transactions_buyer_user_id_created_at_id_idx" ON "transactions"("buyer_user_id", "created_at" DESC, "id" DESC);
CREATE INDEX "transactions_seller_user_id_created_at_id_idx" ON "transactions"("seller_user_id", "created_at" DESC, "id" DESC);
CREATE INDEX "transactions_broker_user_id_created_at_id_idx" ON "transactions"("broker_user_id", "created_at" DESC, "id" DESC);
CREATE INDEX "transactions_created_by_user_id_idx" ON "transactions"("created_by_user_id");
CREATE INDEX "transactions_stage_created_at_id_idx" ON "transactions"("stage", "created_at" DESC, "id" DESC);
CREATE INDEX "transactions_stage_updated_at_id_idx" ON "transactions"("stage", "updated_at" DESC, "id" DESC);
CREATE INDEX "transactions_updated_at_idx" ON "transactions"("updated_at");
CREATE INDEX "transactions_created_at_id_idx" ON "transactions"("created_at" DESC, "id" DESC);
CREATE INDEX "transactions_deleted_at_created_at_id_idx" ON "transactions"("deleted_at", "created_at" DESC, "id" DESC);
CREATE UNIQUE INDEX "transactions_one_active_per_property_key"
  ON "transactions"("property_id") WHERE "stage" NOT IN ('COMPLETED', 'CANCELLED');

CREATE INDEX "events_property_id_created_at_id_idx" ON "events"("property_id", "created_at" DESC, "id" DESC);
CREATE INDEX "events_transaction_id_created_at_id_idx" ON "events"("transaction_id", "created_at" DESC, "id" DESC);
CREATE INDEX "events_actor_user_id_idx" ON "events"("actor_user_id");
CREATE INDEX "notifications_recipient_user_id_created_at_id_idx" ON "notifications"("recipient_user_id", "created_at" DESC, "id" DESC);
CREATE INDEX "notifications_recipient_read_created_idx" ON "notifications"("recipient_user_id", "read_at", "created_at" DESC, "id" DESC);

CREATE OR REPLACE FUNCTION "reject_event_mutation"() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'events are append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "events_append_only_rows"
  BEFORE UPDATE OR DELETE ON "events"
  FOR EACH ROW EXECUTE FUNCTION "reject_event_mutation"();

CREATE TRIGGER "events_append_only_truncate"
  BEFORE TRUNCATE ON "events"
  FOR EACH STATEMENT EXECUTE FUNCTION "reject_event_mutation"();

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "events" FROM PUBLIC;
