import assert from "node:assert/strict";
import test from "node:test";
import { commitUrl } from "./commitUrl.js";

const hash = "4e31d54a1b2c3d4e5f60718293a4b5c6d7e8f901";

test("builds the GitHub commit page for a github.com repository", () => {
    assert.equal(
        commitUrl("https://github.com/WPI-CS3733-2026C/team-commit", hash),
        `https://github.com/WPI-CS3733-2026C/team-commit/commit/${hash}`,
    );
    assert.equal(commitUrl("https://github.com/org/repo.git", hash), `https://github.com/org/repo/commit/${hash}`);
    assert.equal(commitUrl("https://github.com/org/repo/", hash), `https://github.com/org/repo/commit/${hash}`);
});

test("returns null for hosts other than github.com", () => {
    assert.equal(commitUrl("https://gitlab.com/org/repo", hash), null);
    assert.equal(commitUrl("https://github.com.evil.example/org/repo", hash), null);
    assert.equal(commitUrl("http://github.com/org/repo", hash), null);
});

test("returns null when the repository URL is missing, malformed, or not owner/repo", () => {
    for (const repoUrl of [undefined, null, "", "not a url", "https://github.com/org", "https://github.com/org/repo/tree/main"]) {
        assert.equal(commitUrl(repoUrl, hash), null, String(repoUrl));
    }
});

test("returns null when the hash does not look like a git object id", () => {
    for (const bad of [undefined, "", "abc", "../../etc", `${hash}/../x`, "g".repeat(40)]) {
        assert.equal(commitUrl("https://github.com/org/repo", bad), null, String(bad));
    }
});
