const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");

const { createMonitor, createUser, saveResult, startTestApp } = require("./helpers/app");

// The matrix in docs/permissions.md. Every action runs for every role, each time
// on a project of its own.
const MATRIX = [
    // action, OWNER, ADMIN, MEMBER, outsider
    ["view project", 200, 200, 200, 404],
    ["edit project", 200, 404, 404, 404],
    ["delete project", 200, 404, 404, 404],
    ["list services", 200, 200, 200, 404],
    ["view service", 200, 200, 200, 404],
    ["create service", 201, 201, 403, 404],
    ["edit service", 200, 200, 403, 404],
    ["delete service", 200, 200, 403, 404],
    ["view monitor", 200, 200, 200, 404],
    ["view checks", 200, 200, 200, 404],
    ["view stats", 200, 200, 200, 404],
    ["view chart", 200, 200, 200, 404],
    ["create monitor", 201, 201, 201, 404],
    ["edit monitor", 200, 200, 403, 404],
    ["disable monitor", 200, 200, 403, 404],
    ["delete monitor", 200, 200, 403, 404],
    ["view incident", 200, 200, 200, 404],
    ["acknowledge incident", 200, 200, 200, 404],
    ["resolve incident", 200, 200, 200, 404]
];

const ROLES = ["OWNER", "ADMIN", "MEMBER", "outsider"];

const requestFor = (action, { monitor, incidentId }) => {
    const project = `/projects/${monitor.project_id}`;
    const service = `/services/${monitor.service_id}`;
    const path = `/monitors/${monitor.id}`;
    const incident = `/incidents/${incidentId}`;

    return {
        "view project": ["GET", project],
        "edit project": ["PATCH", project, { name: "Changed" }],
        "delete project": ["DELETE", project],
        "list services": ["GET", `${project}/services`],
        "view service": ["GET", service],
        "create service": ["POST", `${project}/services`, { name: "New" }],
        "edit service": ["PATCH", service, { name: "Changed" }],
        "delete service": ["DELETE", service],
        "view monitor": ["GET", path],
        "view checks": ["GET", `${path}/checks`],
        "view stats": ["GET", `${path}/stats`],
        "view chart": ["GET", `${path}/chart`],
        "create monitor": ["POST", "/monitors", {
            serviceId: monitor.service_id, name: "New", url: "https://example.com"
        }],
        "edit monitor": ["PATCH", path, { url: "https://example.org" }],
        "disable monitor": ["PATCH", path, { enabled: false }],
        "delete monitor": ["DELETE", path],
        "view incident": ["GET", incident],
        "acknowledge incident": ["PATCH", `${incident}/acknowledge`],
        "resolve incident": ["PATCH", `${incident}/resolve`]
    }[action];
};

describe("role matrix", () => {
    let app;
    const users = {};

    before(async () => {
        app = await startTestApp();
        for (const role of ROLES) users[role] = await createUser(app.pool, role.toLowerCase());
    });

    after(() => app.stop());

    const createProject = async () => {
        const monitor = await createMonitor(app.pool, users.OWNER.id, { failureThreshold: 1 });
        for (const role of ["ADMIN", "MEMBER"]) {
            await app.pool.query(
                "INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, $3)",
                [monitor.project_id, users[role].id, role]
            );
        }
        await saveResult(app.pool, monitor.id, false);
        const { rows } = await app.pool.query(
            "SELECT id FROM incidents WHERE monitor_id = $1", [monitor.id]
        );
        return { monitor, incidentId: rows[0].id };
    };

    // Everything a refused request could have changed.
    const snapshot = async ({ monitor }) => (await app.pool.query(
        `SELECT
            (SELECT to_jsonb(p) FROM projects p WHERE id = $1) AS project,
            (SELECT jsonb_agg(to_jsonb(s)) FROM services s WHERE project_id = $1) AS services,
            (SELECT jsonb_agg(to_jsonb(m)) FROM monitors m WHERE service_id = $2) AS monitors,
            (SELECT COUNT(*) FROM monitor_checks WHERE monitor_id = $3) AS checks,
            (SELECT jsonb_agg(to_jsonb(i)) FROM incidents i WHERE project_id = $1) AS incidents`,
        [monitor.project_id, monitor.service_id, monitor.id]
    )).rows[0];

    for (const [action, ...expected] of MATRIX) {
        test(`${action}: ${ROLES.map((role, index) => `${role} ${expected[index]}`).join(", ")}`, async () => {
            for (const [index, role] of ROLES.entries()) {
                const data = await createProject();
                const before = await snapshot(data);
                const [method, path, body] = requestFor(action, data);

                const response = await app.request(method, path, { token: users[role].token, body });

                assert.equal(response.status, expected[index], role);
                if (response.status >= 400) {
                    assert.equal(response.body.success, false);
                    assert.deepEqual(await snapshot(data), before, `${role}: nothing may change`);
                }
            }
        });
    }

    test("a member reads the same history as the owner", async () => {
        const { monitor } = await createProject();
        for (const kind of ["checks", "stats", "chart"]) {
            const path = `/monitors/${monitor.id}/${kind}`;
            const [owner, member] = await Promise.all(["OWNER", "MEMBER"].map(
                (role) => app.request("GET", path, { token: users[role].token })
            ));
            assert.deepEqual(member.body, owner.body);
        }
    });

    test("the role is part of the project", async () => {
        const { monitor } = await createProject();
        for (const role of ["OWNER", "ADMIN", "MEMBER"]) {
            const { body } = await app.request("GET", "/projects", { token: users[role].token });
            const project = body.projects.find((item) => item.id === monitor.project_id);
            assert.equal(project.user_role, role);
        }
    });
});
