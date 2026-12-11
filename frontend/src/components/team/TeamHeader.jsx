import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ExternalLink, GitBranch } from "lucide-react";

export function BranchPicker({ branch, catalog, onBranchChange, savingLabels }) {
    const [open, setOpen] = useState(false);
    const control = useRef(null);
    const trigger = useRef(null);
    const list = useRef(null);
    const search = useRef({ prefix: "", time: 0 });
    const disabled = !catalog?.branches.length || savingLabels;

    useEffect(() => {
        if (!open || disabled) return;
        search.current = { prefix: "", time: 0 };
        (list.current.querySelector('[aria-selected="true"]') ?? list.current.firstElementChild)?.focus();

        function closeOutside(event) {
            if (!control.current?.contains(event.target)) setOpen(false);
        }

        document.addEventListener("pointerdown", closeOutside);
        document.addEventListener("focusin", closeOutside);
        return () => {
            document.removeEventListener("pointerdown", closeOutside);
            document.removeEventListener("focusin", closeOutside);
        };
    }, [open, disabled]);

    function closePicker() {
        setOpen(false);
        trigger.current.focus();
    }

    function handleListKeys(event) {
        const options = Array.from(list.current.children);
        const index = options.indexOf(event.target);
        let next;
        switch (event.key) {
            case "Escape":
                event.preventDefault();
                closePicker();
                return;
            case "ArrowDown":
                next = options[Math.min(index + 1, options.length - 1)];
                break;
            case "ArrowUp":
                next = options[Math.max(index - 1, 0)];
                break;
            case "Home":
                next = options[0];
                break;
            case "End":
                next = options.at(-1);
                break;
            default: {
                if (event.key.length !== 1 || event.key === " " || event.ctrlKey || event.altKey || event.metaKey) return;
                const time = event.timeStamp;
                const prefix = (time - search.current.time < 500 ? search.current.prefix : "") + event.key.toLowerCase();
                search.current = { prefix, time };
                const ordered = [...options.slice(index + 1), ...options.slice(0, index + 1)];
                next = ordered.find((option) => option.textContent.toLowerCase().startsWith(prefix));
            }
        }
        event.preventDefault();
        next?.focus();
    }

    const visible = open && !disabled;
    // The default branch is listed first, then iteration branches; the rest are dimmed. Nothing is dimmed when a repository
    // has no iteration branches, and the branch currently being viewed always stays at full strength.
    const emphasized = (name) => catalog.preferred.includes(name) || name === catalog.defaultBranch;
    const dimmed = (name) => !!catalog?.preferred?.length && !emphasized(name) && name !== branch;
    const firstOther = catalog?.preferred?.length ? catalog.branches.find((name) => !emphasized(name)) : undefined;
    const branchLabel = (name) => name === catalog?.defaultBranch ? `${name} (default)` : name;
    const selectedLabel = branch ? branchLabel(branch) : catalog ? "No branch selected" : "Loading branches…";

    return (
        <div className="team-branch-picker">
            <div className="team-branch-control" ref={control}>
                <button
                    id="team-branch"
                    className="team-branch-trigger"
                    type="button"
                    ref={trigger}
                    disabled={disabled}
                    aria-label={`Branch ${selectedLabel}`}
                    aria-describedby="team-branch-scope"
                    aria-haspopup="listbox"
                    aria-expanded={visible}
                    aria-controls={visible ? "team-branch-options" : undefined}
                    onClick={() => setOpen(!open)}
                    onKeyDown={(event) => {
                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                            event.preventDefault();
                            setOpen(true);
                        }
                    }}
                >
                    <GitBranch size={16} aria-hidden="true" />
                    <span className="team-branch-value" title={branch || undefined}>
                        <span className="team-branch-label">Branch </span>
                        {selectedLabel}
                    </span>
                    <ChevronDown size={16} aria-hidden="true" />
                </button>
                {visible && (
                    <div
                        className="team-branch-options"
                        id="team-branch-options"
                        ref={list}
                        role="listbox"
                        aria-label="Branches"
                        onKeyDown={handleListKeys}
                    >
                        {catalog.branches.map((name) => (
                            <button
                                className={[
                                    "team-branch-option",
                                    dimmed(name) && "team-branch-option-dim",
                                    name === firstOther && "team-branch-option-divided",
                                ].filter(Boolean).join(" ")}
                                key={name}
                                type="button"
                                role="option"
                                aria-selected={name === branch}
                                tabIndex={-1}
                                onClick={() => {
                                    closePicker();
                                    if (name !== branch) onBranchChange(name);
                                }}
                            >
                                <span title={name}>{branchLabel(name)}</span>
                                {name === branch && <Check size={16} aria-hidden="true" />}
                            </button>
                        ))}
                    </div>
                )}
            </div>
            <span id="team-branch-scope" className="sr-only">Filters the commit log and project structure.</span>
            {catalog?.error ? (
                <p role="alert">Could not load branches. {catalog.error}</p>
            ) : catalog && !catalog.branches.length ? (
                <p>No branches available.</p>
            ) : null}
        </div>
    );
}

// The repository's name, member count and link. It stays above the Overview/Members tabs, so it shows on both.
function TeamHeader({ loading, stats }) {
    return (
        <header className="team-header">
            <div>
                <h1>{stats?.name ?? (loading ? "Loading repository…" : "Repository")}</h1>
                {stats && (
                    <p className="repo-meta">
                        <span>{stats.members} {stats.members === 1 ? "member" : "members"}</span>
                        <span aria-hidden="true">·</span>
                        <a href={stats.url} target="_blank" rel="noreferrer" className="repo-link">
                            GitHub repository
                            <ExternalLink size={14} aria-hidden="true" />
                        </a>
                    </p>
                )}
            </div>
        </header>
    );
}

export default TeamHeader;
