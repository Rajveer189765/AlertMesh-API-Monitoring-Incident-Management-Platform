# Architecture

This describes the code as it is today. Planned changes are not included.

```
React app ──HTTP──► Express API ──► PostgreSQL ◄── Monitor worker ──► monitored URLs
                                                        │
                                                        └──► SMTP server
```

The API and the worker are separate processes. They share code in `backend/src`
and communicate only through the database.

## Backend

Requests pass through routes, controllers (validation and HTTP responses) and
services (SQL and rules). Each service checks in SQL that the user owns the
project or is a member of it, and then the [role](permissions.md).

`config/env.js` checks all settings before the API or the worker starts.
`middleware/error.middleware.js` answers whatever no controller handled.

**Sessions:** a 15-minute JWT access token is held in browser memory. A 7-day
refresh token is stored in an HTTP-only cookie, and only its SHA-256 hash is in
the database. Every refresh replaces the token.

- `frontend/src/services/session.js` is the only place that refreshes. Callers in
  one tab share a request, and a Web Lock lets only one tab refresh at a time.
- Web Locks are missing in old browsers and on plain HTTP hosts other than
  localhost. There, a tab that gets a 401 tries twice more, because another tab
  may have been faster.
- Only a 401 from the refresh ends the session. After a network error, 429 or 500
  the session is kept, and a page that is loading tries again every 10 seconds.
- All tabs share the cookie. If another tab signs in as a different user, the next
  refresh returns that user's token. The tab compares the user IDs, drops the
  token and shows the login page, so it never acts as someone else.
- A refresh or login without an answer ends after 15 seconds, so that it cannot
  block the other tabs. A late answer is ignored.
- The cookie is `Secure` only if `NODE_ENV` is `production`.
- Logout wins over a simultaneous refresh: the tab ignores the late answer, and
  the server also revokes the sessions that replaced the token
  (`auth_sessions.replaced_by`).

**Passwords** are hashed with bcrypt, which ignores everything after 72 bytes.
Registration therefore allows at most 72 UTF-8 bytes, and login rejects longer
passwords. Accounts from before that limit (`users.allows_long_password`) can
still sign in with a longer one. For them, the bytes after 72 cannot be checked,
because they were never stored.

## Monitoring

The worker repeats this loop. It pauses for 5 seconds, unless the batch was full:
then more monitors are probably due, and it continues at once.

1. Claim up to 10 due monitors with `FOR UPDATE SKIP LOCKED`, a 2-minute lease
   and a random claim token. Several workers can run without overlapping.
2. Validate each URL and every DNS answer, connect only to the validated IP
   addresses, and send the request without following redirects. Only public
   addresses are allowed. The API runs the same validation when a monitor is
   saved, but this one decides, because DNS can change.
   `timeout_ms` limits all of this together, including the DNS lookup.
3. In one transaction: lock the monitor, verify the claim, save the result in
   `monitor_checks`, update the counters and the incident, and release the claim,
   which also sets `last_checked_at`.

A result is discarded if the claim was lost or has expired, or if the monitor was
deleted, disabled, or had its URL, method, expected status or timeout edited
during the check. If saving fails, the lease delays the next attempt.

A check succeeds only if the status code equals the expected one. A code outside
100-599 is a failed check with the error type `INVALID_STATUS`, stored without the
code.

## Incidents and notifications

| Event | Result |
|---|---|
| `failure_threshold` consecutive failures | Monitor `DOWN`, incident `OPEN` |
| User acknowledges | Incident `ACKNOWLEDGED`, monitoring continues |
| `recovery_threshold` consecutive successes | Monitor `HEALTHY`, incident `RESOLVED` |
| User resolves | Incident `RESOLVED`, failure count back to 0 |
| Another `failure_threshold` failures without recovery | Same incident `OPEN` again, new notification |
| Recovery after a manual resolve | Incident stays `RESOLVED`; a later outage opens a new one |

A monitor has at most one active incident, which a unique index enforces. Checks
and manual changes that need both lock the monitor first and then the incident.

Deleting a project does not follow that order. If a check opens an incident at the
same moment, PostgreSQL can cancel one of the two: the deletion fails and can be
repeated, or the check is repeated after its lease.

Automatic changes, their timeline event and their notification rows are saved in
the same transaction as the check result. The frontend asks for new in-app
notifications every 30 seconds.

**Emails** are sent by the worker after that transaction commits, one at a time
per worker. The worker also looks for pending emails when it starts and about
once a minute, which finds those left behind by a crash.

- The notification row stays locked while its email is sent, so two workers never
  process it at the same time. If a worker dies, PostgreSQL drops the lock and the
  email is still `PENDING`.
- Delivery is **at least once**: if a worker dies after the mail server accepted an
  email but before `SENT` was saved, the email is sent again. A duplicate is
  preferred over a lost alert.
- An email that is pending for `EMAIL_RECOVERY_WINDOW_MINUTES` (default 60) or
  longer becomes `FAILED` with the reason "Expired". A missing or impossible
  creation time also becomes `FAILED` and is logged.
- An email that the mail server rejects, or that takes longer than 20 seconds,
  becomes `FAILED`. It is not retried.

## Shutdown

On `SIGTERM` or `SIGINT` the API and the worker start nothing new and finish what
is running, for at most `SHUTDOWN_TIMEOUT_SECONDS` (default 20). Then they close
the database pool. Further signals are ignored. The exit code is 0 if everything
was finished, otherwise 1.

- **API:** refuses new connections and finishes running requests.
- **Worker:** finishes its checks and the current email. At the deadline it
  releases the claims it still holds, so another worker can check those monitors
  at once. An unfinished email stays `PENDING`.

## Defined in the schema but not used yet

Google login, project invitations, on-call schedules, webhooks, public status
pages, escalation, incident assignment, and the `DEGRADED` and `INVESTIGATING`
statuses.
