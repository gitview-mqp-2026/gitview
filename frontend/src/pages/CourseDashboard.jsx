import { useEffect, useRef, useState } from "react";
import "../App.css";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, ChevronRight } from "lucide-react";
import NavBar from "../components/NavBar.jsx";
import PageMain from "../components/PageMain.jsx";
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
    const [analyzeOpen, setAnalyzeOpen] = useState(null);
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
    const emptyRepos = repoResult?.repos?.length === 0 && !repoResult.error;
    const showAnalyze = analyzeOpen ?? emptyRepos;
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
            <PageMain className="page-shell course-page">
                <div className="page-intro course-header">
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
                    <Link to={`/course/${courseId}/roster`} className="context-link">View roster <ArrowRight size={16} aria-hidden="true" /></Link>
                </div>

                <section className="repo-widgets" aria-labelledby="team-repositories-heading">
                    <div className="course-section-header">
                        <h2 id="team-repositories-heading">Team repositories</h2>
                        <div className="course-actions" aria-label="Repository management" role="group">
                            <button className="repo-button" type="button" onClick={syncRepos} disabled={syncing || starting || running}>
                                {syncing ? "Syncing…" : "Sync from GitHub"}
                            </button>
                            <button className="repo-button" type="button" onClick={ingestAll}
                                disabled={!job || statusError || syncing || starting || running || repos.length === 0}>
                                {running ? "Ingesting…" : starting ? "Starting ingest…" : "Ingest all"}
                            </button>
                        </div>
                    </div>

                    <details className="analyze-repository" open={showAnalyze} onToggle={(event) => {
                        if (event.currentTarget.open !== showAnalyze) setAnalyzeOpen(event.currentTarget.open);
                    }}>
                        <summary>
                            <ChevronRight size={16} aria-hidden="true" />
                            Analyze one repository
                        </summary>
                        <form className="analyze-repo" onSubmit={analyze}>
                            <label htmlFor="repository-url">GitHub repository URL</label>
                            <div>
                                <input id="repository-url" className="repo-input" type="text" inputMode="url"
                                    placeholder="https://github.com/owner/repo" value={url}
                                    onChange={(event) => setUrl(event.target.value)} disabled={analyzing} required />
                                <button className="repo-button" type="submit" disabled={analyzing || !url.trim()}>
                                    {analyzing ? "Analyzing…" : "Analyze repository"}
                                </button>
                            </div>
                            {analysisError && <p className="repo-error" role="alert">{analysisError}</p>}
                        </form>
                    </details>

                    {(running || statusError || notice || job?.status === "done" || error) && (
                        <div className="course-feedback">
                            {running && (
                                <div className="course-progress">
                                    <p role="status">Ingesting {job.completed} / {job.total}…</p>
                                    {job.total > 0 && <progress aria-label="Repository ingest progress" value={job.completed} max={job.total} />}
                                </div>
                            )}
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
                        </div>
                    )}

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
                    {emptyRepos && <p className="section-state">No team repositories yet.</p>}

                    {repos.length > 0 && (
                        <div className="directory">
                            <div className="directory-columns repository-columns" aria-hidden="true">
                                <span>Repository</span><span>Commits</span><span>Last commit</span>
                            </div>
                            <ul className="directory-list" aria-label="Team repositories" role="list">
                                {repos.map((repo) => (
                                    <li key={repo.teamID}>
                                        <Link to={`/team/${repo.teamID}`} className="directory-row repository-columns">
                                            <div className="directory-identity">
                                                <h3>{repo.name}</h3>
                                                <code>{repo.url}</code>
                                            </div>
                                            <span className="directory-count">
                                                {repo.commitCount.toLocaleString()} {repo.commitCount === 1 ? "commit" : "commits"}
                                            </span>
                                            <span className="directory-meta">
                                                {repo.lastCommitAt && <time dateTime={repo.lastCommitAt}>Last {new Date(repo.lastCommitAt).toLocaleDateString()}</time>}
                                            </span>
                                            <ChevronRight size={16} aria-hidden="true" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </section>

                <ContributionWeightsPanel courseId={courseId} />
            </PageMain>
        </div>
    );
}

export default CourseDashboard;
