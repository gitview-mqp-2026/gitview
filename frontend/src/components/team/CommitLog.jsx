import { CircleAlert, GitCommitHorizontal } from "lucide-react";
import CategoryBadge from "../CategoryBadge.jsx";
import CommitPager from "../CommitPager.jsx";

function CommitCategories({ tags }) {
    return (
        <div className="commit-tag-summary">
            {tags.map((tag) => (
                <CategoryBadge key={tag} category={tag} />
            ))}
            {tags.length === 0 && <span className="empty-category">None</span>}
        </div>
    );
}

function CommitLog({
    branch,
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
        <section className="significant-commits">
            <header className="section-heading">
                <div>
                    <h2>Commit log</h2>
                    {branch && <p>Branch: {branch}</p>}
                </div>
                {!loading && !error && <span className="status-badge">{total} total</span>}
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
                <>
                    <div className="table-scroll commit-table-view" tabIndex={total > 0 ? 0 : undefined}>
                        <table className="categories-table commit-table">
                            <thead>
                                <tr>
                                    <th scope="col">Hash</th>
                                    <th scope="col">Subject</th>
                                    <th scope="col">Author</th>
                                    <th scope="col">Date</th>
                                    <th scope="col">Categories from files</th>
                                </tr>
                            </thead>
                            <tbody>
                                {total === 0 ? (
                                    <tr>
                                        <td colSpan={5} className="table-empty">No commits found for this branch.</td>
                                    </tr>
                                ) : (
                                    visibleCommits.map((commit) => (
                                        <tr key={commit.commitHash}>
                                            <td><code>{commit.commitHash.slice(0, 7)}</code></td>
                                            <td className="commit-subject">{commit.commitSubject}</td>
                                            <td>{commit.author}</td>
                                            <td>
                                                <time dateTime={commit.dateTime}>
                                                    {new Date(commit.dateTime).toLocaleDateString()}
                                                </time>
                                            </td>
                                            <td className="commit-tags-cell">
                                                <CommitCategories tags={commit.tags ?? []} />
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {total === 0 ? (
                        <div className="commit-mobile-empty">No commits found for this branch.</div>
                    ) : (
                        <ol className="commit-mobile-list">
                            {visibleCommits.map((commit) => (
                                <li className="commit-mobile-card" key={commit.commitHash}>
                                    <div className="commit-mobile-meta">
                                        <code>{commit.commitHash.slice(0, 7)}</code>
                                        <time dateTime={commit.dateTime}>
                                            {new Date(commit.dateTime).toLocaleDateString()}
                                        </time>
                                    </div>
                                    <h3>{commit.commitSubject}</h3>
                                    <dl>
                                        <div>
                                            <dt>Author</dt>
                                            <dd>{commit.author}</dd>
                                        </div>
                                        <div>
                                            <dt>Categories</dt>
                                            <dd><CommitCategories tags={commit.tags ?? []} /></dd>
                                        </div>
                                    </dl>
                                </li>
                            ))}
                        </ol>
                    )}

                </>
            )}
            <CommitPager label="Commit log" page={page} pageCount={pageCount} firstShown={firstShown}
                lastShown={lastShown} loading={loading} total={total} setPage={setPage} />
        </section>
    );
}

export default CommitLog;
