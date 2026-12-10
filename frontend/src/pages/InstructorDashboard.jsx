import { useEffect, useState } from "react";
import "../App.css";
import { Link } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";

import NavBar from "../components/NavBar.jsx";
import PageMain from "../components/PageMain.jsx";
import AddCourseForm from "../components/AddCourseForm.jsx";
import { requestJson } from "../utils/requestJson.js";

function InstructorDashboard() {
    const [notice, setNotice] = useState(null);
    const [showAddCourseForm, setShowAddCourseForm] = useState(false);
    const [result, setResult] = useState(null);
    const [revision, setRevision] = useState(0);
    const reload = () => {
        setResult(null);
        setRevision((current) => current + 1);
    };

    useEffect(() => {
        const controller = new AbortController();
        requestJson("/courses", { signal: controller.signal })
            .then((courses) => !controller.signal.aborted && setResult({ courses }))
            .catch((error) => !controller.signal.aborted && setResult({ error: error.message }));
        return () => controller.abort();
    }, [revision]);

    const handleAddCourse = (_course, note) => {
        setNotice(note);
        setShowAddCourseForm(false);
        reload();
    };

    return (
        <div>
            <NavBar />

            <PageMain className="page-shell courses">
                <div className="page-intro add-course">
                    <h1>Courses</h1>
                    <button type="button" onClick={() => setShowAddCourseForm(true)}>
                        <Plus size={16} aria-hidden="true" /> Add Course
                    </button>
                </div>

                {notice && <p className="section-state" role="status">{notice}</p>}
                {!result && <p className="section-state" role="status">Loading courses…</p>}
                {result?.error && (
                    <div className="section-state section-state-error">
                        <p className="repo-error" role="alert">Could not load courses. {result.error}</p>
                        <button type="button" onClick={reload}>Retry</button>
                    </div>
                )}
                {result?.courses?.length === 0 && <p className="section-state">No courses yet. Add a course to connect its team repositories.</p>}

                {result?.courses?.length > 0 && (
                    <div className="directory">
                        <div className="directory-columns course-columns" aria-hidden="true">
                            <span>Course</span><span>Term</span><span>Teams</span>
                        </div>
                        <ul className="directory-list" aria-label="Courses" role="list">
                            {result.courses.map((course) => (
                                <li key={course.courseID}>
                                    <Link className="directory-row course-columns" to={`/course/${course.courseID}`}>
                                        <div className="directory-identity">
                                            <h2>{course.courseName}</h2>
                                            {course.githubOrg && <code>{course.githubOrg}</code>}
                                        </div>
                                        <span className="directory-meta">{course.courseTerm}</span>
                                        <span className="directory-count">
                                            {course.repoCount.toLocaleString()} {course.repoCount === 1 ? "team" : "teams"}
                                        </span>
                                        <ChevronRight size={16} aria-hidden="true" />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {showAddCourseForm && (
                    <AddCourseForm  
                        onClose={() => setShowAddCourseForm(false)}
                        onAddCourse={handleAddCourse}
                    />
                )}
            </PageMain>
        </div>
    );
}

export default InstructorDashboard;
