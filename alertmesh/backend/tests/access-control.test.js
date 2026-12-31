const assert = require("node:assert/strict");
const { after, before, describe, test } = require("node:test");

const { createMonitor, createUser, startTestApp } = require("./helpers/app");

describe("access control", () => {
    let app;
    let owner;
    let member;
    let stranger;
    let monitor;

    before(async () => {
        app = await startTestApp();
        owner = await createUser(app.pool, "owner");
        member = await createUser(app.pool, "member");
        stranger = await createUser(app.pool, "stranger");
        monitor = await createMonitor(app.pool, owner.id);

        await app.pool.query(
            "INSERT INTO project_members (project_id, user_id) VALUES ($1, $2)",
            [monitor.project_id, member.id]
        );
    });

    after(() => app.stop());

    test("health endpoints respond", async () => {
        assert.equal((await app.request("GET", "/health")).status, 200);
        assert.equal((await app.request("GET", "/health/db")).status, 200);
    });

    test("every resource requires a login", async () => {
        for (const path of ["/projects", "/monitors", "/incidents", "/notifications"]) {
            assert.equal((await app.request("GET", path)).status, 401, path);
        }
    });

    test("a stranger cannot see or change another user's resources", async () => {
        const { token } = stranger;
        const attempts = [
            ["GET", `/projects/${monitor.project_id}`],
            ["DELETE", `/projects/${monitor.project_id}`],
            ["GET", `/projects/${monitor.project_id}/services`],
            ["GET", `/services/${monitor.service_id}`],
            ["DELETE", `/services/${monitor.service_id}`],
            ["GET", `/monitors/${monitor.id}`],
            ["GET", `/monitors/${monitor.id}/checks`],
            ["GET", `/monitors/${monitor.id}/stats`],
            ["GET", `/monitors/${monitor.id}/chart`],
            ["PATCH", `/monitors/${monitor.id}`, { enabled: false }],
            ["DELETE", `/monitors/${monitor.id}`]
        ];

        for (const [method, path, body] of attempts) {
            const response = await app.request(method, path, { token, body });
            assert.equal(response.status, 404, `${method} ${path}`);
        }

        const list = await app.request("GET", "/monitors", { token });
        assert.deepEqual(list.body.monitors, []);
    });

    test("a member can read the project but not manage it", async () => {
        const { token } = member;

        const project = await app.request("GET", `/projects/${monitor.project_id}`, { token });
        assert.equal(project.status, 200);
        assert.equal(project.body.project.user_role, "MEMBER");

        const createService = await app.request(
            "POST", `/projects/${monitor.project_id}/services`,
            { token, body: { name: "Not allowed" } }
        );
        assert.equal(createService.status, 403);

        const deleteProject = await app.request(
            "DELETE", `/projects/${monitor.project_id}`, { token }
        );
        assert.equal(deleteProject.status, 404);
    });

    test("an owner can create, read, update and delete", async () => {
        const { token } = owner;

        const project = await app.request("POST", "/projects", {
            token, body: { name: "My API" }
        });
        assert.equal(project.status, 201);
        const projectPath = `/projects/${project.body.project.id}`;

        const service = await app.request("POST", `${projectPath}/services`, {
            token, body: { name: "Payments" }
        });
        assert.equal(service.status, 201);

        const created = await app.request("POST", "/monitors", {
            token,
            body: {
                serviceId: service.body.service.id,
                name: "Health",
                url: "https://example.com/health"
            }
        });
        assert.equal(created.status, 201);
        assert.equal(created.body.monitor.interval_seconds, 60);

        const updated = await app.request(
            "PATCH", `/monitors/${created.body.monitor.id}`,
            { token, body: { intervalSeconds: 120 } }
        );
        assert.equal(updated.body.monitor.interval_seconds, 120);

        assert.equal((await app.request("DELETE", projectPath, { token })).status, 200);
        assert.equal(
            (await app.request("GET", `/monitors/${created.body.monitor.id}`, { token })).status,
            404
        );
    });
});
