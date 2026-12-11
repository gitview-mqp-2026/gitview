import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, CircleAlert, Users } from "lucide-react";
import CommitTable from "./CommitTable.jsx";
import CommitPager from "./CommitPager.jsx";
import ContributionBadge, { contributionDescription } from "./ContributionBadge.jsx";
import { useCommitPage } from "../utils/useCommitPage.js";

export function initials(name) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "?";
}

const percent = (value) => `${Number(value.toFixed(1))}%`;

// Why a member scored what they did: each category's weight, their share of the team's work in it, and the
// resulting index. Categories nobody worked in are listed as excluded; the rest carry rescaled weights. This is
// the narrow left column of an expanded card, so the table is compact and the explanation is kept short.
function ContributionBreakdown({ contribution }) {
    const rows = contribution.categories;
    const scored = rows.some((row) => row.included);
    const note = !scored || contribution.level === "gray"
        ? contributionDescription(contribution)
        : "1.00 is an equal share. Category scores are capped at 1.25.";

    return (
        <section className="member-breakdown" aria-label="Contribution by category">
            <header className="member-pane-heading">
                <div>
                    <h3>Contribution by category</h3>
                </div>
            </header>
            {scored && (
                <div className="table-scroll">
                    <table className="categories-table member-breakdown-table">
                        <thead>
                            <tr>
                                <th scope="col">Category</th>
                                <th scope="col">Weight</th>
                                <th scope="col">Share</th>
                                <th scope="col">Index</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => row.included ? (
                                <tr key={row.category}>
                                    <th scope="row">{row.category}</th>
                                    <td>{percent(row.effectiveWeight)}</td>
                                    <td>{percent(row.share * 100)}</td>
                                    <td>{row.index.toFixed(2)}</td>
                                </tr>
                            ) : (
                                <tr key={row.category} className="is-excluded">
                                    <th scope="row">{row.category}</th>
                                    <td colSpan={3}>{row.weight === 0 ? "Weight set to 0" : "No team activity"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <p className="member-pane-note">{note}</p>
        </section>
    );
}

function MemberCard({ teamId, member, expanded, onToggle, commitsVersion, repoUrl }) {
    const commits = useCommitPage({ teamId, studentId: member.userID, revision: commitsVersion, enabled: expanded });
    const { error, loading, total, mergeTotal, retry } = commits;
    const panelId = `member-detail-${member.userID}`;
    const Chevron = expanded ? ChevronUp : ChevronDown;
    return (
        <article className={`overview-card member-card${expanded ? " is-expanded" : ""}`}>
            <button
                type="button"
                className="member-card-header"
                aria-expanded={expanded}
                aria-controls={expanded ? panelId : undefined}
                onClick={onToggle}
            >
                <span className="member-avatar" aria-hidden="true">{initials(member.name)}</span>
                <span className="member-identity">
                    <strong>{member.name}</strong>
                    {member.username && <span className="member-username">@{member.username}</span>}
                </span>
                <ContributionBadge contribution={member.contribution} />
                <Chevron className="member-chevron" size={18} aria-hidden="true" />
            </button>

            <dl className="member-stats">
                <div><dt>Commits</dt><dd>{member.commits.toLocaleString()}</dd></div>
                <div><dt>PRs merged</dt><dd>{member.prsMerged.toLocaleString()}</dd></div>
                <div>
                    <dt>Fair-Share Index</dt>
                    <dd title={contributionDescription(member.contribution)}>
                        {member.contribution?.index == null ? "—" : `${Math.round(member.contribution.index * 100)}%`}
                    </dd>
                </div>
                <div><dt>Lines added</dt><dd>+{member.additions.toLocaleString()}</dd></div>
                <div><dt>Lines removed</dt><dd>−{member.deletions.toLocaleString()}</dd></div>
                <div>
                    <dt>Last commit</dt>
                    <dd>{member.lastCommitAt ? new Date(member.lastCommitAt).toLocaleDateString() : "—"}</dd>
                </div>
            </dl>

            {expanded && (
                <div id={panelId} className={`member-detail${member.contribution ? "" : " is-single"}`}>
                    {member.contribution && <ContributionBreakdown contribution={member.contribution} />}

                    <section className="member-commits" aria-label={`${member.name}'s commits`}>
                        <header className="member-pane-heading">
                            <div>
                                <h3>Commits</h3>
                            </div>
                            {!error && !loading && (
                                <span
                                    className="status-badge"
                                    title="Merge commits are listed here but not counted in the Commits stat above."
                                >
                                    {mergeTotal > 0
                                        ? `${total - mergeTotal} commits · ${mergeTotal} ${mergeTotal === 1 ? "merge" : "merges"}`
                                        : `${total} commits`}
                                </span>
                            )}
                        </header>
                        {error && (
                            <div className="section-state section-state-error" role="alert">
                                <CircleAlert size={20} aria-hidden="true" />
                                Could not load commits: {error}
                                <button type="button" onClick={retry}>Retry</button>
                            </div>
                        )}
                        {!error && loading && (
                            <div className="section-state" role="status">Loading commits…</div>
                        )}
                        {!error && !loading && (
                            <CommitTable
                                rows={commits.rows}
                                total={total}
                                label={`${member.name}'s commits`}
                                repoUrl={repoUrl}
                                emptyMessage="This member has no commits in this repository."
                            />
                        )}
                        <CommitPager {...commits} label={`${member.name}'s commits`} />
                    </section>
                </div>
            )}
        </article>
    );
}

// Members and the open card are owned by the parent, so the Overview tab can link straight to one member.
// commitsVersion changes when file labels change, so open commit lists refetch their tags.
function MembersTab({ teamId, members, loading, error, expandedId, onExpandedChange, commitsVersion, repoUrl }) {
    const openCard = useRef(null);
    useEffect(() => {
        const card = openCard.current;
        if (!card || document.activeElement?.closest("dialog[open]")) return;
        const header = card.querySelector(".member-card-header");
        if (document.activeElement !== header) header.focus({ preventScroll: true });
        header.scrollIntoView({ block: "nearest", behavior: "instant" });
    }, [expandedId, members]);

    if (error) {
        return (
            <div className="section-state section-state-error" role="alert">
                <CircleAlert size={20} aria-hidden="true" />
                Could not load members: {error}
            </div>
        );
    }
    if (loading || !members) {
        return (
            <div className="section-state" role="status">
                <Users size={20} aria-hidden="true" />
                Loading members…
            </div>
        );
    }
    if (members.length === 0) {
        return <div className="section-state">No members found for this repository.</div>;
    }

    return (
        <section className="members-tab">
            <header className="section-heading">
                <h2>Members</h2>
                <span className="status-badge">{members.length}</span>
            </header>

            <div className="members-list">
                {members.map((member) => (
                    <div key={member.userID} ref={expandedId === member.userID ? openCard : null}>
                        <MemberCard
                            teamId={teamId}
                            member={member}
                            expanded={expandedId === member.userID}
                            onToggle={() => onExpandedChange(expandedId === member.userID ? null : member.userID)}
                            commitsVersion={commitsVersion}
                            repoUrl={repoUrl}
                        />
                    </div>
                ))}
            </div>
        </section>
    );
}

export default MembersTab;
