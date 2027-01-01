const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");
const { after, before, describe, test } = require("node:test");

const { startTestApp } = require("./helpers/app");
const { loginSchema, registerSchema } = require("../src/validators/auth.validator");

// Meets the character rules; the rest fills up to the wanted number of bytes.
const BASE = "Aa1!";
const ascii = (bytes) => BASE + "x".repeat(bytes - BASE.length);

const isAccepted = (password) => registerSchema.safeParse({
    name: "Test User", email: "user@example.com", password
}).success;

describe("password length when registering", () => {
    const cases = [
        ["72 ASCII bytes", ascii(72), 72, true],
        ["73 ASCII bytes", ascii(73), 73, false],
        ["2-byte characters, 72 bytes", BASE + "é".repeat(34), 72, true],
        ["2-byte characters, 74 bytes", BASE + "é".repeat(35), 74, false],
        ["3-byte characters, 72 bytes", `${BASE}xx${"€".repeat(22)}`, 72, true],
        ["3-byte characters, 73 bytes", `${BASE}${"€".repeat(23)}`, 73, false],
        ["4-byte characters, 72 bytes", BASE + "😀".repeat(17), 72, true],
        ["4-byte characters, 76 bytes", BASE + "😀".repeat(18), 76, false]
    ];

    for (const [name, password, bytes, accepted] of cases) {
        test(`${name}: ${accepted ? "accepted" : "rejected"}`, () => {
            assert.equal(Buffer.byteLength(password), bytes);
            assert.equal(isAccepted(password), accepted);
        });
    }

    test("the error explains the limit", () => {
        const { error } = registerSchema.safeParse({
            name: "Test User", email: "user@example.com", password: ascii(73)
        });
        assert.match(error.issues[0].message, /72 bytes/);
    });

    test("login has no upper limit, for passwords from before the limit", () => {
        assert.ok(loginSchema.safeParse({
            email: "user@example.com", password: ascii(200)
        }).success);
    });
});

describe("login with long passwords", () => {
    let app;
    let services;

    before(async () => {
        app = await startTestApp();
        services = require("../src/services/auth.service");
    });

    after(() => app.stop());

    // An account from before the limit, as migration 007 marks it.
    const addOldAccount = async (email, password) => app.pool.query(
        `INSERT INTO users (name, email, password_hash, allows_long_password)
         VALUES ('Old', $1, $2, TRUE)`,
        [email, await bcrypt.hash(password, 4)]
    );

    const register = (email, password) =>
        services.registerUser({ name: "New", email, password });
    const login = (email, password) => services.loginUser({ email, password });
    const invalid = /^Error: Invalid email or password$/;

    test("through the API: 73 bytes cannot be registered, 72 can be used", async () => {
        const send = (path, password) => app.request("POST", `/auth/${path}`, {
            body: { name: "Api", email: "api@example.com", password }
        });

        assert.equal((await send("register", ascii(73))).status, 400);
        assert.equal((await send("register", ascii(72))).status, 201);
        assert.equal((await send("login", ascii(72))).status, 200);
        assert.equal((await send("login", `${ascii(72)}y`)).status, 401);
    });

    test("through the API: an existing long password still works", async () => {
        await addOldAccount("old-api@example.com", ascii(100));
        const response = await app.request("POST", "/auth/login", {
            body: { email: "old-api@example.com", password: ascii(100) }
        });
        assert.equal(response.status, 200);
    });

    test("existing passwords of any length keep working", async () => {
        const passwords = [ascii(20), ascii(72), ascii(73), ascii(300), BASE + "é".repeat(60)];

        for (const [index, password] of passwords.entries()) {
            const email = `old-${index}@example.com`;
            await addOldAccount(email, password);
            assert.equal((await login(email, password)).user.email, email);
            await assert.rejects(login(email, `b${password}`), invalid);
        }
    });

    test("new accounts: the same first 72 bytes are not enough", async () => {
        const passwords = [ascii(72), BASE + "é".repeat(34), BASE + "😀".repeat(17)];

        for (const [index, password] of passwords.entries()) {
            const email = `new-${index}@example.com`;
            await register(email, password);

            for (const suffix of ["y", "é", "😀", "\0"]) {
                // bcrypt alone accepts this.
                const { rows } = await app.pool.query(
                    "SELECT password_hash FROM users WHERE email = $1", [email]
                );
                assert.ok(await bcrypt.compare(password + suffix, rows[0].password_hash));
                await assert.rejects(login(email, password + suffix), invalid);
            }
            assert.ok((await login(email, password)).accessToken);
        }
    });

    // The bytes after 72 were never stored, so nothing can compare them.
    test("existing accounts: bytes after 72 cannot be checked", async () => {
        await addOldAccount("old-suffix@example.com", `${ascii(72)}one`);
        assert.ok(await login("old-suffix@example.com", `${ascii(72)}two`));
        await assert.rejects(login("old-suffix@example.com", ascii(71)), invalid);
    });

    test("hashes keep their format", async () => {
        await register("format@example.com", ascii(20));
        const { rows } = await app.pool.query(
            "SELECT password_hash FROM users WHERE email = 'format@example.com'"
        );
        assert.match(rows[0].password_hash, /^\$2b\$12\$/);
    });
});
