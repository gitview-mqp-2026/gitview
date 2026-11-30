export function pollIngest({ read, onStatus, onError, signal, delay = 3000 }) {
    let timeout;
    const check = async () => {
        let retry = true;
        try {
            const status = await read(signal);
            if (signal.aborted) return;
            if (!["idle", "running", "done"].includes(status?.status)) throw new Error("Invalid ingest status.");
            onStatus(status);
            retry = status.status === "running";
        } catch {
            if (!signal.aborted) onError();
        }
        if (retry && !signal.aborted) timeout = setTimeout(check, delay);
    };
    signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    void check();
}
