-- Run as the database/table owner after creating the least-privilege atlas_app role.
-- Keep migration ownership separate from the DATABASE_URL runtime role when supported.
REVOKE ALL PRIVILEGES ON TABLE "events" FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE "events" FROM atlas_app;
GRANT SELECT, INSERT ON TABLE "events" TO atlas_app;
