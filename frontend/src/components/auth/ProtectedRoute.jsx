import { useAuth0 } from "@auth0/auth0-react";
import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { AuthErrorStatus, AuthLoadingStatus } from "./AuthStatus.jsx";
import { getViewer } from "../../utils/viewer.js";

// instructorOnly sends students to their own page (the backend enforces this too)
function ProtectedRoute({ children, instructorOnly = false }) {
    const { error, isAuthenticated, isLoading } = useAuth0();
    const location = useLocation();
    const [viewer, setViewer] = useState(null);
    const [viewerError, setViewerError] = useState(null);

    useEffect(() => {
        if (!instructorOnly || !isAuthenticated) return;
        getViewer().then(setViewer).catch((err) => setViewerError(err.message));
    }, [instructorOnly, isAuthenticated]);

    if (isLoading) {
        return <AuthLoadingStatus />;
    }

    if (error) {
        return (
            <AuthErrorStatus title="We could not verify your session">
                <p>{error.message}</p>
                <a className="auth-secondary-link" href="/login">Return to login</a>
            </AuthErrorStatus>
        );
    }

    if (!isAuthenticated) {
        const returnTo = `${location.pathname}${location.search}${location.hash}`;

        return <Navigate to="/login" replace state={{ returnTo }} />;
    }

    if (instructorOnly) {
        if (viewerError) {
            return (
                <AuthErrorStatus title="We could not load your account">
                    <p>{viewerError}</p>
                    <a className="auth-secondary-link" href="/login">Return to login</a>
                </AuthErrorStatus>
            );
        }
        if (!viewer) return <AuthLoadingStatus />;
        if (viewer.role === "student") return <Navigate to={`/student/${viewer.userID}`} replace />;
    }

    return children;
}

export default ProtectedRoute;
