import CategoryBadge from "./CategoryBadge.jsx";

function CommitCategories({ tags }) {
    return (
        <div className="commit-tag-summary">
            {tags.map((tag) => <CategoryBadge key={tag} category={tag} />)}
            {tags.length === 0 && <span className="empty-category">None</span>}
        </div>
    );
}

function CommitDate({ dateTime }) {
    return <time dateTime={dateTime}>{new Date(dateTime).toLocaleDateString()}</time>;
}

function CommitTable({ rows, total, emptyMessage, label, showAuthor = false }) {
    if (total === 0) return <p className="commit-empty">{emptyMessage}</p>;

    return (
        <div className="commit-history">
            <div className="table-scroll commit-table-view" role="region" aria-label={label} tabIndex={0}>
                <table className="categories-table commit-table">
                    <thead>
                        <tr>
                            <th scope="col">Subject</th>
                            {showAuthor && <th scope="col">Author</th>}
                            <th scope="col">Date</th>
                            <th scope="col">Hash</th>
                            <th scope="col">Categories from files</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((commit) => (
                            <tr key={commit.commitHash}>
                                <td className="commit-subject">{commit.commitSubject}</td>
                                {showAuthor && <td>{commit.author}</td>}
                                <td><CommitDate dateTime={commit.dateTime} /></td>
                                <td><code>{commit.commitHash.slice(0, 7)}</code></td>
                                <td className="commit-tags-cell"><CommitCategories tags={commit.tags ?? []} /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <ol className="commit-mobile-list" aria-label={label} role="list">
                {rows.map((commit) => (
                    <li className="commit-mobile-row" key={commit.commitHash}>
                        <p className="commit-mobile-subject">{commit.commitSubject}</p>
                        <div className="commit-mobile-meta">
                            {showAuthor && <span><span className="sr-only">Author </span>{commit.author}</span>}
                            <CommitDate dateTime={commit.dateTime} />
                            <code>{commit.commitHash.slice(0, 7)}</code>
                        </div>
                        <dl className="commit-mobile-categories">
                            <dt>File categories</dt>
                            <dd><CommitCategories tags={commit.tags ?? []} /></dd>
                        </dl>
                    </li>
                ))}
            </ol>
        </div>
    );
}

export default CommitTable;
