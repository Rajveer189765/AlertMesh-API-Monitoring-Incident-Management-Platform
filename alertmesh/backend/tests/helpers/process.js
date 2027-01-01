const { spawn } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");

const BACKEND = path.join(__dirname, "..", "..");

// Starts a real entry point, such as src/server.js, with the test database.
function startProcess(entry, environment = {}) {
    const env = { ...process.env, ...environment };
    delete env.NODE_TEST_CONTEXT;

    const child = spawn(
        process.execPath,
        ["-r", path.join(__dirname, "signal-bridge.js"), path.join(BACKEND, entry)],
        // Another folder, so that a local .env file is never read.
        { env, cwd: os.tmpdir(), stdio: ["ignore", "pipe", "pipe", "ipc"] }
    );

    let output = "";
    child.stdout.on("data", (data) => { output += data; });
    child.stderr.on("data", (data) => { output += data; });

    const exited = new Promise((resolve) => child.once("exit", resolve));

    return {
        exited,
        getOutput: () => output,
        signal: (name) => child.send(name),
        kill: () => {
            child.kill("SIGKILL");
            return exited;
        },
        waitForOutput: (pattern) => waitUntil(
            () => pattern.test(output), () => `No ${pattern} in:\n${output}`
        ),
        // Resolves with the exit code.
        waitForExit: async (timeoutMs = 8000) => {
            let timer;
            const timeout = new Promise((_resolve, reject) => {
                timer = setTimeout(
                    () => reject(new Error(`Still running. Output:\n${output}`)), timeoutMs
                );
            });
            try {
                return await Promise.race([exited, timeout]);
            } finally {
                clearTimeout(timer);
            }
        }
    };
}

async function waitUntil(condition, describeFailure, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;

    while (!(await condition())) {
        if (Date.now() > deadline) throw new Error(describeFailure());
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

module.exports = { startProcess, waitUntil };
