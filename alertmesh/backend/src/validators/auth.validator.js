const { z } = require("zod");

const { text } = require("./common");

// bcrypt ignores everything after this many bytes.
const MAX_PASSWORD_BYTES = 72;

const registerSchema = z.object({
    name: text().min(2).max(100),
    email: z.string().trim().email().max(255).transform(
        (email) => email.toLowerCase()
    ),
    password: z
    .string()
    .min(8, "Password must be at least 8 characters long")
    .refine(
        (password) => Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_BYTES,
        `Password must be at most ${MAX_PASSWORD_BYTES} bytes long (accented letters and emoji use several bytes)`
    )
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character"),
});

//minimum password length is different for both register and login. while registering for the first time, we enforce the user to enter a password  that is of atleast length=8. Then during login, the user can enter any non empty string of password, we just then need to match that passwrod with the hashed password. And hence, there is no restriction on password length<8 during login

const loginSchema = z.object({
    email: z.string().trim().email().max(255).transform(
        (email) => email.toLowerCase()
    ),
    // No maximum: accounts from before the limit can have a longer password.
    password: z.string().min(1)
});


module.exports = {
    MAX_PASSWORD_BYTES,
    registerSchema,
    loginSchema
};