import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { requestJson } from "../utils/requestJson.js";

// /team has no repo id, so send the user to the most recently analyzed repo (or Home if there are none).
function TeamIndex() {
    const [target, setTarget] = useState(null);

    useEffect(() => {
        const controller = new AbortController();
        requestJson("/repositories", { signal: controller.signal })
            .then((repos) => !controller.signal.aborted && setTarget(repos.length ? `/team/${repos[0].teamID}` : "/"))
            .catch(() => !controller.signal.aborted && setTarget("/"));
        return () => controller.abort();
    }, []);

    if (target) {
        return <Navigate to={target} replace />;
    }

    return (
        <main className="auth-status" aria-live="polite">
            <p>Loading...</p>
        </main>
    );
}

export default TeamIndex;
