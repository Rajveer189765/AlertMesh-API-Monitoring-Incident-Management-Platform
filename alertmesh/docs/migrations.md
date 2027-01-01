# Database migrations

Migrations are plain SQL files in `database/migrations`, applied in numeric
order by a small runner: `backend/scripts/migrate.js` (command line) and
`backend/src/db/migrator.js` (logic).

Run these from `backend`. They use the `DB_*` values from `backend/.env`, and
always print the target database first.

| Command | Changes the database? |
|---|---|
| `npm run migrate:status` | No. Runs in a read-only transaction. |
| `npm run migrate:baseline` | No. Dry run that verifies the structure. |
| `npm run migrate:baseline -- --confirm <database>` | Adds `schema_migrations` and one row for each of 001-005 |
| `npm run migrate` | Applies pending migrations |

## How it stays safe

- **History:** `schema_migrations` stores each applied version and its checksum.
- **Transactions:** a migration and its history row are committed together. If
  the SQL fails, neither is kept.
- **Advisory lock:** a second runner waits up to 30 seconds, then finds nothing
  left to do. PostgreSQL releases the lock if the process dies.
- **Checksums:** editing an applied file stops the runner. Line endings are
  normalized first, because Git may use CRLF on Windows and LF on Linux.
- **Existing tables:** without history, the runner refuses to touch a database
  that already has tables.
- **Lock timeout:** a migration that cannot lock a table within 10 seconds fails
  and rolls back, instead of blocking the running application.

## Existing databases

Databases created before the runner have the tables but no history. A baseline
records 001-005 as already applied, **without running them**.

1. Back up, outside the repository (the file contains user data):
   `pg_dump -Fc -h <host> -p <port> -U <user> -d <database> -f <path>/alertmesh.dump`
2. `npm run migrate:status` and check that the printed target is correct.
3. `npm run migrate:baseline` compares tables, columns, types, defaults,
   constraints and indexes with `backend/src/db/baseline-001-005.json`. It reads
   the structure, never your rows.
4. If it reports a mismatch, stop and investigate. Do not edit the snapshot to
   make it pass: a mismatch usually means a migration was never applied.
5. `npm run migrate:baseline -- --confirm <database>`

Extra tables or columns are listed for review but do not block the baseline.

To undo a baseline, drop `schema_migrations`. No application table is involved.
Do this only if no later migration has been applied.

## Migration 006 and duplicate incidents

006 allows only one active incident per monitor. If a monitor already has
several, it stops, lists the monitor and incident IDs, and changes nothing.

Decide which incident to keep, resolve the others in the application, and run
`npm run migrate` again. It never resolves or deletes incidents itself.

## Migrations 007 and 008 and the order of an upgrade

Both only add a column, which the new API needs for signing in and refreshing.

1. Stop every old API and worker that uses the database.
2. Run `npm run migrate`.
3. Start only the new version.

The old API must not run after 007: it accepts new passwords of more than 72
bytes, and the new version then refuses to sign those accounts in.

## Adding a migration

1. Create the next number, currently `009_short_description.sql`.
2. Do not write `BEGIN` or `COMMIT`; the runner adds the transaction. Statements
   that cannot run in a transaction, such as `CREATE INDEX CONCURRENTLY`, are
   not supported.
3. Check existing data before adding constraints.
4. Run the backend tests, which build a database from all files.

Never edit or renumber an applied migration. There are no automatic "down"
migrations: fix mistakes with a new one, and describe any rollback steps in a
comment at the top of the file.
