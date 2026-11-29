import { useEffect, useState } from "react";
import "../App.css";
import { Link } from "react-router-dom";

import NavBar from "../components/NavBar.jsx";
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

            <main className="courses">
                <div className="add-course">
                    <h1>Courses</h1>
                    <button onClick={() => setShowAddCourseForm(true)}>
                        Add Course
                    </button>
                </div>

                {notice && <p role="status">{notice}</p>}
                {!result && <p role="status">Loading courses…</p>}
                {result?.error && (
                    <div>
                        <p className="repo-error" role="alert">Could not load courses. {result.error}</p>
                        <button type="button" onClick={reload}>Retry</button>
                    </div>
                )}
                {result?.courses?.length === 0 && <p>No courses yet. Add a course to get started.</p>}

                <div className="course-list">
                    {result?.courses?.map((course) => (
                        <Link
                            className="course-widget"
                            key={course.courseID}
                            to={`/course/${course.courseID}`}
                        >
                            <h2>{course.courseName}</h2>
                            <p>{course.courseTerm}</p>
                            {course.githubOrg && <p>{course.githubOrg}</p>}
                            <p>{course.repoCount} {course.repoCount === 1 ? "team" : "teams"}</p>
                        </Link>
                    ))}
                </div>

                {showAddCourseForm && (
                    <AddCourseForm  
                        onClose={() => setShowAddCourseForm(false)}
                        onAddCourse={handleAddCourse}
                    />
                )}
            </main>
        </div>
    );
}

export default InstructorDashboard;
