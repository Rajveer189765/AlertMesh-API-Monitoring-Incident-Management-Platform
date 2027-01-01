
const bcrypt = require("bcrypt");
const pool = require("../config/db");
const { withTransaction } = require("../db/transaction");
const { MAX_PASSWORD_BYTES } = require("../validators/auth.validator");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
//SHA-256 is a cryptographic hash function that converts input data into a fixed-length 256-bit (32-byte) hash. Its hexadecimal representation contains 64 characters. our authentication service uses SHA-256 for refresh tokens, not for user passwords.
// bcrypt.hash() → protects user passwords in the database.
// crypto.createHash("sha256") → protects refresh tokens stored in auth_sessions.
// jwt.sign() → creates access tokens that your authentication middleware verifies.

const registerUser = async ({ name, email, password }) => {
    const existingUser = await pool.query(
        "SELECT id FROM users WHERE email = $1",
        [email]
    );

    if (existingUser.rows.length > 0) {
        throw new Error("Email already registered");
    }

    const passwordHash = await bcrypt.hash(password, 12);

    try {
        const result = await pool.query(
            `INSERT INTO users (name, email, password_hash)
             VALUES ($1, $2, $3)
             RETURNING id, name, email, created_at`,
            [name, email, passwordHash]
        );

        return result.rows[0];
    } catch (error) {
        if (error.code === "23505") {
            throw new Error("Email already registered");
        }

        throw error;
    }
};


const createRefreshToken = async (userId) => {
    const refreshToken = crypto.randomBytes(64).toString("hex");

    const refreshTokenHash = crypto
        .createHash("sha256")
        .update(refreshToken)
        .digest("hex");

    const expiresAt = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000
    );

    await pool.query(
        `INSERT INTO auth_sessions
            (user_id, refresh_token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [userId, refreshTokenHash, expiresAt]
    );

    return refreshToken;
};


const loginUser = async ({ email, password }) => {
    const result = await pool.query(
        `SELECT id, name, email, password_hash, allows_long_password
         FROM users
         WHERE email = $1`,
        [email]
    );

    const user = result.rows[0];

    if (!user || !user.password_hash) {
        throw new Error("Invalid email or password");
    }

    const passwordMatches = await bcrypt.compare(
        password,
        user.password_hash
    );

    // bcrypt compared only the first 72 bytes. A longer password is certainly
    // wrong, except for accounts from before the limit: there the rest was never
    // stored and cannot be checked.
    const isTooLong =
        Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES &&
        !user.allows_long_password;

    if (!passwordMatches || isTooLong) {
        throw new Error("Invalid email or password");
    }

    if (!process.env.JWT_SECRET) {
        throw new Error("JWT_SECRET is not configured");
    }

    const accessToken = jwt.sign(
        { userId: user.id },
        process.env.JWT_SECRET,
        { expiresIn: "15m" }
    );

    const refreshToken = await createRefreshToken(user.id);

    return {
        user: {
            id: user.id,
            name: user.name,
            email: user.email
        },
        accessToken,
        refreshToken
    };
};



const refreshAccessToken = async (refreshToken) => {
    if (!refreshToken) {
        throw new Error("Invalid refresh token");
    }

    const refreshTokenHash = crypto
        .createHash("sha256")
        .update(refreshToken)
        .digest("hex");

    return withTransaction(async (client) => {
        const result = await client.query(
            `SELECT id, user_id
             FROM auth_sessions
             WHERE refresh_token_hash = $1
               AND expires_at > NOW()
               AND revoked_at IS NULL
             FOR UPDATE`,
            [refreshTokenHash]
        );

        const session = result.rows[0];

        if (!session) {
            throw new Error("Invalid refresh token");
        }

        const newRefreshToken = crypto.randomBytes(64).toString("hex");

        const newRefreshTokenHash = crypto
            .createHash("sha256")
            .update(newRefreshToken)
            .digest("hex");

        const expiresAt = new Date(
            Date.now() + 7 * 24 * 60 * 60 * 1000
        );

        const replacement = await client.query(
            `INSERT INTO auth_sessions
                (user_id, refresh_token_hash, expires_at)
             VALUES ($1, $2, $3)
             RETURNING id`,
            [session.user_id, newRefreshTokenHash, expiresAt]
        );

        await client.query(
            `UPDATE auth_sessions
             SET revoked_at = NOW(),
                 replaced_by = $2
             WHERE id = $1`,
            [session.id, replacement.rows[0].id]
        );

        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is not configured");
        }

        const accessToken = jwt.sign(
            { userId: session.user_id },
            process.env.JWT_SECRET,
            { expiresIn: "15m" }
        );

        return {
            accessToken,
            refreshToken: newRefreshToken
        };
    });
};


const logoutUser = async (refreshToken) => {
    if (!refreshToken) {
        return;
    }

    const refreshTokenHash = crypto
        .createHash("sha256")
        .update(refreshToken)
        .digest("hex");

    const session = await pool.query(
        "SELECT id FROM auth_sessions WHERE refresh_token_hash = $1",
        [refreshTokenHash]
    );

    let id = session.rows[0]?.id;

    // A simultaneous refresh may have replaced the token already, so the
    // sessions that came after it are revoked too. The update waits for a
    // running refresh and then sees its replacement.
    while (id) {
        const result = await pool.query(
            `UPDATE auth_sessions
             SET revoked_at = COALESCE(revoked_at, NOW())
             WHERE id = $1
             RETURNING replaced_by`,
            [id]
        );

        id = result.rows[0]?.replaced_by;
    }
};


module.exports = {
    registerUser,
    loginUser,
    refreshAccessToken,
    logoutUser
};