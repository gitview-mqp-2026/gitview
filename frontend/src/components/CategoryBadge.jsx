import { categoryLabel } from "../utils/contributionWeights.js";

export default function CategoryBadge({ category }) {
    return <span className="file-category-badge" data-category={category}>{categoryLabel(category)}</span>;
}
