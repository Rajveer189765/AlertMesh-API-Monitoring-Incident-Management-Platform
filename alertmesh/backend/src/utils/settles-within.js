// True if the promise is settled, successfully or not, within the given time.
async function settlesWithin(promise, timeoutMs) {
    let timer;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs, false);
    });

    try {
        return await Promise.race([
            promise.then(() => true, () => true),
            timeout
        ]);
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { settlesWithin };
