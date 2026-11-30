import CategoryBadge from "./CategoryBadge.jsx";

// One member's commits, paginated and tagged like the team commit log. There is no Author column because every
// row belongs to the same person.
function CommitTable({ rows, total, emptyMessage = "No commits found.", label = "Commits" }) {
    return (
        <div
            className="table-scroll"
            role="region"
            aria-label={label}
            tabIndex={total > 0 ? 0 : undefined}
        >
            <table className="categories-table commit-table member-commit-table">
                <thead>
                    <tr>
                        <th scope="col">Hash</th>
                        <th scope="col">Subject</th>
                        <th scope="col">Date</th>
                        <th scope="col">Categories from files</th>
                    </tr>
                </thead>
                <tbody>
                    {total === 0 ? (
                        <tr>
                            <td colSpan={4} className="table-empty">{emptyMessage}</td>
                        </tr>
                    ) : (
                        rows.map((commit) => (
                            <tr key={commit.commitHash}>
                                <td><code>{commit.commitHash.slice(0, 7)}</code></td>
                                <td className="commit-subject">{commit.commitSubject}</td>
                                <td>{new Date(commit.dateTime).toLocaleDateString()}</td>
                                <td className="commit-tags-cell">
                                    <div className="commit-tag-summary">
                                        {(commit.tags ?? []).map((tag) => (
                                            <CategoryBadge key={tag} category={tag} />
                                        ))}
                                        {(commit.tags ?? []).length === 0 && <span className="empty-category">None</span>}
                                    </div>
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
            </table>
        </div>
    );
}

export default CommitTable;
