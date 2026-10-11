-- Keep the actor type and actor consistency checks independent so invalid
-- actor types report events_actor_type_check deterministically.
ALTER TABLE "events"
  DROP CONSTRAINT "events_actor_consistency_check";

ALTER TABLE "events"
  ADD CONSTRAINT "events_actor_consistency_check"
  CHECK (
    "actor_type" NOT IN ('USER', 'SYSTEM')
    OR ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL)
    OR ("actor_type" = 'USER' AND "actor_user_id" IS NOT NULL)
  );
