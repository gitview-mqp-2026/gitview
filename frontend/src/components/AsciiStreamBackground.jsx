import { useEffect, useRef } from "react";

const GLYPHS = "0123456789abcdef";
const STREAM_OFFSETS = [-0.38, -0.29, -0.2, -0.12, 0, 0.12, 0.2, 0.29, 0.38];

function drawStream(canvas, context) {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;

    const scale = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);

    const theme = getComputedStyle(canvas);
    const ink = theme.getPropertyValue("--ring").trim();
    const start = width * 0.04;
    const end = width * 0.8;
    const span = end - start;
    const center = height * 0.52;
    const steps = Math.ceil(span / 17);
    context.strokeStyle = ink;
    context.fillStyle = ink;
    context.font = `11px ${theme.getPropertyValue("--font-family-mono")}`;
    context.textAlign = "center";
    context.textBaseline = "middle";

    STREAM_OFFSETS.forEach((offset, lane) => {
        const distance = offset * height;
        context.globalAlpha = offset === 0 ? 0.52 : 0.24;
        context.beginPath();
        context.moveTo(start, center + distance);
        context.quadraticCurveTo(start + span / 2, center, end, center);
        context.stroke();

        for (let index = 0; index < steps; index += 1) {
            const t = (index + 0.4 + (lane % 2) * 0.25) / steps;
            const x = start + span * t;
            const y = center + distance * (1 - t) ** 2;
            const glyph = GLYPHS[(lane * 7 + index * 3 + Math.floor(index / 4)) % GLYPHS.length];
            context.globalAlpha = (offset === 0 ? 0.72 : 0.44) * (1 - t);
            context.fillText(glyph, x, y - 8);
        }
    });

    context.globalAlpha = 0.52;
    context.beginPath();
    context.moveTo(end, center);
    context.lineTo(width, center);
    context.stroke();
    for (const x of [width * 0.47, end, width * 0.92]) {
        context.beginPath();
        context.arc(x, center, x === end ? 4 : 2.5, 0, Math.PI * 2);
        context.fill();
    }
}

export default function AsciiStreamBackground() {
    const ref = useRef(null);

    useEffect(() => {
        const canvas = ref.current;
        const context = canvas.getContext("2d");
        if (!context) return;

        const observer = new ResizeObserver(() => drawStream(canvas, context));
        observer.observe(canvas);
        return () => observer.disconnect();
    }, []);

    return (
        <div className="login-art" aria-hidden="true">
            <canvas ref={ref} className="login-ascii-stream" />
        </div>
    );
}
