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
import TeamAsciiBackground from "../components/team/TeamAsciiBackground.jsx";
import TeamHeader from "../components/team/TeamHeader.jsx";
import TeamOverview from "../components/team/TeamOverview.jsx";
import { teamCrumbs } from "../utils/breadcrumbs.js";
import { replaceFileLabel } from "../utils/fileLabels.js";
import { requestJson } from "../utils/requestJson.js";
import { useCommitPage } from "../utils/useCommitPage.js";

const TABS = [
    { id: "overview", label: "Overview" },
    { id: "members", label: "Members" },
];

function TeamDashboard() {
    const { teamId } = useParams();
    return <TeamContent key={teamId} teamId={teamId} />;
}

function TeamContent({ teamId }) {
    const [stats, setStats] = useState(null);
    const [course, setCourse] = useState(null);
    const [searchParams, setSearchParams] = useSearchParams();
    const [catalog, setBranchCatalog] = useState(null);
    const requestedBranch = searchParams.get("branch");
    const branch = catalog?.branches.includes(requestedBranch) ? requestedBranch : catalog?.defaultBranch ?? "";
    const branchQuery = branch ? `?${new URLSearchParams({ branch })}` : "";
    const viewKey = JSON.stringify([teamId, branch]);
    const activeTab = TABS.some((t) => t.id === searchParams.get("tab")) ? searchParams.get("tab") : "overview";
    const memberParam = Number(searchParams.get("member"));
    const expandedMemberId = Number.isInteger(memberParam) && memberParam > 0 ? memberParam : null;
    const [members, setMembers] = useState(null);
    const [membersError, setMembersError] = useState(null);
    const [coverageResult, setCoverageResult] = useState(null);
    const [commitsVersion, setCommitsVersion] = useState(0);
    const [alertsVersion, setAlertsVersion] = useState(0);
    const [activityRefresh, setActivityRefresh] = useState({ pending: true });
    const activityRequest = useRef(null);
    const refreshing = activityRefresh.pending;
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
    const categorySection = useRef(null);
    const [nearCategories, setNearCategories] = useState(false);
    const treeNeeded = treePanelOpen || (activeTab === "overview" && nearCategories);
    const [focusedTab, setFocusedTab] = useState(null);
    const tabButtons = useRef({});
    const commitPage = useCommitPage({ teamId, branch, revision: commitsVersion, enabled: !!catalog && activeTab === "overview" });

    useEffect(() => {
        let active = true;
        activityRequest.current ??= requestJson(`/repositories/${teamId}/refresh`, { method: "POST" });
        activityRequest.current.then(
            () => active && setActivityRefresh({ pending: false }),
            (err) => active && setActivityRefresh({ pending: false, error: err.message }),
        );
        return () => { active = false; };
    }, [teamId]);

    useEffect(() => {
        if (refreshing) return;
        const controller = new AbortController();
        requestJson("/repositories/" + teamId + "/branches", { signal: controller.signal })
            .then((data) => !controller.signal.aborted && setBranchCatalog(data))
            .catch((err) => !controller.signal.aborted && setBranchCatalog({ branches: [], error: err.message }));
        return () => controller.abort();
    }, [teamId, refreshing]);

    useEffect(() => {
        if (refreshing) return;
        const controller = new AbortController();
        requestJson("/repositories/" + teamId + "/stats", { signal: controller.signal })
            .then((data) => {
                if (controller.signal.aborted) return;
                setStats(data);
                setError(null);
            })
            .catch((err) => !controller.signal.aborted && setError(err.message))
            .finally(() => !controller.signal.aborted && setLoading(false));
        return () => controller.abort();
    }, [teamId, refreshing, commitsVersion, alertsVersion]);

    // A failed lookup still leaves a working breadcrumb link using the course ID.
    const courseID = stats?.courseID;
    useEffect(() => {
        if (!courseID) return;
        const controller = new AbortController();
        requestJson("/courses", { signal: controller.signal })
            .then((rows) => !controller.signal.aborted && setCourse(rows.find((row) => row.courseID === courseID) ?? null))
            .catch(() => {});
        return () => controller.abort();
    }, [courseID]);

    useEffect(() => {
        if (refreshing) return;
        const controller = new AbortController();
        requestJson("/repositories/" + teamId + "/members", { signal: controller.signal })
            .then((rows) => {
                if (controller.signal.aborted) return;
                setMembers(rows);
                setMembersError(null);
            })
            .catch((err) => !controller.signal.aborted && setMembersError(err.message));
        return () => controller.abort();
    }, [teamId, refreshing, commitsVersion]);

    const coverageRevision = coverageResult?.revision;
    useEffect(() => {
        if (refreshing || !treePanelOpen || coverageRevision === commitsVersion) return;
        const controller = new AbortController();
        requestJson("/repositories/" + teamId + "/label-coverage", { signal: controller.signal })
            .then((data) => !controller.signal.aborted && setCoverageResult({ data, revision: commitsVersion }))
            .catch((err) => !controller.signal.aborted && setCoverageResult((current) => ({ ...current, error: err.message })));
        return () => controller.abort();
    }, [teamId, refreshing, treePanelOpen, commitsVersion, coverageRevision]);

    useEffect(() => {
        if (activeTab !== "overview" || nearCategories || !categorySection.current) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) setNearCategories(true);
        }, { rootMargin: "300px" });
        observer.observe(categorySection.current);
        return () => observer.disconnect();
    }, [activeTab, nearCategories]);

    const showTab = (tab, userID) => setSearchParams((current) => {
        const next = new URLSearchParams(current);
        if (tab === "overview") next.delete("tab");
        else next.set("tab", tab);
        if (userID) next.set("member", String(userID));
        else next.delete("member");
        return next;
    }, { replace: true });

    const showMember = (userID) => {
        setFocusedTab(null);
        showTab("members", userID);
    };

    function moveTabFocus(event, index) {
        const { key } = event;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
        event.preventDefault();
        const nextIndex = key === "Home" ? 0 : key === "End" ? TABS.length - 1
            : (index + (key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
        const next = TABS[nextIndex].id;
        setFocusedTab(next);
        tabButtons.current[next].focus();
    }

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

    const loadedTreeKey = treeResult?.viewKey;
    useEffect(() => {
        if (!catalog || !treeNeeded || loadedTreeKey === viewKey) return;
        const controller = new AbortController();
        requestJson("/repositories/" + teamId + "/tree" + branchQuery, { signal: controller.signal })
            .then((data) => {
                if (controller.signal.aborted) return;
                setLabelErrors(new Map());
                setTreeResult({ viewKey, tree: data });
            })
            .catch((err) => !controller.signal.aborted && setTreeResult({ viewKey, error: err.message }));
        return () => controller.abort();
    }, [teamId, catalog, branchQuery, viewKey, treeNeeded, loadedTreeKey]);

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
            const data = category
                ? await requestJson(`/repositories/${teamId}/${endpoint}${branchQuery}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ path, category }),
                })
                : await requestJson(`/repositories/${teamId}/${endpoint}?${new URLSearchParams({ path })}`, {
                    method: "DELETE",
                });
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

    return (
        <div className="team-dashboard">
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
                branch={branch}
                coverage={coverageResult?.data}
                coverageError={coverageResult?.error}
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
                <TeamAsciiBackground />
                <TeamHeader
                    stats={stats}
                    loading={loading}
                    catalog={catalog}
                    branch={branch}
                    onBranchChange={switchBranch}
                    savingLabels={savingPaths.size > 0}
                    activityRefresh={activityRefresh}
                />

                <div className="team-tabs" role="tablist" aria-label="Team views" onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null);
                }}>
                    {TABS.map((tab, index) => (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            id={`team-tab-${tab.id}`}
                            aria-selected={activeTab === tab.id}
                            aria-controls={`team-tabpanel-${tab.id}`}
                            className={`team-tab${activeTab === tab.id ? " is-active" : ""}`}
                            ref={(button) => { tabButtons.current[tab.id] = button; }}
                            tabIndex={(focusedTab ?? activeTab) === tab.id ? 0 : -1}
                            onKeyDown={(event) => moveTabFocus(event, index)}
                            onClick={() => { setFocusedTab(null); showTab(tab.id); }}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <div className="team-tabpanel" role="tabpanel" id="team-tabpanel-members" aria-labelledby="team-tab-members" hidden={activeTab !== "members"}>
                    {activeTab === "members" && (
                        <MembersTab
                            teamId={teamId}
                            members={members}
                            loading={!members && !membersError}
                            error={membersError}
                            expandedId={expandedMemberId}
                            onExpandedChange={showMember}
                            commitsVersion={commitsVersion}
                        />
                    )}
                </div>

                <div className="team-tabpanel" role="tabpanel" id="team-tabpanel-overview" aria-labelledby="team-tab-overview" hidden={activeTab !== "overview"}>
                    {activeTab === "overview" && (<>

                        <TeamOverview
                            stats={stats}
                            loading={loading}
                            error={error}
                            members={members}
                            membersError={membersError}
                            onShowMember={showMember}
                            onAlertSettingsSaved={(alertSettings) => {
                                setStats((current) => ({ ...current, alertSettings }));
                                setAlertsVersion((version) => version + 1);
                            }}
                        />
                        <CommitLog
                            {...commitPage}
                            branch={branch}
                            visibleCommits={commitPage.rows}
                        />
                        <ContributionCategories
                            sectionRef={categorySection}
                            tree={tree}
                            treeError={treeError}
                            treeLoading={treeNeeded && treeLoading}
                            savingPaths={savingPaths}
                            labelErrors={labelErrors}
                            onCategoryChange={saveCategory}
                        />
                    </>)}
                </div>
            </main>
        </div>
    );
}

export default TeamDashboard;
