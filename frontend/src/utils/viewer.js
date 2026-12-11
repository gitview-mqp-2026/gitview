// fetches the signed-in user from the backend's GET /me (fetched once per page load and shared)
let viewerPromise = null;

export function getViewer() {
    viewerPromise ??= fetch("/me")
        .then(async (response) => {
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            return data;
        })
        .catch((err) => {
            viewerPromise = null; // let the next visit try again
            throw err;
        });
    return viewerPromise;
}
