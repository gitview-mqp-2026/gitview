import { useState } from "react";
import { Bell, CheckCircle2, ChevronRight } from "lucide-react";

const PRIORITY = { high: 3, medium: 2, low: 1 };
const PRIORITY_LABELS = { high: "High", medium: "Medium", low: "Low" };
const EVIDENCE_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function groupAlerts(alerts, archived) {
    const ordered = archived ? alerts : [...alerts].sort(
        (a, b) => (PRIORITY[b.severity] ?? 0) - (PRIORITY[a.severity] ?? 0),
    );
    const groups = new Map();
    for (const alert of ordered) {
        const group = groups.get(alert.studentID);
        if (group) group.push(alert);
        else groups.set(alert.studentID, [alert]);
    }
    return [...groups];
}

function TeamAlerts({ alerts, archivedAlerts, membersById, loading, error }) {
    const [archived, setArchived] = useState(false);
    const groups = loading || error ? [] : groupAlerts(archived ? archivedAlerts : alerts, archived);

    return (
        <article className="overview-card team-alerts">
            <header className="overview-card-header">
                <h2><Bell size={19} aria-hidden="true" /> Alerts</h2>
            </header>
            <div className="overview-list" aria-busy={loading}>
                {loading && [0, 1, 2].map((item) => (
                    <span className="skeleton list-skeleton" aria-hidden="true" key={item} />
                ))}
                {error && <span className="empty-state">Alerts are unavailable.</span>}
                {!loading && !error && (
                    <>
                        <div className="alert-view-switch" role="group" aria-label="Alert status">
                            <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)}>
                                Active <span>{alerts.length}</span>
                            </button>
                            <button type="button" aria-pressed={archived} onClick={() => setArchived(true)}>
                                Archived <span>{archivedAlerts.length}</span>
                            </button>
                        </div>
                        {groups.length === 0 && (
                            <div className={`empty-state${archived ? "" : " empty-state-success"}`}>
                                {!archived && <CheckCircle2 size={18} aria-hidden="true" />}
                                {archived ? "No archived alerts" : "No active alerts"}
                            </div>
                        )}
                        <div key={archived ? "archive" : "active"}>
                            {groups.map(([studentID, studentAlerts], index) => {
                                const member = membersById.get(studentID);
                                const priority = archived ? undefined : studentAlerts[0].severity;
                                return (
                                    <details className="alert-student" key={studentID} open={index === 0}>
                                        <summary>
                                            <ChevronRight size={16} aria-hidden="true" />
                                            <span className="alert-student-name">
                                                {member?.displayName ?? `Student ${studentID}`}
                                                {member?.qualifier && <small>{member.qualifier}</small>}
                                            </span>
                                            {priority && <span className="alert-priority" data-priority={priority}>
                                                {PRIORITY_LABELS[priority]}<span className="sr-only"> priority</span>
                                            </span>}
                                            <span className="alert-count">
                                                {studentAlerts.length}<span className="sr-only"> {studentAlerts.length === 1 ? "alert" : "alerts"}</span>
                                            </span>
                                        </summary>
                                        <ul className="alert-items">
                                            {studentAlerts.map((alert) => (
                                                <li key={alert.alertID ?? alert.type} data-priority={archived ? undefined : alert.severity}>
                                                    <span>
                                                        {alert.detail ?? alert.message}
                                                        {archived && alert.evidenceAt && (
                                                            <small>Evidence commit · <time dateTime={alert.evidenceAt}>
                                                                {EVIDENCE_DATE.format(new Date(alert.evidenceAt))}
                                                            </time></small>
                                                        )}
                                                    </span>
                                                    {!archived && alert.severity && <span className="alert-priority" data-priority={alert.severity}>
                                                        {PRIORITY_LABELS[alert.severity]}<span className="sr-only"> priority</span>
                                                    </span>}
                                                </li>
                                            ))}
                                        </ul>
                                    </details>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>
        </article>
    );
}

export default TeamAlerts;
