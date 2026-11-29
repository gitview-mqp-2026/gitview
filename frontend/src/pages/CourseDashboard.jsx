import { useEffect, useRef, useState } from "react";
import "../App.css";
import { Link, useNavigate, useParams } from "react-router-dom";
import NavBar from "../components/NavBar.jsx";
import { courseCrumbs } from "../utils/breadcrumbs.js";
import { pollIngest } from "../utils/pollIngest.js";
import { requestJson } from "../utils/requestJson.js";
import ContributionWeightsPanel from "../components/ContributionWeightsPanel.jsx";

function CourseDashboard() {
    const { courseId } = useParams();
    return <CourseContent key={courseId} courseId={courseId} />;
}

function CourseContent({ courseId }) {
    const navigate = useNavigate();
    const [url, setUrl] = useState("");
    const [analyzing, setAnalyzing] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState(null);
    const [analysisError, setAnalysisError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [courseResult, setCourseResult] = useState(null);
    const [courseRevision, setCourseRevision] = useState(0);
    const [repoResult, setRepoResult] = useState(null);
    const [repoRevision, setRepoRevision] = useState(0);
    const [job, setJob] = useState(null);
    const [statusError, setStatusError] = useState(false);
    const [pollRevision, setPollRevision] = useState(0);
    const previousJob = useRef(null);
    const actions = useRef(null);
    const ingestUrl = `/courses/${courseId}/ingest`;

    useEffect(() => {
        const controller = new AbortController();
        actions.current = controller;
        return () => controller.abort();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        requestJson("/courses", { signal: controller.signal })
            .then((courses) => {
                if (!controller.signal.aborted) {
                    setCourseResult({ course: courses.find((course) => String(course.courseID) === courseId) });
                }
            })
            .catch((err) => !controller.signal.aborted && setCourseResult({ error: err.message }));
        return () => controller.abort();
    }, [courseId, courseRevision]);

    useEffect(() => {
        const controller = new AbortController();
        requestJson(`/repositories?${new URLSearchParams({ courseId })}`, { signal: controller.signal })
            .then((repos) => !controller.signal.aborted && setRepoResult({ repos }))
            .catch((err) => !controller.signal.aborted && setRepoResult((current) => ({ ...current, error: err.message })));
        return () => controller.abort();
    }, [courseId, repoRevision]);

    useEffect(() => {
        const controller = new AbortController();
        pollIngest({
            signal: controller.signal,
            read: (signal) => requestJson(ingestUrl, { signal }),
            onStatus(next) {
                const previous = previousJob.current;
                previousJob.current = next;
                setJob(next);
                setStatusError(false);
                if (previous && (next.completed !== previous.completed || (next.status === "done" && previous.status !== "done"))) {
                    setRepoRevision((current) => current + 1);
                }
            },
            onError: () => setStatusError(true),
        });
        return () => controller.abort();
    }, [ingestUrl, pollRevision]);

    const running = job?.status === "running";
    const repos = repoResult?.repos ?? [];
    const course = courseResult?.course;
    const failed = job?.results?.filter((result) => !result.ok) ?? [];

    const syncRepos = async () => {
        const { signal } = actions.current;
        setSyncing(true);
        setError(null);
        setNotice(null);
        try {
            const result = await requestJson(`/courses/${courseId}/sync`, { method: "POST", signal });
            if (signal.aborted) return;
            setNotice(`Found ${result.matched} team repositories (${result.created} new).`);
            setRepoRevision((current) => current + 1);
        } catch (err) {
            if (!signal.aborted) setError(err.message);
        } finally {
            if (!signal.aborted) setSyncing(false);
        }
    };

    const ingestAll = async () => {
        const { signal } = actions.current;
        setStarting(true);
        setError(null);
        setNotice(null);
        try {
            const next = await requestJson(ingestUrl, { method: "POST", signal });
            if (!signal.aborted) {
                previousJob.current = next;
                setJob(next);
            }
        } catch (err) {
            if (!signal.aborted) {
                setError(err.message);
                setStatusError(true);
            }
        } finally {
            if (!signal.aborted) {
                setPollRevision((current) => current + 1);
                setStarting(false);
            }
        }
    };

    const analyze = async (event) => {
        event.preventDefault();
        const { signal } = actions.current;
        setAnalyzing(true);
        setAnalysisError(null);
        try {
            const data = await requestJson("/repositories/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url: url.trim(), courseId }),
                signal,
            });
            if (!signal.aborted) navigate(`/team/${data.teamID}`);
        } catch (err) {
            if (!signal.aborted) setAnalysisError(err.message);
        } finally {
            if (!signal.aborted) setAnalyzing(false);
        }
    };

    return (
        <div>
            <NavBar crumbs={courseCrumbs({ course })} />
            <Link to="/" className="back-link course-back-link">← All Courses</Link>

            <main className="course-page">
                <div className="course-header">
                    <div>
                        <h1>{course?.courseName ?? "Course"}</h1>
                        {course && <p>{course.courseTerm}{course.githubOrg && ` · ${course.githubOrg}`}</p>}
                        {!courseResult && <p role="status">Loading course…</p>}
                        {courseResult?.error && (
                            <div>
                                <p className="repo-error" role="alert">Could not load the course. {courseResult.error}</p>
                                <button onClick={() => { setCourseResult(null); setCourseRevision((current) => current + 1); }}>
                                    Retry loading course
                                </button>
                            </div>
                        )}
                        {courseResult && !course && !courseResult.error && <p>Course unavailable.</p>}
                    </div>
                    <Link to={`/course/${courseId}/roster`}>View roster</Link>
                </div>

                <ContributionWeightsPanel courseId={courseId} />

                <section className="repo-widgets" aria-labelledby="team-repositories-heading">
                    <h2 id="team-repositories-heading">Team repositories</h2>
                    <div className="course-actions" aria-label="Repository management" role="group">
                        <button className="repo-button" type="button" onClick={syncRepos} disabled={syncing || starting || running}>
                            {syncing ? "Syncing…" : "Sync from GitHub"}
                        </button>
                        <button className="repo-button" type="button" onClick={ingestAll}
                            disabled={!job || statusError || syncing || starting || running || repos.length === 0}>
                            {running ? `Ingesting ${job.completed} / ${job.total}…` : starting ? "Starting ingest…" : "Ingest all"}
                        </button>
                    </div>

                    {statusError && <p role="status">Ingest progress is temporarily unavailable. Retrying…</p>}
                    {notice && <p className="course-status" role="status">{notice}</p>}
                    {job?.status === "done" && (
                        <div className="course-status">
                            <p role="status">
                                Last ingest finished. {job.results.length - failed.length} of {job.results.length} repositories succeeded.
                            </p>
                            {failed.length > 0 && (
                                <ul>
                                    {failed.map((result) => <li key={result.teamID}>{result.name} — {result.error}</li>)}
                                </ul>
                            )}
                        </div>
                    )}
                    {error && <p className="repo-error" role="alert">{error}</p>}
                    {!repoResult && <p role="status">Loading repositories…</p>}
                    {repoResult?.error && (
                        <div>
                            <p className="repo-error" role="alert">Could not load repositories. {repoResult.error}</p>
                            <button type="button" onClick={() => {
                                setRepoResult((current) => current.repos ? { repos: current.repos } : null);
                                setRepoRevision((current) => current + 1);
                            }}>Retry loading repositories</button>
                        </div>
                    )}
                    {repoResult?.repos?.length === 0 && !repoResult.error && <p>No team repositories yet. Sync from GitHub or analyze a repository.</p>}

                    <div className="repo-widget-grid">
                        {repos.map((repo) => (
                            <Link key={repo.teamID} to={`/team/${repo.teamID}`} className="repo-widget">
                                <strong>{repo.name}</strong>
                                <span>{repo.url}</span>
                                <span>
                                    {repo.commitCount} commits
                                    {repo.lastCommitAt && ` · last ${new Date(repo.lastCommitAt).toLocaleDateString()}`}
                                </span>
                            </Link>
                        ))}
                    </div>
                </section>

                <section aria-labelledby="analyze-repo-heading">
                    <h2 id="analyze-repo-heading">Analyze one repository</h2>
                    <form className="analyze-repo" onSubmit={analyze}>
                        <label htmlFor="repository-url">GitHub repository URL</label>
                        <input id="repository-url" className="repo-input" type="text" inputMode="url"
                            placeholder="https://github.com/owner/repo" value={url}
                            onChange={(event) => setUrl(event.target.value)} disabled={analyzing} required />
                        <button className="repo-button" type="submit" disabled={analyzing || !url.trim()}>
                            {analyzing ? "Analyzing…" : "Analyze repository"}
                        </button>
                    </form>
                    {analysisError && <p className="repo-error" role="alert">{analysisError}</p>}
                </section>
            </main>
        </div>
    );
}

export default CourseDashboard;
