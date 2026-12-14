-- Create the app database, its pre-made restore-test database and their owner role (IMPLEMENTATION_PLAN Phase 12).
-- Run as the PostgreSQL superuser, with the database name as a parameter (it is also the name in DATABASE_URL):
--
--   production:   psql -U postgres -h localhost -v db=<name> -f scripts/db/create-db.sql
--   development:  psql -U postgres -h localhost -v db=members_db -v dev=1 -f scripts/db/create-db.sql
--
-- It creates <name> and <name>_restore_test, both owned by members_app. restore.ps1 never creates or drops a database: it
-- empties <name>_restore_test, restores a backup into it and empties it again.
-- members_app gets NO CREATEDB, unless -v dev=1 (development only: `prisma migrate dev` and the integration tests make
-- databases). Running it without dev=1 on a development PC takes CREATEDB away again.
-- No password is stored in this file. Set it interactively afterwards with:  \password members_app
-- Safe to re-run: existing objects are left as they are.

\set ON_ERROR_STOP on

\if :{?db}
\else
  \echo 'Give the database name:  -v db=<name>   (lower-case letters, digits and _)'
  \quit
\endif

-- A plain name only, and never a test database's name.
SELECT (:'db' ~ '^[a-z][a-z0-9_]{0,39}$' AND :'db' !~ '_test$') AS db_name_ok \gset
\if :db_name_ok
\else
  \echo 'The database name must be 1-40 lower-case letters, digits or _, start with a letter and not end with _test.'
  \quit
\endif
\set restore_db :db '_restore_test'

SELECT 'CREATE ROLE members_app LOGIN NOSUPERUSER NOCREATEROLE NOINHERIT'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'members_app')
\gexec

\if :{?dev}
  ALTER ROLE members_app CREATEDB;
  \echo 'members_app may create databases (development).'
\else
  ALTER ROLE members_app NOCREATEDB;
  \echo 'members_app may NOT create databases (production).'
\endif

SELECT format('CREATE DATABASE %I OWNER members_app ENCODING ''UTF8'' TEMPLATE template0', d)
FROM unnest(ARRAY[:'db', :'restore_db']) AS d
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = d)
\gexec

-- Nobody but the owner connects to these databases.
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', d) FROM unnest(ARRAY[:'db', :'restore_db']) AS d \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO members_app', d) FROM unnest(ARRAY[:'db', :'restore_db']) AS d \gexec

-- pg_trgm is a trusted extension (PostgreSQL 13+), so the owner could create it, but create it here so the first
-- migration never depends on that. The restore-test database gets the same (restore.ps1 recreates its schema).
\connect :db
CREATE EXTENSION IF NOT EXISTS pg_trgm;
ALTER SCHEMA public OWNER TO members_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

\connect :restore_db
CREATE EXTENSION IF NOT EXISTS pg_trgm;
ALTER SCHEMA public OWNER TO members_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

\echo 'Done. If members_app is new, now run:  \password members_app'
