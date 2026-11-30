import assert from "node:assert/strict";
import test from "node:test";
import { pollIngest } from "./pollIngest.js";

test("ingest polling waits for slow requests, retries errors and stops on completion", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const controller = new AbortController();
    const pending = [];
    const statuses = [];
    pollIngest({
        signal: controller.signal,
        read: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
        onStatus: (status) => statuses.push(status.status),
        onError: () => statuses.push("unavailable"),
    });
    t.mock.timers.tick(6000);
    assert.equal(pending.length, 1);
    pending[0].resolve({ status: "running" });
    await Promise.resolve();
    t.mock.timers.tick(3000);
    pending[1].reject(new Error("503"));
    await Promise.resolve();
    t.mock.timers.tick(3000);
    pending[2].resolve({ status: "done" });
    await Promise.resolve();
    t.mock.timers.tick(6000);
    assert.equal(pending.length, 3);
    assert.deepEqual(statuses, ["running", "unavailable", "done"]);
});

test("a status response from a course the user left is ignored", async () => {
    const controller = new AbortController();
    const status = Promise.withResolvers();
    pollIngest({
        signal: controller.signal,
        read: () => status.promise,
        onStatus: () => assert.fail("old course response was delivered"),
        onError: () => assert.fail("old course reported an error"),
    });
    controller.abort();
    status.resolve({ status: "running" });
    await status.promise;
});
