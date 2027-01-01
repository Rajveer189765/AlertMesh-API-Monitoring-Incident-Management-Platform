const assert = require("node:assert/strict");
const { after, before, beforeEach, describe, test } = require("node:test");

const { createUser, startTestApp } = require("./helpers/app");

describe("project slugs", () => {
    let app;
    let owner;
    let other;

    before(async () => {
        app = await startTestApp();
        owner = await createUser(app.pool, "owner");
        other = await createUser(app.pool, "other");
    });

    after(() => app.stop());

    beforeEach(() => app.pool.query("DELETE FROM projects"));

    const create = (name, user = owner) => app.request("POST", "/projects", {
        token: user.token, body: { name }
    });

    const assertSaved = async (responses) => {
        assert.deepEqual([...new Set(responses.map((item) => item.status))], [201]);
        const slugs = responses.map((item) => item.body.project.slug);
        assert.equal(new Set(slugs).size, responses.length, "slugs are unique");
        assert.ok(slugs.every((slug) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)), slugs.join());

        const { rows } = await app.pool.query(
            `SELECT COUNT(*)::int AS projects, COUNT(pm.user_id)::int AS owners
             FROM projects p
             LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.role = 'OWNER'`
        );
        assert.deepEqual(rows[0], { projects: responses.length, owners: responses.length });
        return slugs;
    };

    test("the first ten keep their numbered slugs, more are possible", async () => {
        const responses = [];
        for (let index = 0; index < 15; index += 1) {
            responses.push(await create("My API", index % 2 ? owner : other));
        }
        const slugs = await assertSaved(responses);
        assert.deepEqual(slugs.slice(0, 3), ["my-api", "my-api-2", "my-api-3"]);
        assert.equal(slugs[9], "my-api-10");
        assert.match(slugs[10], /^my-api-[0-9a-f]{8}$/);
    });

    test("30 simultaneous projects with one name all succeed", async () => {
        await assertSaved(await Promise.all(
            Array.from({ length: 30 }, (_, index) => create("Same", index % 2 ? owner : other))
        ));
    });

    test("names without Latin letters do not run out", async () => {
        const names = Array.from({ length: 12 }, (_, index) => "परियोजना" + "!".repeat(index));
        const slugs = await assertSaved(await Promise.all(names.map((name) => create(name))));
        assert.ok(slugs.every((slug) => slug.startsWith("project")));
    });

    test("a long name that is cut at a separator", async () => {
        await assertSaved([
            await create(`${"a".repeat(84)} bcd`), await create(`${"a".repeat(84)} bcd`)
        ]);
    });
});
