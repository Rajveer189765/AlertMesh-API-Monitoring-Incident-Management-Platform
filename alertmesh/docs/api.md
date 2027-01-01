# API

Base path: `/api`. Request and response bodies are JSON.

Success: `{ "success": true, ... }`. Failure:
`{ "success": false, "message": "..." }`, and most validation failures add
`errors: [{ field, message }]`.

All routes except health, register, login, refresh and logout need
`Authorization: Bearer <access token>`. Resources that the user cannot access
return 404, so their existence is not revealed. Members without the
necessary role get a 403; see [permissions](permissions.md).

An invalid ID, query or body returns 400, a body over 100 kB returns 413, and an
unknown route returns 404. All of them use the failure format above.

| Method and path | Purpose |
|---|---|
| `GET /health`, `GET /health/db` | API and database status |
| `POST /auth/register` | Create an account; password of 8 characters to 72 bytes (5 per hour per IP) |
| `POST /auth/login` | Sign in (5 per minute per IP, 10 per minute per account) |
| `POST /auth/refresh` | New access token from the cookie (10 per minute per IP) |
| `POST /auth/logout` | Revoke the session (10 per minute per IP) |
| `GET /auth/me` | Current user |
| `GET`, `POST /projects` | List, create |
| `GET`, `PATCH`, `DELETE /projects/:projectId` | Read, update, delete (changes: owner) |
| `GET`, `POST /projects/:projectId/services` | List, create (create: owner or admin) |
| `GET`, `PATCH`, `DELETE /services/:serviceId` | Read, update, delete (changes: owner or admin) |
| `GET`, `POST /monitors` | List, create |
| `GET`, `PATCH`, `DELETE /monitors/:monitorId` | Read, update, delete (changes: owner or admin) |
| `GET /monitors/:monitorId/checks?limit&offset` | Check history (limit 1-100, default 20) |
| `GET /monitors/:monitorId/stats?period` | Uptime and response times (`24h`, `7d`, `30d`) |
| `GET /monitors/:monitorId/chart?period` | Averages per hour, or per day for `30d` |
| `GET /incidents`, `GET /incidents/:incidentId` | List; details with timeline |
| `PATCH /incidents/:incidentId/acknowledge` | Acknowledge an open incident |
| `PATCH /incidents/:incidentId/resolve` | Resolve an active incident |
| `GET /notifications?limit&offset` | In-app notifications |
| `GET /notifications/unread-count` | Number of unread notifications |
| `PATCH /notifications/:notificationId/read` | Mark one as read |
| `PATCH /notifications/read-all` | Mark all as read |

## Monitor fields

| Field | Allowed | Default |
|---|---|---|
| `serviceId` | UUID, only when creating | required |
| `name` | 1-100 characters | required |
| `url` | public `http` or `https` address, up to 2048 characters, no credentials | required |
| `method` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` | `GET` |
| `expectedStatusCode` | 100-599 | 200 |
| `timeoutMs` | 1-60000 | 5000 |
| `intervalSeconds` | 10-86400 | 60 |
| `failureThreshold` | 1-20 | 3 |
| `recoveryThreshold` | 1-20 | 2 |
| `enabled` | boolean, only when updating | `true` |
