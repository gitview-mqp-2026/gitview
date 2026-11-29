import { useEffect, useMemo, useRef, useState } from "react";
import "../App.css";
import { useParams, useSearchParams } from "react-router-dom";
import { PanelLeftOpen } from "lucide-react";
import AppHeader from "../components/AppHeader.jsx";
import Breadcrumbs from "../components/Breadcrumbs.jsx";
import LogoutButton from "../components/auth/LogoutButton.jsx";
import Profile from "../components/auth/Profile.jsx";
import MembersTab from "../components/MembersTab.jsx";
import CommitLog from "../components/team/CommitLog.jsx";
import ContributionCategories from "../components/team/ContributionCategories.jsx";
import ProjectStructurePanel from "../components/team/ProjectStructurePanel.jsx";
import TeamHeader from "../components/team/TeamHeader.jsx";
import TeamOverview from "../components/team/TeamOverview.jsx";
import { teamCrumbs } from "../utils/breadcrumbs.js";
import { replaceFileLabel } from "../utils/fileLabels.js";

const PAGE_SIZE = 10;

const TABS = [
    { id: "overview", label: "Overview" },
    { id: "members", label: "Members" },
];

async function getJson(path) {
    const response = await fetch(path);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
}

function TeamDashboard() {
    const { teamId } = useParams();
    const [commitLog, setCommitLog] = useState(null);
    const [stats, setStats] = useState(null);
    const [course, setCourse] = useState(null);
    const [page, setPage] = useState(1);
    const [searchParams, setSearchParams] = useSearchParams();
    const [branchCatalog, setBranchCatalog] = useState(null);
    const catalog = branchCatalog?.teamId === teamId ? branchCatalog : null;
    const requestedBranch = searchParams.get("branch");
    const branch = catalog?.branches.includes(requestedBranch) ? requestedBranch : catalog?.defaultBranch ?? "";
    const branchQuery = branch ? `?${new URLSearchParams({ branch })}` : "";
    const viewKey = JSON.stringify([teamId, branch]);
    const commits = commitLog?.viewKey === viewKey ? commitLog.rows : [];
    const commitsError = commitLog?.viewKey === viewKey ? commitLog.error : null;
    const commitsLoading = commitLog?.viewKey !== viewKey;
    const activeTab = TABS.some((t) => t.id === searchParams.get("tab")) ? searchParams.get("tab") : "overview";
    const memberParam = Number(searchParams.get("member"));
    const expandedMemberId = Number.isInteger(memberParam) && memberParam > 0 ? memberParam : null;
    const [members, setMembers] = useState(null);
    const [membersError, setMembersError] = useState(null);
    const [coverage, setCoverage] = useState(null);
    const [coverageError, setCoverageError] = useState(null);
    const [commitsVersion, setCommitsVersion] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [treeResult, setTreeResult] = useState(null);
    const tree = treeResult?.viewKey === viewKey ? treeResult.tree : null;
    const treeError = treeResult?.viewKey === viewKey ? treeResult.error : null;
    const treeLoading = treeResult?.viewKey !== viewKey;
    const [savingPaths, setSavingPaths] = useState(() => new Set());
    const [labelErrors, setLabelErrors] = useState(() => new Map());
    const [treePanelOpen, setTreePanelOpen] = useState(false);
    const treePanelToggle = useRef(null);

    useEffect(() => {
        let cancelled = false;
        getJson(`/repositories/${teamId}/branches`)
            .then((data) => !cancelled && setBranchCatalog({ ...data, teamId }))
            .catch((err) => !cancelled && setBranchCatalog({ teamId, branches: [], error: err.message }));
        return () => { cancelled = true; };
    }, [teamId]);

    useEffect(() => {
        if (!catalog) return undefined;
        let cancelled = false;
        const query = new URLSearchParams({ teamId });
        if (branch) query.set("branch", branch);
        getJson(`/commits?${query}`)
            .then((rows) => !cancelled && setCommitLog({ viewKey, rows }))
            .catch((err) => !cancelled && setCommitLog({ viewKey, rows: [], error: err.message }));
        return () => { cancelled = true; };
    }, [teamId, branch, catalog, viewKey, commitsVersion]);

    useEffect(() => setPage(1), [viewKey]);

    useEffect(() => {
        setLoading(true);
        setError(null);
    }, [teamId]);

    useEffect(() => {
        let cancelled = false;
        getJson(`/repositories/${teamId}/stats`)
            .then((statRows) => {
                if (cancelled) return;
                setStats(statRows);
                setError(null);
            })
            .catch((err) => !cancelled && setError(err.message))
            .finally(() => !cancelled && setLoading(false));
        return () => {
            cancelled = true;
        };
    }, [teamId, commitsVersion]);

    // The breadcrumb names the course; if that lookup fails the crumb still links there, it just reads "Course".
    useEffect(() => {
        if (!stats?.courseID) {
            setCourse(null);
            return undefined;
        }
        let cancelled = false;
        getJson("/courses")
            .then((rows) => !cancelled && setCourse(rows.find((row) => row.courseID === stats.courseID) ?? null))
            .catch(() => !cancelled && setCourse(null));
        return () => {
            cancelled = true;
        };
    }, [stats?.courseID]);

    useEffect(() => {
        setMembers(null);
        setMembersError(null);
    }, [teamId]);

    // Contribution scores depend on file labels, so members are fetched again whenever labels change
    // (commitsVersion). The list is not cleared first, so open cards stay put while scores refresh.
    useEffect(() => {
        let cancelled = false;
        getJson(`/repositories/${teamId}/members`)
            .then((rows) => {
                if (cancelled) return;
                setMembers(rows);
                setMembersError(null);
            })
            .catch((err) => !cancelled && setMembersError(err.message));
        return () => {
            cancelled = true;
        };
    }, [teamId, commitsVersion]);

    useEffect(() => {
        setCoverage(null);
        setCoverageError(null);
    }, [teamId]);

    // Label coverage changes whenever labels do, so it is fetched again on the same trigger as members. It is
    // not cleared first, so the panel does not flicker while the new figure loads.
    useEffect(() => {
        let cancelled = false;
        getJson(`/repositories/${teamId}/label-coverage`)
            .then((data) => {
                if (cancelled) return;
                setCoverage(data);
                setCoverageError(null);
            })
            .catch((err) => !cancelled && setCoverageError(err.message));
        return () => {
            cancelled = true;
        };
    }, [teamId, commitsVersion]);

    const showTab = (tab, userID) => setSearchParams((current) => {
        const next = new URLSearchParams(current);
        if (tab === "overview") next.delete("tab");
        else next.set("tab", tab);
        if (userID) next.set("member", String(userID));
        else next.delete("member");
        return next;
    }, { replace: true });

    const showMember = (userID) => showTab("members", userID);

    const switchBranch = (name) => {
        setSearchParams((current) => {
            const next = new URLSearchParams(current);
            if (name === catalog.defaultBranch) next.delete("branch");
            else next.set("branch", name);
            return next;
        });
    };

    useEffect(() => {
        if (!treePanelOpen) return undefined;

        const closeOnEscape = (event) => {
            if (event.key === "Escape") {
                setTreePanelOpen(false);
                treePanelToggle.current?.focus();
            }
        };
        document.addEventListener("keydown", closeOnEscape);
        return () => document.removeEventListener("keydown", closeOnEscape);
    }, [treePanelOpen]);

    useEffect(() => {
        if (!catalog) return undefined;
        let cancelled = false;
        setLabelErrors(new Map());

        getJson(`/repositories/${teamId}/tree${branchQuery}`)
            .then((data) => {
                if (!cancelled) setTreeResult({ viewKey, tree: data });
            })
            .catch((err) => {
                if (!cancelled) setTreeResult({ viewKey, tree: null, error: err.message });
            });

        return () => {
            cancelled = true;
        };
    }, [teamId, catalog, branchQuery, viewKey]);

    const fileLabelsByPath = useMemo(
        () => new Map((tree?.labels ?? []).map((label) => [label.path, label.category])),
        [tree],
    );
    const directoryLabelsByPath = useMemo(
        () => new Map((tree?.directoryLabels ?? []).map((label) => [label.path, label.category])),
        [tree],
    );

    const saveCategory = async (labelType, path, category) => {
        if (!tree || savingPaths.has(path)) return;

        const labelsKey = labelType === "directory" ? "directoryLabels" : "labels";
        const endpoint = labelType === "directory" ? "directory-labels" : "file-labels";
        const previousLabel = (tree[labelsKey] ?? []).find((label) => label.path === path) ?? null;
        const updateLabel = (label) => setTreeResult((current) => {
            if (current?.viewKey !== viewKey || !current.tree) return current;
            return {
                ...current,
                tree: {
                    ...current.tree,
                    [labelsKey]: replaceFileLabel(current.tree[labelsKey] ?? [], path, label),
                },
            };
        });
        updateLabel(category ? { path, category, present: true } : null);
        setSavingPaths((current) => new Set(current).add(path));
        setLabelErrors((current) => {
            const next = new Map(current);
            next.delete(path);
            return next;
        });

        try {
            const response = category
                ? await fetch(`/repositories/${teamId}/${endpoint}${branchQuery}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ path, category }),
                })
                : await fetch(`/repositories/${teamId}/${endpoint}?${new URLSearchParams({ path })}`, {
                    method: "DELETE",
                });
            const data = response.status === 204 ? null : await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
            if (data) updateLabel(data);
            setCommitsVersion((v) => v + 1);
        } catch (err) {
            updateLabel(previousLabel);
            setLabelErrors((current) => new Map(current).set(path, err.message));
        } finally {
            setSavingPaths((current) => {
                const next = new Set(current);
                next.delete(path);
                return next;
            });
        }
    };

    const pageCount = Math.max(1, Math.ceil(commits.length / PAGE_SIZE));
    const firstShown = (page - 1) * PAGE_SIZE + 1;
    const lastShown = Math.min(page * PAGE_SIZE, commits.length);
    const visibleCommits = commits.slice(firstShown - 1, lastShown);

    return (
        <>
            <AppHeader actions={(
                <div className="nav-account">
                    <Profile />
                    <LogoutButton />
                </div>
            )}>
                <button
                    ref={treePanelToggle}
                    className="tree-panel-toggle"
                    type="button"
                    aria-controls="project-structure-panel"
                    aria-expanded={treePanelOpen}
                    aria-label="Project structure"
                    onClick={() => setTreePanelOpen((open) => !open)}
                >
                    <PanelLeftOpen size={16} aria-hidden="true" />
                    <span className="tree-panel-label tree-panel-label-long" aria-hidden="true">
                        Project structure
                    </span>
                    <span className="tree-panel-label tree-panel-label-short" aria-hidden="true">
                        Files
                    </span>
                </button>
                <Breadcrumbs crumbs={teamCrumbs({ stats, course })} />
            </AppHeader>

            <ProjectStructurePanel
                coverage={coverage}
                coverageError={coverageError}
                isOpen={treePanelOpen}
                tree={tree}
                treeLoading={treeLoading}
                treeError={treeError}
                fileLabelsByPath={fileLabelsByPath}
                directoryLabelsByPath={directoryLabelsByPath}
                savingPaths={savingPaths}
                labelErrors={labelErrors}
                onCategoryChange={saveCategory}
                onClose={() => {
                    setTreePanelOpen(false);
                    treePanelToggle.current?.focus();
                }}
            />

            <main id="main-content" className="team-page">
                <TeamHeader
                    stats={stats}
                    loading={loading}
                    catalog={catalog}
                    branch={branch}
                    onBranchChange={switchBranch}
                    savingLabels={savingPaths.size > 0}
                />

                <div className="team-tabs" role="tablist" aria-label="Team views">
                    {TABS.map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            id={`team-tab-${tab.id}`}
                            aria-selected={activeTab === tab.id}
                            aria-controls={`team-tabpanel-${tab.id}`}
                            className={`team-tab${activeTab === tab.id ? " is-active" : ""}`}
                            onClick={() => showTab(tab.id)}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {activeTab === "members" && (
                    <div className="team-tabpanel" role="tabpanel" id="team-tabpanel-members" aria-labelledby="team-tab-members">
                        <MembersTab
                            teamId={teamId}
                            members={members}
                            loading={!members && !membersError}
                            error={membersError}
                            expandedId={expandedMemberId}
                            onExpandedChange={showMember}
                            commitsVersion={commitsVersion}
                        />
                    </div>
                )}

                {activeTab === "overview" && (
                    <div className="team-tabpanel" role="tabpanel" id="team-tabpanel-overview" aria-labelledby="team-tab-overview">
                        <TeamOverview
                            stats={stats}
                            loading={loading}
                            error={error}
                            members={members}
                            membersError={membersError}
                            onShowMember={showMember}
                        />
                        <CommitLog
                            commits={commits}
                            visibleCommits={visibleCommits}
                            loading={commitsLoading}
                            error={commitsError}
                            page={page}
                            pageCount={pageCount}
                            firstShown={firstShown}
                            lastShown={lastShown}
                            onPrevious={() => setPage(page - 1)}
                            onNext={() => setPage(page + 1)}
                        />
                        <ContributionCategories
                            tree={tree}
                            treeError={treeError}
                            treeLoading={treeLoading}
                            savingPaths={savingPaths}
                            labelErrors={labelErrors}
                            onCategoryChange={saveCategory}
                        />
                    </div>
                )}
            </main>
        </>
    );
}

export default TeamDashboard;
