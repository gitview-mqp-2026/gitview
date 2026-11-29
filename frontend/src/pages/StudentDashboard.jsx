import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AlertTriangle, Bell, CheckCircle2, CircleAlert, ExternalLink, GitCommitHorizontal, GitPullRequest, MessageSquare, Users } from "lucide-react";
import NavBar from "../components/NavBar.jsx";
import CommitTable from "../components/CommitTable.jsx";
import ContributionBadge, { contributionDescription } from "../components/ContributionBadge.jsx";
import { ContributionBreakdown } from "../components/MembersTab.jsx";
import "../App.css";

const date = (value) => (value ? new Date(value).toLocaleDateString() : "—");

function StudentDashboard() {
    const { userId } = useParams();
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        let cancelled = false;
        setData(null);
        setError(null);
        fetch(`/students/${userId}`)
            .then(async (response) => {
                const body = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
                return body;
            })
            .then((body) => !cancelled && setData(body))
            .catch((err) => !cancelled && setError(err.message));
        return () => {
            cancelled = true;
        };
    }, [userId]);

    const crumbs = [{ label: data?.course?.courseName ?? "My course" }];

    return (
        <>
            <NavBar crumbs={crumbs} />
            <main id="main-content" className="team-page">
                {error && (
                    <div className="section-state section-state-error" role="alert">
                        <CircleAlert size={20} aria-hidden="true" />
                        Could not load your page: {error}
                    </div>
                )}
                {!error && !data && <div className="section-state" role="status">Loading your page…</div>}
                {data && <StudentContent data={data} />}
            </main>
        </>
    );
}

function StudentContent({ data }) {
    const { course, team, me, commits, alerts, feedback } = data;
    const index = me.contribution?.index;

    const myStats = [
        { label: "My commits", value: me.commits, icon: GitCommitHorizontal },
        { label: "My PRs merged", value: me.prsMerged, icon: GitPullRequest },
        { label: "Lines added", value: `+${me.additions.toLocaleString()}` },
        { label: "Lines removed", value: `−${me.deletions.toLocaleString()}` },
        { label: "Last commit", value: date(me.lastCommitAt) },
    ];

    return (
        <>
            <section className="team-header student-header">
                <div className="team-heading">
                    <span className="section-kicker">Student view</span>
                    <div className="student-title-row">
                        <h1>{course?.courseName ?? "My course"}</h1>
                        <div className="student-fsi" title={contributionDescription(me.contribution)}>
                            <span>Fair-Share Index</span>
                            <strong>{index == null ? "—" : `${Math.round(index * 100)}%`}</strong>
                            {me.contribution && <ContributionBadge contribution={me.contribution} />}
                        </div>
                    </div>
                    <p className="repo-meta">
                        {course && <span>{course.courseTerm}</span>}
                        {course && <span aria-hidden="true">·</span>}
                        <a href={team.url} target="_blank" rel="noreferrer" className="repo-link">
                            {team.name}
                            <ExternalLink size={14} aria-hidden="true" />
                        </a>
                    </p>
                </div>
            </section>

            <section className="stats-overview" aria-label="My statistics">
                {myStats.map(({ label, value, icon: Icon }) => (
                    <article className="stat-card" key={label}>
                        <div className="stat-card-header">
                            <span>{label}</span>
                            {Icon && <Icon size={18} aria-hidden="true" />}
                        </div>
                        <strong>{value}</strong>
                    </article>
                ))}
            </section>

            <section className="two-columns">
                <article className="overview-card">
                    <header className="overview-card-header">
                        <div>
                            <h2><Bell size={19} aria-hidden="true" /> My alerts</h2>
                            <p>Activity that may need attention</p>
                        </div>
                        <span className="status-badge status-badge-warning">{alerts.length}</span>
                    </header>
                    <div className="overview-list">
                        {alerts.length === 0 && (
                            <div className="empty-state empty-state-success">
                                <CheckCircle2 size={18} aria-hidden="true" />
                                No active alerts
                            </div>
                        )}
                        {alerts.map((alert) => (
                            <div className="alert" key={alert.type}>
                                <span className="alert-icon" aria-hidden="true"><AlertTriangle size={17} /></span>
                                <span className="alert-copy"><span>{alert.message}</span></span>
                            </div>
                        ))}
                    </div>
                </article>

                <article className="overview-card">
                    <header className="overview-card-header">
                        <div>
                            <h2><Users size={19} aria-hidden="true" /> My team</h2>
                            <p>Totals for the whole team</p>
                        </div>
                        <span className="status-badge">{team.members} {team.members === 1 ? "member" : "members"}</span>
                    </header>
                    <dl className="member-stats">
                        <div><dt>Team commits</dt><dd>{team.commits}</dd></div>
                        <div><dt>PRs merged</dt><dd>{team.prsMerged}</dd></div>
                        <div><dt>Last activity</dt><dd>{date(team.lastCommitAt)}</dd></div>
                    </dl>
                </article>
            </section>

            {me.contribution && <ContributionBreakdown contribution={me.contribution} />}

            <section className="members-tab">
                <header className="section-heading">
                    <div>
                        <span className="section-kicker">From your instructor</span>
                        <h2><MessageSquare size={19} aria-hidden="true" /> Feedback</h2>
                    </div>
                    <span className="status-badge">{feedback.length}</span>
                </header>
                {feedback.length === 0 && <div className="section-state">No feedback yet.</div>}
                <div className="members-list">
                    {feedback.map((item) => (
                        <article className="overview-card" key={item.feedbackID}>
                            <p>{item.comment}</p>
                            <small>
                                {item.author ? `${item.author} on ` : "On "}
                                <code>{item.commitHash.slice(0, 7)}</code>
                                {item.commitSubject && ` — ${item.commitSubject}`}
                            </small>
                        </article>
                    ))}
                </div>
            </section>

            <section className="members-tab">
                <header className="section-heading">
                    <div>
                        <span className="section-kicker">Repository history</span>
                        <h2>My commits</h2>
                    </div>
                    <span className="status-badge">{commits.length}</span>
                </header>
                <CommitTable commits={commits} label="My commits" emptyMessage="You have no commits in this repository yet." />
            </section>
        </>
    );
}

export default StudentDashboard;
