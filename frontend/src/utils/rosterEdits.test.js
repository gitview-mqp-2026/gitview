import assert from "node:assert/strict";
import test from "node:test";
import { rebaseRosterEdits, rosterOperations, studentFields } from "./rosterEdits.js";

const alex = { userID: 1, teamID: 1, name: "Alex", username: "alex", email: "alex@example.com" };
const sam = { userID: 2, teamID: 1, name: "Sam", username: "sam", email: "sam@example.com" };

test("roster retries send only the fields from operations that remain pending", () => {
    const edits = rosterOperations([alex, sam], { 1: { ...studentFields(alex), name: "Alex Edited" },
        2: { ...studentFields(sam), username: "sam2" } }, {}, {});
    const students = [{ ...alex, name: "Alex Edited" }, sam];
    const restored = rebaseRosterEdits(students, edits.slice(1));
    const [retry, ...others] = rosterOperations(students, restored.drafts, restored.merges, restored.removals);
    assert.deepEqual(retry.fields, { username: "sam2" });
    assert.equal(retry.student.userID, sam.userID);
    assert.equal(others.length, 0);
});

test("uncertain removals, external changes and edits that already landed are never replayed automatically", () => {
    const latest = { ...sam, email: "changed@example.com", username: "sam2" };
    const restored = rebaseRosterEdits([latest], [
        { kind: "remove", student: alex },
        { kind: "edit", student: sam, fields: { email: "other@example.com", username: "sam2" } },
    ]);
    assert.equal(restored.review.length, 2);
    assert.deepEqual(rosterOperations([latest], restored.drafts, restored.merges, restored.removals), []);
});
