import { ExternalLink } from "lucide-react";
import CategoryBadge from "./CategoryBadge.jsx";
import { commitUrl } from "../utils/commitUrl.js";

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

// The short hash links to the commit on GitHub; without a linkable repository it stays plain text.
function CommitHash({ repoUrl, commitHash }) {
    const short = commitHash.slice(0, 7);
    const href = commitUrl(repoUrl, commitHash);
    if (!href) return <code>{short}</code>;
    return (
        <a className="commit-link" href={href} target="_blank" rel="noreferrer"
            aria-label={`View commit ${short} on GitHub (opens in a new tab)`}>
            <code>{short}</code>
            <ExternalLink size={12} aria-hidden="true" />
        </a>
    );
}

// Clicking the subject opens the same page. The hash link next to it is the one keyboard and screen reader users get.
function CommitSubject({ repoUrl, commit }) {
    const href = commitUrl(repoUrl, commit.commitHash);
    if (!href) return commit.commitSubject;
    return (
        <a className="commit-subject-link" href={href} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true">
            {commit.commitSubject}
        </a>
    );
}

function CommitTable({ rows, total, emptyMessage, label, repoUrl, showAuthor = false }) {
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
                                <td className="commit-subject"><CommitSubject repoUrl={repoUrl} commit={commit} /></td>
                                {showAuthor && <td>{commit.author}</td>}
                                <td><CommitDate dateTime={commit.dateTime} /></td>
                                <td><CommitHash repoUrl={repoUrl} commitHash={commit.commitHash} /></td>
                                <td className="commit-tags-cell"><CommitCategories tags={commit.tags ?? []} /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <ol className="commit-mobile-list" aria-label={label} role="list">
                {rows.map((commit) => (
                    <li className="commit-mobile-row" key={commit.commitHash}>
                        <p className="commit-mobile-subject"><CommitSubject repoUrl={repoUrl} commit={commit} /></p>
                        <div className="commit-mobile-meta">
                            {showAuthor && <span><span className="sr-only">Author </span>{commit.author}</span>}
                            <CommitDate dateTime={commit.dateTime} />
                            <CommitHash repoUrl={repoUrl} commitHash={commit.commitHash} />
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
