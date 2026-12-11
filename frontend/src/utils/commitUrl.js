// The commit's page on GitHub, or null when we can't be sure of one: only github.com repositories are linked
// (other hosts use different commit paths), and the hash must look like a git object id.
export function commitUrl(repoUrl, commitHash) {
    if (typeof repoUrl !== "string" || typeof commitHash !== "string" || !/^[0-9a-f]{7,64}$/i.test(commitHash)) return null;

    let url;
    try {
        url = new URL(repoUrl);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" || url.hostname !== "github.com") return null;

    const [owner, repo, ...rest] = url.pathname.split("/").filter(Boolean);
    if (!owner || !repo || rest.length > 0) return null;
    return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo.replace(/\.git$/, ""))}/commit/${commitHash}`;
}
