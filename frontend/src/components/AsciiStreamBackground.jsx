import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

const GLYPHS = "0123456789ABCDEF<>+*:.";
const GLYPH_WIDTH = 10;
const GLYPH_HEIGHT = 16;
const STREAM_OFFSETS = [-0.57, -0.45, -0.34, -0.23, -0.13, -0.045, 0.04, 0.13, 0.24, 0.36, 0.49];
const COLORS = ["#7764ff", "#a585ff", "#728cfc", "#b89aff"];
const CENTER_SPREAD = 0.09;
const SCATTER_SPEED = 2 / 3;

function makeGlyphAtlas(fontFamily, color) {
    const atlas = document.createElement("canvas");
    atlas.width = GLYPHS.length * GLYPH_WIDTH;
    atlas.height = GLYPH_HEIGHT;
    const context = atlas.getContext("2d");
    context.font = `11px ${fontFamily}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = color;

    for (let index = 0; index < GLYPHS.length; index += 1) {
        context.fillText(GLYPHS[index], (index + 0.5) * GLYPH_WIDTH, GLYPH_HEIGHT / 2);
    }
    return atlas;
}

function drawGlow(context, { inlet, outlet, center, lanes, scale }) {
    for (const [index, lane] of lanes.entries()) {
        const path = new Path2D();
        const endY = center + lane.offset * CENTER_SPREAD;
        path.moveTo(0, center + lane.offset);
        path.quadraticCurveTo(inlet / 2, endY, inlet, endY);

        const color = COLORS[index % COLORS.length];
        context.strokeStyle = color;
        context.shadowColor = color;
        context.shadowBlur = 22 * scale;
        context.globalAlpha = 0.1;
        context.lineWidth = 10 - index % 3 * 2;
        context.stroke(path);

        context.shadowBlur = 8 * scale;
        context.globalAlpha = 0.25;
        context.lineWidth = 2.8;
        context.stroke(path);

        context.shadowBlur = 0;
        context.globalAlpha = 0.5;
        context.lineWidth = 0.85;
        context.stroke(path);
    }

    const radius = 84;
    const halo = context.createRadialGradient(outlet, center, 0, outlet, center, radius);
    halo.addColorStop(0, "rgb(137 110 255 / 0.24)");
    halo.addColorStop(1, "rgb(137 110 255 / 0)");
    context.globalAlpha = 1;
    context.fillStyle = halo;
    context.fillRect(outlet, center - radius, radius, radius * 2);
}

function makeScatter(span, height) {
    const count = Math.min(112, Math.max(34, Math.round(span / 4)));
    const spread = Math.min(height * 0.52, Math.max(span * 0.92, 128));

    return Array.from({ length: count }, (_, index) => ({
        phase: (index * 0.61803398875) % 1,
        lifetime: 1450 + (index * 517) % 2050,
        distance: span * (0.41 + ((index * 41) % 101) / 171),
        rise: spread * (((index * 67) % 101) / 50 - 1),
        origin: (index % 13 - 6) * 2.2,
        size: 0.62 + ((index * 17) % 23) / 56,
        glyph: (index * 13) % GLYPHS.length,
    }));
}

function drawStream(context, { width, height, inlet, outlet, center, lanes, scatter, atlas }, elapsed) {
    context.clearRect(0, 0, width, height);

    for (const { offset, speed, phase, sequence, spacing } of lanes) {
        const travel = elapsed * speed / spacing + phase;
        const passed = Math.floor(travel);
        const shift = (travel - passed) * spacing;

        for (let slot = -1; slot * spacing < inlet; slot += 1) {
            const x = slot * spacing + shift;
            const remaining = 1 - x / inlet;
            const y = center + offset * (CENTER_SPREAD + (1 - CENTER_SPREAD) * remaining * remaining);
            const symbol = ((slot - passed + sequence) * 13) % GLYPHS.length;
            const glyph = (symbol + GLYPHS.length) % GLYPHS.length;
            const opacity = 0.36 + (glyph % 7) * 0.095;

            context.globalAlpha = opacity * Math.min(1, 0.52 + remaining);
            context.drawImage(
                atlas, glyph * GLYPH_WIDTH, 0, GLYPH_WIDTH, GLYPH_HEIGHT,
                x - GLYPH_WIDTH / 2, y - GLYPH_HEIGHT - 1, GLYPH_WIDTH, GLYPH_HEIGHT,
            );
        }
    }

    for (const { phase, lifetime, distance, rise, origin, size, glyph } of scatter) {
        const age = (elapsed / lifetime + phase) % 1;
        const travel = age * SCATTER_SPEED;
        const x = outlet + distance * travel * (1.35 - 0.35 * age);
        const y = center + origin + rise * travel * (0.65 + 0.35 * age);
        const glyphWidth = GLYPH_WIDTH * size;
        const glyphHeight = GLYPH_HEIGHT * size;

        context.globalAlpha = Math.min(1, age * 24) * (1 - age) * 0.95;
        context.drawImage(
            atlas, glyph * GLYPH_WIDTH, 0, GLYPH_WIDTH, GLYPH_HEIGHT,
            x - glyphWidth / 2, y - glyphHeight / 2, glyphWidth, glyphHeight,
        );
    }
}

export default function AsciiStreamBackground({ cardRef }) {
    const guidesRef = useRef(null);
    const glyphsRef = useRef(null);
    const setAnimationPaused = useRef(null);
    const [paused, setPaused] = useState(false);

    useEffect(() => {
        const guides = guidesRef.current;
        const glyphs = glyphsRef.current;
        const card = cardRef.current;
        const guideContext = guides.getContext("2d");
        const glyphContext = glyphs.getContext("2d");
        if (!guideContext || !glyphContext) return;

        const theme = getComputedStyle(glyphs);
        const atlas = makeGlyphAtlas(theme.getPropertyValue("--font-family-mono"), "#e0dcff");
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        let scene;
        let inView = false;
        let userPaused = false;
        let frame = null;
        let lastFrame;
        let elapsed = 0;

        function animate(time) {
            if (lastFrame !== undefined) elapsed += Math.min(time - lastFrame, 50);
            lastFrame = time;
            drawStream(glyphContext, scene, elapsed);
            frame = requestAnimationFrame(animate);
        }

        function syncAnimation() {
            const shouldAnimate = scene && inView && !document.hidden && !reducedMotion.matches && !userPaused;
            if (shouldAnimate && frame === null) {
                lastFrame = undefined;
                frame = requestAnimationFrame(animate);
            } else if (!shouldAnimate && frame !== null) {
                cancelAnimationFrame(frame);
                frame = null;
            }
        }

        function resize() {
            const { clientWidth: width, clientHeight: height } = glyphs;
            const scale = Math.min(window.devicePixelRatio, 1.5);
            if (!width || !height) {
                scene = undefined;
                syncAnimation();
                return;
            }
            const inlet = card.offsetLeft + 18;
            const outlet = card.offsetLeft + card.offsetWidth - 4;
            if (scene?.width === width && scene.height === height && scene.scale === scale
                && scene.inlet === inlet && scene.outlet === outlet) return;

            scene = {
                width, height, scale, atlas, inlet, outlet,
                center: height / 2,
                lanes: STREAM_OFFSETS.map((offset, index) => ({
                    offset: Math.min(height, inlet * 9) * offset,
                    speed: 0.041 + index % 4 * 0.008,
                    spacing: Math.max(inlet / 24, 17) + index % 3 * 3,
                    phase: index * 0.37,
                    sequence: index * 7,
                })),
                scatter: makeScatter(width - outlet, height),
            };

            guides.width = Math.ceil(width * scale);
            guides.height = Math.ceil(height * scale);
            guideContext.setTransform(scale, 0, 0, scale, 0, 0);
            // Keep the animated layer at CSS pixel resolution to limit the cost every frame.
            glyphs.width = width;
            glyphs.height = height;
            drawGlow(guideContext, scene);
            drawStream(glyphContext, scene, elapsed);
            syncAnimation();
        }

        const resizeObserver = new ResizeObserver(resize);
        const intersectionObserver = new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting;
            syncAnimation();
        });
        setAnimationPaused.current = (nextPaused) => {
            userPaused = nextPaused;
            syncAnimation();
        };
        resize();
        resizeObserver.observe(glyphs);
        resizeObserver.observe(card);
        intersectionObserver.observe(glyphs);
        document.addEventListener("visibilitychange", syncAnimation);
        reducedMotion.addEventListener("change", syncAnimation);

        return () => {
            setAnimationPaused.current = null;
            if (frame !== null) cancelAnimationFrame(frame);
            resizeObserver.disconnect();
            intersectionObserver.disconnect();
            document.removeEventListener("visibilitychange", syncAnimation);
            reducedMotion.removeEventListener("change", syncAnimation);
        };
    }, [cardRef]);

    const motionLabel = paused ? "Resume background animation" : "Pause background animation";

    return (
        <>
            <div className="login-art" aria-hidden="true">
                <canvas ref={guidesRef} className="login-ascii-guides" />
                <canvas ref={glyphsRef} className="login-ascii-stream" />
            </div>
            <button
                className="login-motion-button"
                type="button"
                aria-label={motionLabel}
                title={motionLabel}
                onClick={() => {
                    setAnimationPaused.current?.(!paused);
                    setPaused(!paused);
                }}
            >
                {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
            </button>
        </>
    );
}
