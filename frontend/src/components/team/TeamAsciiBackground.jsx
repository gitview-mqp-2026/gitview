import { useEffect, useRef } from "react";
import "./TeamAsciiBackground.css";

const GLYPHS = ".+=xX0S8#@";
const ROWS = 12;
const COLUMNS = 192;
const TRACKS = 3;

function buildTracks() {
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
    return Array.from({ length: TRACKS }, (_, track) => {
        // Interleave the tracks so neighboring columns can flow at different speeds.
        const tile = Array.from({ length: ROWS }, (_, row) =>
            columns.map((column, index) => index % TRACKS === track ? column[row] : " ").join(""),
        ).join("\n");
        return [tile, tile, tile].join("\n");
    });
}

const tracks = buildTracks();

export default function TeamAsciiBackground() {
    const backgroundRef = useRef(null);

    useEffect(() => {
        const background = backgroundRef.current;
        const observer = new IntersectionObserver(([entry]) => {
            background.toggleAttribute("data-in-view", entry.isIntersecting);
        });
        observer.observe(background);
        return () => observer.disconnect();
    }, []);

    return (
        <div ref={backgroundRef} className="team-ascii-background" aria-hidden="true">
            {tracks.map((track, index) => <pre key={index}>{track}</pre>)}
        </div>
    );
}
