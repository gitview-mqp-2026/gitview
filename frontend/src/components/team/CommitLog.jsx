import { CircleAlert, GitCommitHorizontal } from "lucide-react";
import CommitPager from "../CommitPager.jsx";
import CommitTable from "../CommitTable.jsx";

function CommitLog({
    controls,
    total,
    error,
    firstShown,
    lastShown,
    loading,
    setPage,
    retry,
    page,
    pageCount,
    visibleCommits,
}) {
    return (
        <section className="significant-commits" aria-labelledby="commit-log-heading">
            <header className="commit-log-header">
                <div className="commit-log-title">
                    <h2 id="commit-log-heading">Commit log</h2>
                    {!loading && !error && <span>{total.toLocaleString()} total</span>}
                </div>
                {controls}
            </header>

            {loading && (
                <div className="section-state" role="status">
                    <GitCommitHorizontal size={20} aria-hidden="true" />
                    Loading commits…
                </div>
            )}
            {error && (
                <div className="section-state section-state-error" role="alert">
                    <CircleAlert size={20} aria-hidden="true" />
                    Could not load commits: {error}
                    <button type="button" onClick={retry}>Retry</button>
                </div>
            )}

            {!loading && !error && (
                <CommitTable rows={visibleCommits} total={total} label="Commit log"
                    emptyMessage="No commits found for this branch." showAuthor />
            )}
            <CommitPager label="Commit log" page={page} pageCount={pageCount} firstShown={firstShown}
                lastShown={lastShown} loading={loading} total={total} setPage={setPage} />
        </section>
    );
}

export default CommitLog;
