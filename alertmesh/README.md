# AlertMesh

API monitoring and incident management. AlertMesh checks HTTP endpoints on a
schedule, opens an incident when one keeps failing, notifies the project's
members by email and in the app, and resolves the incident on recovery.

| Part | Technology |
|---|---|
| Frontend | React 19, Vite, React Router, Axios, Recharts |
| API | Node.js, Express 5, `pg` with plain SQL, Zod |
| Worker | Separate Node.js process that runs the health checks |
| Database | PostgreSQL 18 |

More detail: [architecture](docs/architecture.md) · [API](docs/api.md) ·
[permissions](docs/permissions.md) ·
[database schema](docs/database-schema.md) · [migrations](docs/migrations.md) ·
[technical debt](docs/technical-debt.md)

## Requirements

- Node.js 24 (22.19 or later also satisfies every dependency)
- Docker Desktop, or your own PostgreSQL 18

## First-time setup

> **Already have an AlertMesh database?** Do not run `npm run migrate` on it
> yet. Follow [Existing databases](docs/migrations.md#existing-databases).

Run from the `alertmesh` folder:

```bash
docker compose up -d --wait postgres

cd backend
npm ci
cp .env.example .env      # then set JWT_SECRET
npm run migrate:status    # shows which database will be used
npm run migrate

cd ../frontend
npm ci
```

## Running

Use three terminals:

| Process | Folder | Command | Address |
|---|---|---|---|
| API | `backend` | `npm run dev` | http://localhost:5000 |
| Worker | `backend` | `npm run worker` | none |
| Frontend | `frontend` | `npm run dev` | http://localhost:5173 |

Without the worker the application works, but nothing is monitored. The API only
accepts browser requests from `CORS_ORIGIN`, by default `http://localhost:5173`.
If a setting is missing or wrong, the API and the worker list the problems and
do not start.

When you deploy, set `NODE_ENV=production`. Only then is the refresh cookie marked
`Secure`. The API warns at startup if `NODE_ENV` is not set, or if it is not
`production` although `CORS_ORIGIN` uses https.

`docker compose stop` stops the database and keeps its data.
**`docker compose down -v` deletes the data.**

## Tests

```bash
# from alertmesh: throwaway PostgreSQL, in memory, port 5434
docker compose up -d --wait postgres-test

cd backend  && npm test
cd frontend && npm run lint && npm test && npm run build

# from alertmesh, when finished
docker compose rm -sf postgres-test
```

Backend tests never read `backend/.env`. They create a temporary database per
test file and refuse to start unless the configured database is local and its
name ends in `_test`. To use another server, set `TEST_DATABASE_URL`.

All tests must pass. None is skipped or marked `todo`. Known limitations are
described in [architecture](docs/architecture.md) and
[technical debt](docs/technical-debt.md).

## Secrets

Real values belong only in `.env` files, which Git ignores. Commit changes to
`.env.example` with placeholders only.
