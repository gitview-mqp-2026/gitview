// wraps the browser's fetch() to add the Authorization header with the token, and x-dev-user in dev mode
// the token getter is set by AuthProvider.jsx, which uses Auth0's getAccessTokenSilently()
const originalFetch = window.fetch.bind(window);
const VIEW_AS_KEY = "gitview.viewAs";
let getToken = null;

export function setTokenGetter(getter) {
    getToken = getter;
}

function readViewAs() {
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.has("viewAs")) {
            const email = params.get("viewAs").trim();
            if (email) window.localStorage.setItem(VIEW_AS_KEY, email);
            else window.localStorage.removeItem(VIEW_AS_KEY);
        }
        return window.localStorage.getItem(VIEW_AS_KEY);
    } catch {
        return null;
    }
}

// the email being previewed, or null for a normal session
export function getViewAs() {
    return readViewAs();
}

window.fetch = async (input, init) => {
    if (typeof input !== "string" || !input.startsWith("/") || input.startsWith("//")) {
        return originalFetch(input, init);
    }

    const headers = new Headers(init?.headers);
    const viewAs = readViewAs();
    if (viewAs) headers.set("x-dev-user", viewAs);

    if (getToken) {
        try {
            headers.set("Authorization", `Bearer ${await getToken()}`);
        } catch {
            // not signed in (the API answers 401 and the route guard handles it)
        }
    }
    return originalFetch(input, { ...init, headers });
};
