import { useMemo, useState } from "react";
import { ChevronRight, CircleAlert, FolderTree, Tag, Trash2 } from "lucide-react";

const MAX_VISIBLE_LABELS = 5;

function ContributionCategories({
    labelErrors,
    onCategoryChange,
    savingPaths,
    sectionRef,
    tree,
    treeError,
    treeLoading,
}) {
    const [pendingRemoval, setPendingRemoval] = useState(null);
    const [openCategory, setOpenCategory] = useState(null);
    const categoryGroups = useMemo(() => {
        const groups = new Map((tree?.categories ?? []).map((category) => [category, []]));
        for (const label of tree?.directoryLabels ?? []) groups.get(label.category)?.push({ ...label, labelType: "directory" });
        for (const label of tree?.labels ?? []) groups.get(label.category)?.push({ ...label, labelType: "file" });
        return [...groups];
    }, [tree]);
    const removeLabel = async (label, removalKey) => {
        await onCategoryChange(label.labelType, label.path, "");
        setPendingRemoval((current) => current === removalKey ? null : current);
    };

    return (
        <section className="contribution-categories" ref={sectionRef}>
            <header className="section-heading">
                <div>
                    <h2>Major contribution categories</h2>
                    <p>File labels override directory labels.</p>
                </div>
                {tree && <span className="status-badge">{categoryGroups.length} categories</span>}
            </header>

            {treeLoading && (
                <div className="section-state" role="status">
                    <FolderTree size={20} aria-hidden="true" />
                    Loading categories…
                </div>
            )}
            {treeError && (
                <div className="section-state section-state-error" role="alert">
                    <CircleAlert size={20} aria-hidden="true" />
                    Could not load categories: {treeError}
                </div>
            )}
            {tree && categoryGroups.length === 0 && (
                <div className="section-state">No contribution categories configured.</div>
            )}

            {tree && categoryGroups.length > 0 && (
                <div className="category-grid" aria-live="polite">
                    {categoryGroups.map(([category, labels]) => (
                        <details className="category-card" data-category={category} key={category} name="contribution-category" onToggle={(event) => {
                            const isOpen = event.currentTarget.open;
                            setOpenCategory((current) => isOpen ? category : current === category ? null : current);
                        }}>
                            <summary className="category-card-header">
                                <span className="category-card-title">
                                    <ChevronRight className="category-disclosure-icon" size={17} aria-hidden="true" />
                                    <Tag className="category-icon" size={17} aria-hidden="true" />
                                    {category}
                                </span>
                                <span className="status-badge">
                                    {labels.length} {labels.length === 1 ? "path" : "paths"}
                                </span>
                            </summary>

                            {openCategory === category && (labels.length === 0 ? (
                                <p className="empty-state">No directly labeled paths</p>
                            ) : (
                                <ul className={`category-paths${labels.length > MAX_VISIBLE_LABELS ? " is-scrollable" : ""}`}>
                                    {labels.map((label) => {
                                        const saving = savingPaths.has(label.path);
                                        const removalKey = `${label.labelType}:${label.path}`;
                                        const confirming = pendingRemoval === removalKey;
                                        return (
                                            <li key={removalKey}>
                                                <div className="category-path-copy">
                                                    <code>{label.path}</code>
                                                    <div className="category-path-meta">
                                                        <span className="path-kind">{label.labelType}</span>
                                                        {!label.present && (
                                                            <span className="missing-path">Missing from branch</span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="remove-label-actions">
                                                    <button
                                                        className={`remove-label-button${confirming ? " is-confirming" : ""}`}
                                                        type="button"
                                                        disabled={saving}
                                                        aria-label={`${confirming ? "Confirm removal of" : "Remove"} ${category} label from ${label.path}`}
                                                        onClick={() => confirming
                                                            ? removeLabel(label, removalKey)
                                                            : setPendingRemoval(removalKey)}
                                                    >
                                                        <Trash2 size={15} aria-hidden="true" />
                                                        {saving ? "Removing…" : confirming ? "Confirm remove" : "Remove"}
                                                    </button>
                                                    {confirming && (
                                                        <button
                                                            className="cancel-label-button"
                                                            type="button"
                                                            disabled={saving}
                                                            onClick={() => setPendingRemoval(null)}
                                                        >
                                                            Cancel
                                                        </button>
                                                    )}
                                                </div>
                                                {labelErrors.get(label.path) && (
                                                    <span className="tree-save-error" role="alert">
                                                        {labelErrors.get(label.path)}
                                                    </span>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            ))}
                        </details>
                    ))}
                </div>
            )}
        </section>
    );
}

export default ContributionCategories;
