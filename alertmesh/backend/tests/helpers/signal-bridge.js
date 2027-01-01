// Loaded into child processes by tests. Windows cannot deliver SIGTERM to
// another process, so the signal arrives as a message and is raised here.
process.on("message", (signal) => process.emit(signal, signal));
process.channel.unref();
