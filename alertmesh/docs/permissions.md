# Permissions

Every user who belongs to a project has one role in it. The user who created the
project is its `OWNER`. Others are in `project_members` as `ADMIN` or `MEMBER`.
There is no API for inviting members yet.

| Action | OWNER | ADMIN | MEMBER | Other users |
|---|---|---|---|---|
| View the project, its services, monitors, check history and incidents | yes | yes | yes | 404 |
| Edit or delete the project | yes | 404 | 404 | 404 |
| Create, edit or delete services | yes | yes | 403 | 404 |
| Create monitors | yes | yes | yes | 404 |
| Edit, enable, disable or delete monitors | yes | yes | 403 | 404 |
| Acknowledge or resolve incidents | yes | yes | yes | 404 |

- Every signed-in user can create projects.
- Notifications belong to one user. Nobody else can read or change them.
- Other users get a 404, so that they do not learn what exists.
- A member cannot edit a monitor afterwards, not even one they created.
- The API decides. The frontend only hides buttons that would be refused.

`backend/tests/permissions.test.js` checks every cell of this table.
