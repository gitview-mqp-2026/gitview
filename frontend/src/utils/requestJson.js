export async function requestJson(path, options) {
    const response = await fetch(path, options);
    if (response.status === 204) return null;
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || `Request failed (HTTP ${response.status})`);
    }
    return response.json();
}
