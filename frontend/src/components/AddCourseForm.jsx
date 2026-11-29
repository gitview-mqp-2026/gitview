import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import "./AddCourseForm.css";
import { requestJson } from "../utils/requestJson.js";

async function post(path, body) {
    return requestJson(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    });
}

function AddCourseForm({ onClose, onAddCourse }) {
    const [courseName, setCourseName] = useState("");
    const [courseTerm, setCourseTerm] = useState("");
    const [githubOrg, setGithubOrg] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    const [installUrl, setInstallUrl] = useState(null);
    const dialog = useRef(null);

    useLayoutEffect(() => {
        const modal = dialog.current;
        const trigger = document.activeElement;
        modal.showModal();
        return () => {
            modal.close();
            trigger?.focus();
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        requestJson("/github-app", { signal: controller.signal })
            .then((data) => setInstallUrl(data.installUrl ?? null))
            .catch(() => {});
        return () => controller.abort();
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSaving(true);
        setError(null);

        try {
            const course = await post("/courses", { courseName, courseTerm, githubOrg });

            // The course is saved; linking its repositories can still fail (e.g. the App isn't installed yet).
            let note = null;
            try {
                await post(`/courses/${course.courseID}/sync`);
                await post(`/courses/${course.courseID}/ingest`);
            } catch (err) {
                note = `${course.courseName} was saved, but its repositories could not be loaded: ${err.message}`;
            }

            onAddCourse(course, note);
        } catch (err) {
            setError(err.message);
            setSaving(false);
        }
    }

    return (
        <dialog ref={dialog} className="add-course-popup" aria-labelledby="add-course-heading" onCancel={(event) => {
            event.preventDefault();
            if (!saving) onClose();
        }}>
                <div className="popup-header">
                    <h2 id="add-course-heading">Add Course</h2>
                    <button type="button" aria-label="Close add course form" onClick={onClose} disabled={saving}>
                        <X size={20} />
                    </button>
                </div>
            
                <form onSubmit={handleSubmit}>
                    <div>
                        <label htmlFor="courseName">
                            Course Name:
                        </label>
                        <input
                            type="text"
                            id="courseName"
                            autoFocus
                            value={courseName}
                            onChange={(e) => setCourseName(e.target.value)}
                            placeholder="e.g. CS 3733 Software Engineering"
                            required
                        />

                        <label htmlFor="courseTerm">
                            Course Term:
                        </label>
                        <input
                            type="text"
                            id="courseTerm"
                            value={courseTerm}
                            onChange={(e) => setCourseTerm(e.target.value)}
                            placeholder="e.g. C Term 2026"
                            required
                        />
                    </div>

                    <div>
                        <h3>Authorize GitHub Organization</h3>

                        {installUrl && (
                            <p>
                                <strong>Step 1:</strong>{" "}
                                <a href={installUrl} target="_blank" rel="noreferrer">Install the GitView GitHub App</a>{" "}
                                on your organization and choose which repositories it can read.
                            </p>
                        )}

                        <label htmlFor="githubOrg">
                            {installUrl && <strong>Step 2: </strong>}
                            Enter the name of the organization you installed it on:
                        </label>
                        <input
                            type="text"
                            id="githubOrg"
                            value={githubOrg}
                            onChange={(e) => setGithubOrg(e.target.value)}
                            placeholder="e.g. WPI-CS3733-2026C"
                            required
                        />
                    </div>

                    {error && <p role="alert">{error}</p>}

                    <div className="popup-actions">
                        <button type="button" onClick={onClose} disabled={saving}>
                            Cancel
                        </button>
                        <button type="submit" disabled={saving}>
                            {saving ? "Adding..." : "Add Course"}
                        </button>
                    </div>
                </form>
        </dialog>
    );
}

export default AddCourseForm;
