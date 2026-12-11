import { Auth0Provider, useAuth0 } from "@auth0/auth0-react";
import { useNavigate } from "react-router-dom";
import AuthConfigurationError from "./AuthConfigurationError.jsx";
import { setTokenGetter } from "./ApiAuth.js";
import { getSafeReturnPath } from "../../utils/authNavigation.js";

const auth0Config = {
    domain: import.meta.env.VITE_AUTH0_DOMAIN,
    clientId: import.meta.env.VITE_AUTH0_CLIENT_ID,
    audience: import.meta.env.VITE_AUTH0_AUDIENCE,
};

// hands the token getter to the fetch wrapper in ApiAuth.js
function ApiTokenBridge({ children }) {
    const { getAccessTokenSilently } = useAuth0();
    // without an audience the backend runs in dev mode and doesn't read tokens
    setTokenGetter(auth0Config.audience
        ? () => getAccessTokenSilently({ authorizationParams: { audience: auth0Config.audience } })
        : null);
    return children;
}

function AuthProvider({ children }) {
    const navigate = useNavigate();

    if (!auth0Config.domain || !auth0Config.clientId) {
        return <AuthConfigurationError />;
    }

    const handleRedirect = (appState) => {
        navigate(getSafeReturnPath(appState?.returnTo), { replace: true });
    };

    return (
        <Auth0Provider
            domain={auth0Config.domain}
            clientId={auth0Config.clientId}
            cacheLocation="localstorage"
            authorizationParams={{
                ...(auth0Config.audience ? { audience: auth0Config.audience } : {}),
                redirect_uri: window.location.origin,
                scope: "openid profile email",
            }}
            onRedirectCallback={handleRedirect}
        >
            <ApiTokenBridge>{children}</ApiTokenBridge>
        </Auth0Provider>
    );
}

export default AuthProvider;
