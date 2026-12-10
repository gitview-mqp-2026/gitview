import "./TeamAsciiBackground.css";

const GLYPHS = "0123456789abcdef";
const ROWS = 12;
const COLUMNS = 192;

function buildTexture() {
    let seed = 1247;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 2 ** 32;
    };
    const columns = Array.from({ length: COLUMNS }, () => {
        const head = Math.floor(random() * ROWS);
        const length = 4 + Math.floor(random() * 7);
        return Array.from({ length: ROWS }, (_, row) => {
            const distance = (row - head + ROWS) % ROWS;
            if (distance >= length) return " ";
            const brightness = 1 - distance / length;
            return GLYPHS[Math.floor(brightness * (GLYPHS.length - 2) + random() * 2)];
        });
    });
    return Array.from({ length: ROWS }, (_, row) =>
        columns.map((column) => column[row]).join(""),
    ).join("\n");
}

const texture = buildTexture();

export default function TeamAsciiBackground() {
    return (
        <div className="team-ascii-background" aria-hidden="true">
            <pre>{texture}</pre>
        </div>
    );
}
