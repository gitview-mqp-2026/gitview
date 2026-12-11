import { useLayoutEffect, useRef, useState } from "react";
import RepositoryTree from "../RepositoryTree.jsx";
import LabelingCoverage from "./LabelingCoverage.jsx";
import { GitBranch, X } from "lucide-react";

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
    trigger,
    tree,
    treeError,
    treeLoading,
}) {
    const panelRef = useRef(null);
    const closeButtonRef = useRef(null);
    const pressedBackdrop = useRef(false);
    const [hasOpened, setHasOpened] = useState(false);

    useLayoutEffect(() => {
        const panel = panelRef.current;
        if (isOpen && !panel.open) {
            panel.showModal();
            setHasOpened(true);
            closeButtonRef.current.focus({ preventScroll: true });
        } else if (!isOpen && panel.open) {
            panel.close();
            trigger.current?.focus({ preventScroll: true });
        }
    }, [isOpen, trigger]);

    return (
        <dialog
            ref={panelRef}
            id="project-structure-panel"
            className="project-structure-panel"
            aria-labelledby="project-structure-heading"
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onPointerDown={(event) => {
                pressedBackdrop.current = event.target === event.currentTarget;
            }}
            onClick={(event) => {
                if (pressedBackdrop.current && event.target === event.currentTarget) onClose();
                pressedBackdrop.current = false;
            }}
        >
            <div className="project-structure-content">
                <header className="project-structure-panel-header">
                    <div className="project-structure-title">
                        <h2 id="project-structure-heading">Project structure</h2>
                        {(tree || branch) && (
                            <p className="project-structure-meta" title={tree?.commitHash}>
                                <GitBranch size={14} aria-hidden="true" />
                                <span className="sr-only">Branch </span>
                                <span className="project-structure-branch">{tree?.branch ?? branch}</span>
                                {tree && <span className="project-structure-commit">@ {tree.commitHash.slice(0, 7)}</span>}
                            </p>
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
                </header>

                <LabelingCoverage coverage={coverage} error={coverageError} />

                <div className="tree-container" aria-busy={treeLoading}>
                    {treeLoading && <p role="status">Loading project structure…</p>}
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
            </div>
        </dialog>
    );
}

export default ProjectStructurePanel;
