import { ChevronLeft, ChevronRight } from "lucide-react";

export default function CommitPager({ label, page, pageCount, firstShown, lastShown, total, loading, setPage }) {
    if (pageCount < 2) return null;
    const previousDisabled = loading || page <= 1;
    const nextDisabled = loading || page >= pageCount;

    return (
        <nav className="pager" aria-label={`${label} pagination`}>
            <button type="button" aria-disabled={previousDisabled} onClick={() => !previousDisabled && setPage(page - 1)}>
                <ChevronLeft size={16} aria-hidden="true" />
                Previous
            </button>
            <span aria-live="polite">
                {loading ? `Loading page ${page}…` : `Page ${page} of ${pageCount} · ${firstShown}–${lastShown} of ${total}`}
            </span>
            <button type="button" aria-disabled={nextDisabled} onClick={() => !nextDisabled && setPage(page + 1)}>
                Next
                <ChevronRight size={16} aria-hidden="true" />
            </button>
        </nav>
    );
}
