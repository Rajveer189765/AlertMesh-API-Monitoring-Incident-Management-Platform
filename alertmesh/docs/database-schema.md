# Database schema

The SQL files in `database/migrations` are the source of truth. See
[migrations](migrations.md) for how they are applied.

```
users ──< auth_sessions
  ├──< projects ──< services ──< monitors ──< monitor_checks
  │        │                        └──────< incidents ──< incident_events
  └──< project_members >── projects
notifications >── users, projects, incidents (optional)
```

| Table | Purpose |
|---|---|
| `users`, `auth_sessions` | Accounts and hashed refresh tokens |
| `projects`, `project_members` | Ownership and roles (`OWNER`, `ADMIN`, `MEMBER`) |
| `services`, `monitors` | What is monitored, its schedule, status and worker claim |
| `monitor_checks` | One row per health check |
| `incidents`, `incident_events` | Outages and their timelines; at most one active incident per monitor |
| `notifications` | One row per user and channel (`EMAIL`, `IN_APP`) |
| `project_invitations`, `on_call_schedules`, `webhooks` | Not used by the code yet |
| `schema_migrations` | Migration history, created by the runner |

## Deleting

- Deleting a project, service or monitor also deletes everything below it,
  including checks and incidents.
- Notifications stay when their incident is deleted, but not when their project
  or user is.
- A user who owns a project cannot be deleted.
