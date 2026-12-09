import { useEffect, useRef, useState } from "react";
import RepositoryTree from "../RepositoryTree.jsx";
import LabelingCoverage from "./LabelingCoverage.jsx";
import { X } from "lucide-react";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary:first-child, [tabindex]:not([tabindex='-1'])";

function ProjectStructurePanel({
    branch,
    coverage,
    coverageError,
    directoryLabelsByPath,
    fileLabelsByPath,
    isOpen,
    labelErrors,
    onCategoryChange,
    onClose,
    savingPaths,
    tree,
    treeError,
    treeLoading,
}) {
    const panelRef = useRef(null);
    const closeButtonRef = useRef(null);
    const [hasOpened, setHasOpened] = useState(false);

    useEffect(() => {
        if (!isOpen) return;

        setHasOpened(true);
        closeButtonRef.current?.focus({ preventScroll: true });
    }, [isOpen]);

    const keepFocusInside = (event) => {
        if (event.key !== "Tab") return;

        const controls = [...panelRef.current.querySelectorAll(FOCUSABLE)].filter((control) =>
            control.getClientRects().length > 0 && !control.closest("details:not([open]) > :not(summary)"),
        );
        if (controls.length === 0) return;

        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    };

    return (
        <>
            <div
                className={`project-structure-scrim${isOpen ? " is-open" : ""}`}
                aria-hidden="true"
                onClick={onClose}
            />
            <aside
                ref={panelRef}
                id="project-structure-panel"
                className={`project-structure-panel${isOpen ? " is-open" : ""}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="project-structure-heading"
                aria-hidden={!isOpen}
                aria-busy={treeLoading}
                inert={!isOpen}
                onKeyDown={keepFocusInside}
            >
            <div className="project-structure-panel-header">
                <div>
                    <h2 id="project-structure-heading">Project structure</h2>
                    {(tree || branch) && (
                        <code title={tree?.commitHash}>
                            Branch: {tree?.branch ?? branch}{tree && ` @ ${tree.commitHash.slice(0, 7)}`}
                        </code>
                    )}
                </div>
                <button
                    ref={closeButtonRef}
                    className="project-structure-panel-close"
                    type="button"
                    aria-label="Close project structure"
                    onClick={onClose}
                >
                    <X size={18} aria-hidden="true" />
                </button>
            </div>

            <LabelingCoverage coverage={coverage} error={coverageError} />

            <div className="tree-container">
                {treeLoading && <p>Loading project structure…</p>}
                {treeError && (
                    <p className="repo-error" role="alert">
                        Could not load project structure: {treeError}
                    </p>
                )}
                {tree && (isOpen || hasOpened) && (
                    <RepositoryTree
                        key={tree.commitHash}
                        nodes={tree.nodes}
                        categories={tree.categories}
                        fileLabelsByPath={fileLabelsByPath}
                        directoryLabelsByPath={directoryLabelsByPath}
                        savingPaths={savingPaths}
                        labelErrors={labelErrors}
                        onCategoryChange={onCategoryChange}
                    />
                )}
            </div>
            </aside>
        </>
    );
}

export default ProjectStructurePanel;
