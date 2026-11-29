import { useEffect, useRef } from "react";

const CHARACTERS = "ABCEGKRSXZ0235689";
const STREAMS = [
    // Vertical offset, RGB color, and number of character rows.
    [-0.66, "115, 81, 255", 0],
    [-0.57, "214, 135, 255", 3],
    [-0.47, "132, 85, 255", 0],
    [-0.37, "175, 115, 255", 2],
    [-0.27, "141, 119, 255", 3],
    [-0.185, "95, 63, 255", 0],
    [-0.10, "106, 84, 255", 2],
    [-0.043, "112, 99, 255", 0],
    [0, "97, 183, 255", 4],
    [0.051, "223, 131, 239", 0],
    [0.107, "126, 102, 255", 3],
    [0.185, "106, 71, 255", 0],
    [0.265, "190, 124, 255", 3],
    [0.37, "130, 92, 255", 0],
    [0.465, "205, 130, 255", 2],
    [0.56, "135, 85, 255", 0],
    [0.67, "111, 71, 255", 0],
];
const FRAME_INTERVAL = 1000 / 30;
const GLYPH_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const NEAR_FONT = `700 11px ${GLYPH_FONT}`;
const FAR_FONT = `700 9px ${GLYPH_FONT}`;
const POINTER_RADIUS = 120;

function buildStreams(width, height, scale, glow) {
    const span = Math.min(width * 0.78, Math.max(width / 2, 385) - 64);
    const originY = height / 2;
    glow.canvas.width = Math.ceil(span * scale);
    glow.canvas.height = Math.ceil(height * scale);
    glow.setTransform(scale, 0, 0, scale, 0, 0);

    return STREAMS.map(([offset, color, rows]) => {
        const spread = offset * height;
        const path = new Path2D();
        path.moveTo(0, originY + spread);
        path.quadraticCurveTo(span / 2, originY + spread * 0.09, span, originY);

        const ribbon = glow.createLinearGradient(0, 0, span, 0);
        ribbon.addColorStop(0, `rgba(${color}, 0.82)`);
        ribbon.addColorStop(0.47, `rgb(${color})`);
        ribbon.addColorStop(1, `rgba(${color}, 0)`);

        glow.strokeStyle = ribbon;
        glow.filter = `blur(${(rows ? 15 : 5) * scale}px)`;
        glow.lineWidth = rows ? 30 : 5;
        glow.globalAlpha = rows ? 0.31 : 0.15;
        glow.stroke(path);
        glow.filter = `blur(${3 * scale}px)`;
        glow.lineWidth = rows ? 5 : 2;
        glow.globalAlpha = rows ? 0.71 : 0.28;
        glow.stroke(path);
        glow.filter = "none";
        glow.lineWidth = rows ? 1.25 : 0.75;
        glow.globalAlpha = rows ? 0.85 : 0.33;
        glow.stroke(path);

        return { path, color, rows, span, originY, spread };
    });
}

function AsciiStreamBackground() {
    const canvasRef = useRef(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d", { alpha: true });
        const glow = document.createElement("canvas").getContext("2d");

        if (!context || !glow) return undefined;

        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const narrowScreen = window.matchMedia("(max-width: 480px)");
        const staticFrame = () => reducedMotion.matches || narrowScreen.matches;
        const pointer = { x: -1000, y: -1000 };
        let animationFrame = 0;
        let lastFrame = 0;
        let width = 0;
        let height = 0;
        let scale = 1;
        let streams = [];

        const draw = (time = 0) => {
            if (!width || !height) return;

            context.clearRect(0, 0, width, height);
            context.drawImage(glow.canvas, 0, 0, glow.canvas.width / scale, glow.canvas.height / scale);
            let font;

            streams.forEach(({ path, color, rows, span, originY, spread }, streamIndex) => {
                if (!rows) return;

                const speed = 0.00009 + (streamIndex % 4) * 0.000012;
                const pulse = ((time * speed + streamIndex * 0.143) % 1) * 1.6 - 0.3;
                const radius = rows === 4 ? 0.29 : 0.21;
                const flare = context.createLinearGradient((pulse - radius) * span, 0, (pulse + radius) * span, 0);
                flare.addColorStop(0, `rgba(${color}, 0)`);
                flare.addColorStop(0.32, `rgba(${color}, 0.55)`);
                flare.addColorStop(0.53, rows === 4 ? "#dafaff" : "#f4e6ff");
                flare.addColorStop(0.69, `rgba(${color}, 0.85)`);
                flare.addColorStop(1, `rgba(${color}, 0)`);

                context.strokeStyle = flare;
                const intensity = Math.max(0, 1 - Math.max(0, pulse - 0.45) * 1.8);
                // The cached ribbons supply the soft bloom without blurring every frame.
                context.globalAlpha = intensity * 0.08;
                context.lineWidth = rows === 4 ? 20 : 13;
                context.stroke(path);
                context.globalAlpha = intensity * 0.21;
                context.lineWidth = rows === 4 ? 9 : 6;
                context.stroke(path);
                context.globalAlpha = intensity * 0.98;
                context.lineWidth = rows === 4 ? 2.3 : 1.8;
                context.stroke(path);

                context.fillStyle = `rgb(${color})`;
                const glyphs = Math.ceil(span / 14);
                for (let row = 0; row < rows; row += 1) {
                    const phase = time * speed * 0.7 + streamIndex * 0.071 + row * 0.33 / glyphs;
                    for (let index = 0; index < glyphs; index += 1) {
                        const position = (index / glyphs + phase) % 1;
                        const inverse = 1 - position;
                        const x = span * position;
                        const rowOffset = (row - (rows - 1) / 2) * (6 + inverse * 7);
                        const y = originY + spread * inverse * (inverse + 0.18 * position) + rowOffset;
                        const highlight = Math.max(0, 1 - Math.abs(position - pulse) / radius);
                        const pointerDistanceSquared = (x - pointer.x) ** 2 + (y - pointer.y) ** 2;
                        const illuminate = pointerDistanceSquared < POINTER_RADIUS ** 2
                            ? 1 - Math.sqrt(pointerDistanceSquared) / POINTER_RADIUS
                            : 0;
                        const character = CHARACTERS[
                            (index * 13 + Math.floor(index / 4) * 7 + streamIndex * 11 + row * 3)
                            % CHARACTERS.length
                        ];

                        const glyphFont = position < 0.5 ? NEAR_FONT : FAR_FONT;
                        if (font !== glyphFont) {
                            context.font = glyphFont;
                            font = glyphFont;
                        }
                        context.globalAlpha = (0.24 + 0.54 * highlight + 0.22 * illuminate) * inverse;
                        context.fillText(character, x, y);
                    }
                }
            });

            context.globalAlpha = 1;
        };

        const resize = () => {
            width = Math.ceil(canvas.clientWidth);
            height = Math.ceil(canvas.clientHeight);
            scale = Math.min(window.devicePixelRatio, 1.5);
            canvas.width = Math.ceil(width * scale);
            canvas.height = Math.ceil(height * scale);
            context.setTransform(scale, 0, 0, scale, 0, 0);
            context.textAlign = "center";
            context.textBaseline = "middle";
            streams = buildStreams(width, height, scale, glow);
            draw(staticFrame() ? 0 : performance.now());
        };

        const animate = (time) => {
            const elapsed = time - lastFrame;
            if (elapsed >= FRAME_INTERVAL - 1) {
                draw(time);
                // Allow a millisecond of refresh jitter while retaining the 30 fps schedule.
                lastFrame += Math.floor((elapsed + 1) / FRAME_INTERVAL) * FRAME_INTERVAL;
            }
            animationFrame = requestAnimationFrame(animate);
        };

        const updateAnimation = () => {
            cancelAnimationFrame(animationFrame);
            if (document.hidden) return;
            draw(staticFrame() ? 0 : performance.now());
            if (!staticFrame()) {
                animationFrame = requestAnimationFrame(animate);
            }
        };

        const updatePointer = (event) => {
            if (staticFrame() || document.hidden) return;
            const bounds = canvas.getBoundingClientRect();
            pointer.x = event.clientX - bounds.left;
            pointer.y = event.clientY - bounds.top;
        };

        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(canvas);
        window.addEventListener("pointermove", updatePointer, { passive: true });
        document.addEventListener("visibilitychange", updateAnimation);
        reducedMotion.addEventListener("change", updateAnimation);
        narrowScreen.addEventListener("change", updateAnimation);
        updateAnimation();

        return () => {
            cancelAnimationFrame(animationFrame);
            resizeObserver.disconnect();
            window.removeEventListener("pointermove", updatePointer);
            document.removeEventListener("visibilitychange", updateAnimation);
            reducedMotion.removeEventListener("change", updateAnimation);
            narrowScreen.removeEventListener("change", updateAnimation);
        };
    }, []);

    return <canvas ref={canvasRef} className="login-ascii-stream" aria-hidden="true" />;
}

export default AsciiStreamBackground;
