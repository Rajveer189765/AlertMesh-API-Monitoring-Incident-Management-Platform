# Technical debt

## ESLint rules reduced to warnings

Two rules are warnings in `frontend/eslint.config.js`. All others keep their
recommended severity. `npm run lint` uses `--max-warnings 10`, the exact number
of existing violations, so a new one fails. Lower that number as they are fixed.

| Rule | Count | Where | Fix |
|---|---|---|---|
| `react-hooks/set-state-in-effect` | 9 | `Navbar` (2), `Dashboard`, `IncidentDetails`, `Incidents`, `MonitorDetails`, `Monitors`, `ProjectDetails`, `Projects` | Move data loading out of effects that set state immediately, for example into one shared hook |
| `react-refresh/only-export-components` | 1 | `AuthContext.jsx` | Move `useAuth` to its own file |

## Not linted

The backend has no ESLint setup yet.
