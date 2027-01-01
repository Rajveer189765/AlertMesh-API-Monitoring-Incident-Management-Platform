const net = require("node:net");

// A minimal mail server on this computer. beforeAccept runs after a message
// was received completely and before the server confirms it.
async function startMailServer() {
    const mail = { received: [], beforeAccept: null, refuse: false };
    const sockets = new Set();

    const server = net.createServer((socket) => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
        socket.on("error", () => {});

        let buffer = "";
        let inMessage = false;
        const reply = (text) => socket.writable && socket.write(`${text}\r\n`);

        reply("220 test");
        socket.on("data", async (data) => {
            buffer += data;

            for (;;) {
                const end = buffer.indexOf(inMessage ? "\r\n.\r\n" : "\r\n");
                if (end === -1) return;

                const part = buffer.slice(0, end);
                buffer = buffer.slice(end + (inMessage ? 5 : 2));

                if (inMessage) {
                    inMessage = false;
                    mail.received.push(/^Subject: (.*)$/m.exec(part)[1].trim());
                    await mail.beforeAccept?.();
                    reply(mail.refuse ? "550 mailbox unavailable" : "250 accepted");
                } else if (/^EHLO/i.test(part)) {
                    reply("250-test\r\n250 AUTH PLAIN");
                } else if (/^AUTH/i.test(part)) {
                    reply("235 ok");
                } else if (/^DATA/i.test(part)) {
                    inMessage = true;
                    reply("354 go");
                } else {
                    reply("250 ok");
                }
            }
        });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    mail.environment = {
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: String(server.address().port),
        SMTP_SECURE: "false",
        SMTP_USER: "test@example.com",
        SMTP_PASS: "test"
    };
    mail.stop = () => {
        sockets.forEach((socket) => socket.destroy());
        server.close();
    };

    return mail;
}

module.exports = { startMailServer };
