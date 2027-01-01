-- RLS does not constrain TRUNCATE. Remove it from every current public table.
-- Current application tables are owned by postgres; also fix postgres-owned
-- future table defaults so API roles do not regain this privilege.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE ON TABLES FROM PUBLIC, anon, authenticated;
