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
project or is a member of it.

**Sessions:** a 15-minute JWT access token is held in browser memory. A 7-day
refresh token is stored in an HTTP-only cookie, and only its SHA-256 hash is in
the database. Every refresh replaces the token.

## Monitoring

The worker repeats this loop, with a 5-second pause:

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

A check succeeds only if the status code equals the expected one.

## Incidents and notifications

| Event | Result |
|---|---|
| `failure_threshold` consecutive failures | Monitor `DOWN`, incident `OPEN` |
| User acknowledges | Incident `ACKNOWLEDGED`, monitoring continues |
| `recovery_threshold` consecutive successes | Monitor `HEALTHY`, incident `RESOLVED` |
| User resolves | Incident `RESOLVED`, failure count back to 0 |
| Another `failure_threshold` failures without recovery | Same incident `OPEN` again, new notification |
| Recovery after a manual resolve | Incident stays `RESOLVED`; a later outage opens a new one |

A monitor has at most one active incident, which a unique index enforces. Every
transaction that needs both locks the monitor first and then the incident.

Automatic changes, their timeline event and their notification rows are saved in
the same transaction as the check result. Emails are sent after it commits,
once, without retries. The frontend asks for new in-app notifications every 30
seconds.

## Defined in the schema but not used yet

Google login, project invitations, on-call schedules, webhooks, public status
pages, escalation, incident assignment, and the `DEGRADED` and `INVESTIGATING`
statuses.
