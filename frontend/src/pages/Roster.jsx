import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import NavBar from "../components/NavBar.jsx";
import PageMain from "../components/PageMain.jsx";
import ContributionBadge, { contributionDescription } from "../components/ContributionBadge.jsx";
import { rosterCrumbs } from "../utils/breadcrumbs.js";
import "../App.css";
import { requestJson } from "../utils/requestJson.js";
import { rebaseRosterEdits, rosterOperations, studentFields, studentLabel } from "../utils/rosterEdits.js";

const fields = { name: "Name", username: "GitHub username", email: "Email" };
const editorLabel = (student) => student.name && student.username
    ? `${student.name} (${student.username})`
    : studentLabel(student);

function Roster() {
    const { courseId } = useParams();
    return <CourseRoster key={courseId} courseId={courseId} />;
}

function CourseRoster({ courseId }) {
    const [course, setCourse] = useState(null);
    const [roster, setRoster] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // edit popup
    const [popup, setPopup] = useState(null); // team being edited
    const [drafts, setDrafts] = useState({}); // editable fields per student
    const [merges, setMerges] = useState({}); // pending merges
    const [removals, setRemovals] = useState({}); // pending removals (by userID)
    const [popupError, setPopupError] = useState(null);
    const [saving, setSaving] = useState(false);
    const [recovery, setRecovery] = useState(null);
    const [review, setReview] = useState([]);
    const [saveNotice, setSaveNotice] = useState(null);
    const dialog = useRef(null);
    const title = useRef(null);
    const editorTrigger = useRef(null);
    const rosterRequest = useRef(null);
    const lifetime = useRef(null);
    const isEditing = Boolean(popup);

    useLayoutEffect(() => {
        if (!isEditing) return;
        const modal = dialog.current;
        const trigger = editorTrigger.current;
        modal.showModal();
        return () => {
            modal.close();
            (trigger?.isConnected ? trigger : title.current)?.focus();
        };
    }, [isEditing]);

    // csv export/import
    const [importing, setImporting] = useState(false);
    const [csvMessage, setCsvMessage] = useState(null);
    const fileInput = useRef(null);

    const loadRoster = useCallback(async () => {
        rosterRequest.current?.abort();
        const controller = new AbortController();
        rosterRequest.current = controller;
        try {
            const rows = await requestJson(`/courses/${courseId}/roster`, { signal: controller.signal });
            if (controller.signal.aborted) return null;
            setRoster(rows);
            setError(null);
            return rows;
        } catch (err) {
            if (!controller.signal.aborted) setError(err.message);
            return null;
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    }, [courseId]);

    useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller;
        requestJson("/courses", { signal: controller.signal })
            .then((courses) => !controller.signal.aborted && setCourse(courses.find((row) => String(row.courseID) === courseId)))
            .catch(() => {});
        void loadRoster();
        return () => {
            controller.abort();
            rosterRequest.current?.abort();
        };
    }, [courseId, loadRoster]);

    function openTeamEditor(teamID, teamName, students, trigger) {
        editorTrigger.current = trigger;
        setDrafts(Object.fromEntries(students.map((student) => [student.userID, studentFields(student)])));
        setMerges({});
        setRemovals({});
        setPopupError(null);
        setReview([]);
        setRecovery(null);
        setSaveNotice(null);
        setPopup({ teamID, teamName, students });
    }

    function closePopup() {
        if (!saving) setPopup(null);
    }

    function setField(userID, field, value) {
        setDrafts((drafts) => ({ ...drafts, [userID]: { ...drafts[userID], [field]: value } }));
    }

    // userID is the student being merged away, keepID is the student being kept (or null to cancel the merge)
    function setMerge(userID, keepID) {
        setMerges((merges) => {
            const next = { ...merges };
            if (keepID) {
                next[userID] = Number(keepID);
            } else {
                delete next[userID];
            }
            return next;
        });
    }

    // marks a student to be removed on save (or undoes it)
    function toggleRemoval(userID) {
        setRemovals((removals) => {
            const next = { ...removals };
            if (next[userID]) {
                delete next[userID];
            } else {
                next[userID] = true;
            }
            return next;
        });
        setMerge(userID, null); // a removed student can't be merged
    }

    async function restorePending(pending) {
        const rows = await loadRoster();
        if (!rows) return;
        const students = rows.filter((student) => String(student.teamID || "unassigned") === popup.teamID);
        const restored = rebaseRosterEdits(students, pending);
        setPopup({ ...popup, students });
        setDrafts(restored.drafts);
        setMerges(restored.merges);
        setRemovals(restored.removals);
        setReview(restored.review);
        setRecovery(null);
    }

    async function save(event) {
        event.preventDefault();
        if (saving || recovery) return;
        const pending = rosterOperations(popup.students, drafts, merges, removals);
        const destructive = pending.filter((operation) => operation.kind !== "edit");
        if (destructive.length && !window.confirm(
            `Apply these roster changes?\n${destructive.map(({ kind, student, target }) =>
                kind === "merge" ? `Merge ${editorLabel(student)} into ${editorLabel(target)}.`
                    : `Permanently remove ${editorLabel(student)} and their commits, alerts, and feedback.`
            ).join("\n")}`
        )) return;

        const { signal } = lifetime.current;
        const base = `/courses/${courseId}/roster`;
        const completed = [];
        setSaving(true);
        setPopupError(null);
        setReview([]);
        try {
            while (pending.length && !signal.aborted) {
                const { kind, student, target, fields } = pending[0];
                const path = kind === "merge" ? `${base}/merge` : `${base}/${student.userID}`;
                const body = kind === "merge" ? { keepUserID: target.userID, mergeUserID: student.userID } : fields;
                await requestJson(path, {
                    method: kind === "merge" ? "POST" : kind === "remove" ? "DELETE" : "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: body && JSON.stringify(body),
                    signal,
                });
                pending.shift();
                const verb = kind === "edit" ? "Updated" : kind === "merge" ? "Merged" : "Removed";
                completed.push(`${verb} ${studentLabel(student)}`);
            }
            if (signal.aborted) return;
            setPopup(null);
            if (completed.length) setSaveNotice((previous) => [previous, ...completed].filter(Boolean).join(" · "));
            await loadRoster();
        } catch (err) {
            if (signal.aborted) return;
            setPopupError(`Save stopped at ${studentLabel(pending[0].student)}. ${err.message} Review the roster before saving again.`);
            if (completed.length) setSaveNotice((previous) => [previous, ...completed].filter(Boolean).join(" · "));
            setRecovery(pending);
            await restorePending(pending);
        } finally {
            if (!signal.aborted) setSaving(false);
        }
    }

    async function exportCsv() {
        setCsvMessage(null);
        const { signal } = lifetime.current;

        try {
            const response = await fetch(`/courses/${courseId}/roster/export`, { signal });
            if (!response.ok) {
                throw new Error("Failed to export the roster.");
            }

            const blob = await response.blob();
            if (signal.aborted) return;
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a"); // temporary link for the download
            link.href = url;
            link.download = `${course?.courseName ?? "course"}-roster.csv`; // default filename
            link.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            if (!signal.aborted) setCsvMessage({ error: true, text: err.message });
        }
    }

    async function importCsv(event) {
        const file = event.target.files[0];
        event.target.value = ""; // allows picking the same file again
        if (!file) return;

        setImporting(true);
        setCsvMessage(null);
        const { signal } = lifetime.current;

        try {
            const data = await requestJson(`/courses/${courseId}/roster/import`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ csv: await file.text() }),
                signal,
            });
            if (signal.aborted) return;

            setCsvMessage({
                error: false,
                text: `Imported: ${data.updated} updated, ${data.added} added, ${data.unchanged} unchanged.`
            });
            await loadRoster();
        } catch (err) {
            if (!signal.aborted) setCsvMessage({ error: true, text: err.message });
        } finally {
            if (!signal.aborted) setImporting(false);
        }
    }
    const sortedTeams = useMemo(() => {
        const groupedRoster = new Map();
        for (const student of roster) {
            const key = String(student.teamID || "unassigned");
            if (!groupedRoster.has(key)) groupedRoster.set(key, []);
            groupedRoster.get(key).push(student);
        }
        return [...groupedRoster].sort(([a], [b]) => {
            if (a === "unassigned") return 1;
            if (b === "unassigned") return -1;
            return a.localeCompare(b);
        });
    }, [roster]);

    const mergeTargets = new Set(Object.values(merges));

    return (
        <div>
            <NavBar crumbs={rosterCrumbs({ course, courseId })} />
            <PageMain className="page-shell roster-page">
                <div className="page-intro roster-header">
                    <div className="roster-header-info">
                        <h1 ref={title} tabIndex={-1}>{course ? `${course.courseName} roster` : "Course roster"}</h1>
                        <p>
                            {course && <>{course.courseTerm} · </>}
                            <span className="roster-count">
                                {roster.length} {roster.length === 1 ? "student" : "students"}
                            </span>
                        </p>
                    </div>

                    <div className="roster-csv">
                        <div className="roster-csv-actions">
                            <button type="button" className="repo-button" onClick={exportCsv} disabled={loading || !!error}>
                                Export CSV
                            </button>
                            <button
                                type="button"
                                className="repo-button"
                                onClick={() => fileInput.current.click()}
                                disabled={loading || !!error || importing}
                            >
                                {importing ? "Importing…" : "Import CSV"}
                            </button>
                            <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={importCsv} />
                        </div>
                        {csvMessage && (
                            <p className={csvMessage.error ? "repo-error" : "roster-csv-success"} role={csvMessage.error ? "alert" : "status"}>
                                {csvMessage.text}
                            </p>
                        )}
                    </div>
                </div>

                {loading && <p className="roster-count" role="status">Loading roster…</p>}
                {error && <p className="repo-error" role="alert">{error} <button type="button" onClick={loadRoster}>Retry</button></p>}
                {saveNotice && !popup && <p role="status">{saveNotice}</p>}
                {!loading && !error && roster.length === 0 && <p className="section-state">No students yet. Import a CSV to add students.</p>}

                {!loading && !error && (
                    <div className="roster-teams">
                        {sortedTeams.map(([teamID, students]) => {
                            const teamName =
                                teamID === "unassigned" ? "Unassigned Students" : students[0].teamName || `Team ${teamID}`;
                            return (
                                <section key={teamID} className="roster-team" aria-labelledby={`roster-team-${teamID}`}>
                                    <div className="roster-team-header">
                                        <h2 id={`roster-team-${teamID}`}>{teamName}</h2>
                                        <button
                                            type="button"
                                            className="repo-button"
                                            aria-label={`Edit ${teamName}`}
                                            onClick={(event) => openTeamEditor(teamID, teamName, students, event.currentTarget)}
                                        >
                                            Edit
                                        </button>
                                    </div>

                                    <table className="roster-table" role="table" aria-labelledby={`roster-team-${teamID}`}>
                                        <thead role="rowgroup">
                                            <tr role="row">
                                                <th scope="col" role="columnheader">Name</th>
                                                <th scope="col" role="columnheader">Contribution</th>
                                                <th scope="col" role="columnheader">GitHub Username</th>
                                                <th scope="col" role="columnheader">Role</th>
                                            </tr>
                                        </thead>
                                        <tbody role="rowgroup">
                                            {students.map((student) => (
                                                <tr key={student.userID} role="row">
                                                    <th scope="row" role="rowheader">{student.name || "Unknown"}</th>
                                                    <td role="cell">
                                                        <span className="roster-field-label" aria-hidden="true">Contribution</span>
                                                        {student.contribution && student.teamID ? (
                                                            <Link
                                                                to={`/team/${student.teamID}?tab=members&member=${student.userID}`}
                                                                className="fsi-link"
                                                                aria-label={`${student.name || "Unknown"}: ${contributionDescription(student.contribution)} Open their member details.`}
                                                            >
                                                                <ContributionBadge contribution={student.contribution} />
                                                            </Link>
                                                        ) : "—"}
                                                    </td>
                                                    <td role="cell">
                                                        <span className="roster-field-label" aria-hidden="true">GitHub Username</span>
                                                        <span>{student.username || "Unknown"}</span>
                                                    </td>
                                                    <td role="cell">
                                                        <span className="roster-field-label" aria-hidden="true">Role</span>
                                                        <span>{student.role}</span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </section>
                            );
                        })}
                    </div>
                )}
            </PageMain>

            {popup && (
                <dialog ref={dialog} className="roster-popup" aria-labelledby="roster-edit-heading" onCancel={(event) => {
                    event.preventDefault();
                    closePopup();
                }}>
                    <form onSubmit={save} className="roster-editor">
                        <h2 id="roster-edit-heading" tabIndex={-1} autoFocus>Edit {popup.teamName}</h2>

                        <div className="roster-popup-list">
                            {saveNotice && <p role="status">{saveNotice}</p>}
                            {popupError && <p className="repo-error" role="alert">{popupError}</p>}
                            {review.map((message, index) => <p key={index} role="status">{message}</p>)}
                            {recovery && !saving && (
                                <button type="button" onClick={async () => {
                                    setSaving(true);
                                    try { await restorePending(recovery); }
                                    finally { setSaving(false); }
                                }}>Retry loading roster</button>
                            )}
                            {popup.students.length === 0 && <p>No students remain on this team.</p>}
                            {popup.students.length > 0 && (
                                <table className="roster-edit-table">
                                    <thead>
                                        <tr>
                                            {Object.values(fields).map((field) => <th key={field} scope="col">{field}</th>)}
                                            <th scope="col">Merge into</th>
                                            <th scope="col">Remove</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {popup.students.map((student) => {
                                            const { userID } = student;
                                            const mergedInto = merges[userID];
                                            const removed = Boolean(removals[userID]);
                                            const label = editorLabel(student);
                                            return (
                                                <tr key={userID} className={mergedInto || removed ? "is-merged" : undefined}>
                                                    {Object.entries(fields).map(([key, field]) => (
                                                        <td key={key}>
                                                            {key === "name" && <strong className="roster-editor-student">{studentLabel(student)}</strong>}
                                                            <label>
                                                                <span className="roster-editor-field">{field}</span>
                                                                <input type={key === "email" ? "email" : "text"} value={drafts[userID][key]}
                                                                    aria-label={`${field} for ${label}`}
                                                                    required={key === "email" && Boolean(student.email)}
                                                                    disabled={saving || !!recovery || !!mergedInto || removed}
                                                                    onChange={(event) => setField(userID, key, event.target.value)} />
                                                            </label>
                                                        </td>
                                                    ))}
                                                    <td>
                                                        <label>
                                                            <span className="roster-editor-field">Merge into</span>
                                                            <select value={mergedInto ?? ""} aria-label={`Merge ${label} into`}
                                                                disabled={saving || !!recovery || mergeTargets.has(userID) || removed}
                                                                onChange={(event) => setMerge(userID, event.target.value)}>
                                                                <option value="">Don't merge</option>
                                                                {popup.students.filter((other) => other.userID !== userID && !merges[other.userID] && !removals[other.userID])
                                                                    .map((other) => <option key={other.userID} value={other.userID}>{editorLabel(other)}</option>)}
                                                            </select>
                                                        </label>
                                                    </td>
                                                    <td>
                                                        <button type="button" className={`roster-remove-button${removed ? " is-undo" : ""}`}
                                                            aria-label={removed ? `Undo removal of ${label}` : `Remove ${label}`}
                                                            disabled={saving || !!recovery || mergeTargets.has(userID)}
                                                            onClick={() => toggleRemoval(userID)}>
                                                            {removed ? "Undo" : "Remove"}
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                            {Object.keys(merges).length > 0 && (
                                <p className="roster-merge-note">Merging moves commits to the kept profile and deletes the duplicate.</p>
                            )}
                            {Object.keys(removals).length > 0 && (
                                <p className="roster-merge-note">Removal deletes commits, alerts, and feedback. Sync can re-add students whose commits are still in GitHub.</p>
                            )}
                        </div>

                        <div className="roster-popup-actions">
                            <button type="button" className="repo-button" onClick={closePopup} disabled={saving}>Cancel</button>
                            <button type="submit" className="repo-button" disabled={saving || !!recovery}>
                                {saving ? "Saving…" : "Save"}
                            </button>
                        </div>
                    </form>
                </dialog>
            )}
        </div>
    );
}

export default Roster;
