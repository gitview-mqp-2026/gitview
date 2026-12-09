import { useRef, useState } from "react";
import { Bell, CheckCircle2, ChevronRight, Settings } from "lucide-react";
import { requestJson } from "../../utils/requestJson.js";

const PRIORITY = { high: 3, medium: 2, low: 1 };
const PRIORITY_LABELS = { high: "High", medium: "Medium", low: "Low" };
const EVIDENCE_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SLIDER_MAX_DAYS = 30;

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

function TeamAlerts({ alerts, archivedAlerts, membersById, loading, error, courseId, settings, onSettingsSaved }) {
    const [archived, setArchived] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState(null);
    const [saved, setSaved] = useState(false);
    const [draft, setDraft] = useState(null);
    const settingsDialog = useRef(null);
    const groups = loading || error ? [] : groupAlerts(archived ? archivedAlerts : alerts, archived);
    const timeZone = settings?.deadlineTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
    const days = draft?.inactivityDays ?? settings?.inactivityDays;
    const daysLabel = `${days} ${days === 1 ? "day" : "days"}`;

    function openSettings() {
        setDraft(settings);
        setSaveError(null);
        settingsDialog.current.showModal();
    }

    async function saveSettings(event) {
        event.preventDefault();
        const nextSettings = { ...draft, deadlineTimeZone: timeZone };
        setSaving(true);
        setSaveError(null);
        setSaved(false);
        try {
            await requestJson(`/courses/${courseId}/alert-settings`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(nextSettings),
            });
            setSaved(true);
            settingsDialog.current?.close();
            onSettingsSaved(nextSettings);
        } catch (err) {
            setSaveError(err.message);
        } finally {
            setSaving(false);
        }
    }

    return (
        <article className="overview-card team-alerts">
            <header className="overview-card-header">
                <h2><Bell size={19} aria-hidden="true" /> Alerts</h2>
                {courseId && settings && !error && (
                    <button
                        type="button"
                        className="alert-settings-toggle"
                        aria-haspopup="dialog"
                        aria-controls="alert-settings"
                        onClick={openSettings}
                    >
                        <Settings size={16} aria-hidden="true" /> Alert settings
                    </button>
                )}
            </header>
            <div className="overview-list" aria-busy={loading}>
                {saved && <p className="alert-settings-status" role="status">Alert settings saved.</p>}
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
            {courseId && settings && (
                <dialog
                    id="alert-settings"
                    ref={settingsDialog}
                    className="alert-settings-dialog"
                    aria-labelledby="alert-settings-heading"
                    aria-describedby="alert-settings-scope"
                    onCancel={(event) => { if (saving) event.preventDefault(); }}
                >
                    <form className="alert-settings-form" onSubmit={saveSettings}>
                        <header>
                            <h2 id="alert-settings-heading">Alert settings</h2>
                            <p id="alert-settings-scope">Applies to every team in this course.</p>
                        </header>
                        <fieldset disabled={saving}>
                            <label>
                                <span className="alert-settings-slider-label">
                                    Days without a commit <span aria-hidden="true">{daysLabel}</span>
                                </span>
                                <input name="inactivityDays" type="range" min="1"
                                    max={Math.max(SLIDER_MAX_DAYS, settings.inactivityDays)} step="1"
                                    value={days} aria-valuetext={daysLabel}
                                    onChange={(event) => {
                                        const inactivityDays = event.target.valueAsNumber;
                                        setDraft((current) => ({ ...current, inactivityDays }));
                                    }} />
                            </label>
                            <label>
                                Batch commit deadline weekday
                                <select name="deadlineWeekday" aria-describedby="alert-deadline-hint"
                                    value={draft?.deadlineWeekday ?? settings.deadlineWeekday}
                                    onChange={(event) => {
                                        const deadlineWeekday = Number(event.target.value);
                                        setDraft((current) => ({ ...current, deadlineWeekday }));
                                    }}>
                                    {WEEKDAYS.map((weekday, index) => (
                                        <option key={weekday} value={index + 1}>{weekday}</option>
                                    ))}
                                </select>
                            </label>
                            <p id="alert-deadline-hint">
                                Repeats weekly in {timeZone}.
                            </p>
                        </fieldset>
                        {saveError && <p className="dashboard-state-error" role="alert">{saveError}</p>}
                        <div className="alert-settings-actions">
                            <button type="button" disabled={saving} onClick={() => settingsDialog.current.close()}>Cancel</button>
                            <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save settings"}</button>
                        </div>
                    </form>
                </dialog>
            )}
        </article>
    );
}

export default TeamAlerts;
