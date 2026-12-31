# Technical debt

## ESLint rules reduced to warnings

Two rules are warnings in `frontend/eslint.config.js`. All others keep their
recommended severity. `npm run lint` uses `--max-warnings 10`, the exact number
of existing violations, so a new one fails. Lower that number as they are fixed.

| Rule | Count | Where | Fix |
|---|---|---|---|
| `react-hooks/set-state-in-effect` | 9 | `Navbar` (2), `Dashboard`, `IncidentDetails`, `Incidents`, `MonitorDetails`, `Monitors`, `ProjectDetails`, `Projects` | Move data loading out of effects that set state immediately, for example into one shared hook |
| `react-refresh/only-export-components` | 1 | `AuthContext.jsx` | Move `useAuth` to its own file |

## Known bugs covered by `todo` tests

| Bug | Test | Planned |
|---|---|---|
| URL validator accepts embedded IPv4 and special-use addresses (SSRF) | `backend/tests/monitoring.test.js` | Phase 1 |
| Resolving an incident by hand during an outage silences later alerts | `backend/tests/monitoring.test.js` | Phase 1 |
| Passwords over 72 characters can be registered but not used to log in | `backend/tests/auth.test.js` | Phase 1 |
| Reloading under React StrictMode signs the user out | `ProtectedRoute.test.jsx` (placeholder) | Phase 1 |
| A 429 or network error during refresh signs the user out | `api.test.js` (placeholder) | Phase 1 |

When fixing one, remove its `todo` marker so that the test protects the fix.

## Not linted

The backend has no ESLint setup yet.
