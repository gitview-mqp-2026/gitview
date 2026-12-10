import { CircleAlert } from "lucide-react";
import TeamAlerts from "./TeamAlerts.jsx";
import { withMemberQualifiers } from "../../utils/teamMembers.js";

const OVERVIEW_MEMBER_LIMIT = 5;

function TeamOverview({ error, loading, stats, members, membersError, onShowMember, onAlertSettingsSaved, activityNotice }) {
    // People who share a display name get a "Member <id>" qualifier. `members` below is the /members list with
    // commit counts; both are keyed by the same student id, so the qualifiers apply to it as well as to alerts.
    const qualifiedMembers = withMemberQualifiers(stats?.teamMembers ?? []);
    const membersById = new Map(qualifiedMembers.map((member) => [member.userID, member]));
    const metrics = [
        { label: "Commits", value: stats?.commits },
        { label: "PRs merged", value: stats?.prsMerged },
        { label: "Active alerts", value: stats?.alerts.length },
    ];

    return (
        <>
            {error && (
                <div className="dashboard-state dashboard-state-error" role="alert">
                    <CircleAlert size={18} aria-hidden="true" />
                    <span>Could not load repository summary: {error}</span>
                </div>
            )}

            <section aria-labelledby="team-summary-heading">
                <h2 className="team-summary-heading" id="team-summary-heading">
                    Repository summary <span>· All branches</span>
                </h2>
                {activityNotice}
                <dl className="stats-overview" aria-busy={loading}>
                    {metrics.map(({ label, value }) => (
                        <div className="team-stat" key={label}>
                            <dt>{label}</dt>
                            <dd>
                                {loading ? <span className="skeleton stat-skeleton" aria-hidden="true" />
                                    : error || !stats ? "—" : value.toLocaleString()}
                            </dd>
                        </div>
                    ))}
                </dl>
            </section>

            <section className="two-columns">
                <TeamAlerts
                    key={stats?.teamID}
                    alerts={stats?.alerts ?? []}
                    archivedAlerts={stats?.archivedAlerts ?? []}
                    membersById={membersById}
                    loading={loading}
                    error={error}
                    courseId={stats?.courseID}
                    settings={stats?.alertSettings}
                    onSettingsSaved={onAlertSettingsSaved}
                />

                <article className="overview-card team-member-preview">
                    <header className="overview-card-header">
                        <h2>Members</h2>
                        {!loading && !error && (
                            <span className="status-badge">{stats?.teamMembers.length ?? 0}</span>
                        )}
                    </header>
                    <div className="overview-list" aria-busy={loading || (!members && !membersError)}>
                        {loading && [0, 1, 2].map((item) => (
                            <span className="skeleton list-skeleton" aria-hidden="true" key={item} />
                        ))}
                        {error && <span className="empty-state">Members are unavailable.</span>}
                        {!loading && !error && membersError && (
                            <span className="empty-state" role="alert">Could not load members.</span>
                        )}
                        {!loading && !error && !membersError && !members && (
                            <span className="empty-state">Loading members…</span>
                        )}
                        {!loading && !error && members?.length === 0 && (
                            <div className="empty-state">No members assigned</div>
                        )}
                        {!loading && !error && (members ?? []).slice(0, OVERVIEW_MEMBER_LIMIT).map((member) => (
                            <button type="button" className="member member-link" key={member.userID}
                                onClick={() => onShowMember(member.userID)}>
                                <span className="member-avatar" aria-hidden="true">
                                    {member.name.trim().charAt(0).toUpperCase() || "?"}
                                </span>
                                <span className="member-copy">
                                    <span>{member.name}</span>
                                    {membersById.get(member.userID)?.qualifier && (
                                        <small>{membersById.get(member.userID).qualifier}</small>
                                    )}
                                </span>
                                <span className="member-quick-stats">
                                    {member.commits.toLocaleString()} {member.commits === 1 ? "commit" : "commits"} · {member.prsMerged.toLocaleString()} {member.prsMerged === 1 ? "PR" : "PRs"}
                                </span>
                            </button>
                        ))}
                        <button type="button" className="member-link member-view-all" onClick={() => onShowMember(null)}>
                            {members?.length > OVERVIEW_MEMBER_LIMIT ? `View all ${members.length} members` : "View members"}
                        </button>
                    </div>
                </article>
                <button type="button" className="team-view-members" onClick={() => onShowMember(null)}>
                    View members
                </button>
            </section>
        </>
    );
}

export default TeamOverview;
