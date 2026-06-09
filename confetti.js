/* ===========================================================================
 * Idea Vault — Confetti
 * Zero-dependency canvas confetti. Fires a celebratory burst, optionally
 * originating from a specific element (e.g. a high-scoring card).
 *
 *   Confetti.burst({ x, y, count, power })   // x,y in viewport px (optional)
 *   Confetti.fromElement(el)                 // burst centered on an element
 * ======================================================================== */

(function (global) {
  "use strict";

  const COLORS = [
    "#7c5cff", "#4f8cff", "#22c55e", "#f59e0b",
    "#ec4899", "#38bdf8", "#fde047", "#fb7185",
  ];

  let canvas, ctx, dpr = 1;
  let particles = [];
  let running = false;

  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement("canvas");
    canvas.id = "confetti-canvas";
    Object.assign(canvas.style, {
      position: "fixed",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
      zIndex: "9999",
    });
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d", { willReadFrequently: false });
    resize();
    window.addEventListener("resize", resize);
  }

  function resize() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function rand(min, max) { return min + Math.random() * (max - min); }

  function spawn(x, y, count, power) {
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(0.4, 1) * power;
      const isRibbon = Math.random() > 0.55;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed + rand(-1, 1),
        vy: Math.sin(angle) * speed - rand(2, 6),       // bias upward
        g: rand(0.12, 0.22),                            // gravity
        drag: rand(0.985, 0.995),
        size: isRibbon ? rand(5, 9) : rand(4, 7),
        ribbon: isRibbon,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        rot: rand(0, Math.PI * 2),
        vr: rand(-0.25, 0.25),
        wobble: rand(0, Math.PI * 2),
        vwobble: rand(0.05, 0.15),
        life: 0,
        ttl: rand(90, 150),
      });
    }
  }

  function tick() {
    if (!running) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life++;
      p.vy += p.g;
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.wobble += p.vwobble;
      p.x += p.vx + Math.cos(p.wobble) * 0.6;
      p.y += p.vy;
      p.rot += p.vr;

      const fadeStart = p.ttl * 0.6;
      const alpha = p.life > fadeStart
        ? Math.max(0, 1 - (p.life - fadeStart) / (p.ttl - fadeStart))
        : 1;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.ribbon) {
        ctx.fillRect(-p.size / 2, -p.size, p.size, p.size * 2);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (p.life >= p.ttl || p.y > window.innerHeight + 40) {
        particles.splice(i, 1);
      }
    }

    if (particles.length) {
      requestAnimationFrame(tick);
    } else {
      running = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function start() {
    if (running) return;
    running = true;
    requestAnimationFrame(tick);
  }

  /* ---------------------- Public API ---------------------- */
  function burst(opts) {
    opts = opts || {};
    // Respect users who prefer no motion.
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    ensureCanvas();
    const x = opts.x != null ? opts.x : window.innerWidth / 2;
    const y = opts.y != null ? opts.y : window.innerHeight / 3;
    const count = opts.count || 90;
    const power = opts.power || 9;

    // Two staggered pops feel richer than one.
    spawn(x, y, Math.round(count * 0.65), power);
    setTimeout(() => { spawn(x, y, Math.round(count * 0.35), power * 0.8); start(); }, 90);
    start();
  }

  function fromElement(el, opts) {
    if (!el) return burst(opts);
    const r = el.getBoundingClientRect();
    burst(Object.assign({
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
    }, opts || {}));
  }

  global.Confetti = { burst, fromElement };
})(typeof window !== "undefined" ? window : this);
