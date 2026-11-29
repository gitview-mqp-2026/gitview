import { useEffect, useState } from "react";
import { requestJson } from "./requestJson.js";

const PAGE_SIZE = 10;

export function useCommitPage({ teamId, branch, studentId, revision, enabled = true }) {
    const scope = JSON.stringify([teamId, branch, studentId]);
    const [selection, setSelection] = useState({ scope, page: 1 });
    const [result, setResult] = useState(null);
    const [retryCount, setRetryCount] = useState(0);
    if (selection.scope !== scope) setSelection({ scope, page: 1 });
    const page = selection.scope === scope ? selection.page : 1;
    const key = JSON.stringify([scope, page, revision, retryCount]);

    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        const params = new URLSearchParams({ teamId, page });
        if (branch) params.set("branch", branch);
        if (studentId) params.set("studentId", studentId);
        requestJson(`/commits?${params}`, { signal: controller.signal })
            .then((data) => {
                if (controller.signal.aborted) return;
                const lastPage = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
                if (page > lastPage) setSelection({ scope, page: lastPage });
                else setResult({ key, scope, data });
            })
            .catch((error) => !controller.signal.aborted && setResult((previous) => ({
                key, scope, error: error.message, data: previous?.scope === scope ? previous.data : undefined,
            })));
        return () => controller.abort();
    }, [branch, enabled, key, page, scope, studentId, teamId]);

    const current = result?.key === key ? result : null;
    const { total = 0, mergeTotal = 0 } = result?.scope === scope ? result.data ?? {} : {};
    return {
        rows: current?.data?.rows ?? [], total, mergeTotal, page,
        pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
        firstShown: total ? (page - 1) * PAGE_SIZE + 1 : 0,
        lastShown: Math.min(page * PAGE_SIZE, total),
        error: current?.error,
        loading: !current,
        setPage: (next) => setSelection({ scope, page: next }),
        retry: () => setRetryCount((current) => current + 1),
    };
}
