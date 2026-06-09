/* ===========================================================================
 * Idea Vault — Daily Idea Challenge
 * Surfaces ONE creative prompt per day to spark fresh thinking.
 *
 *  - Deterministic offline pool → same prompt all day, rotates by date.
 *  - If a Claude key is present, fetches a fresh AI prompt (cached for the day).
 *  - Persists today's prompt in localStorage so it's stable across reloads.
 *
 *   DailyChallenge.init({ onUse })   → mount the banner + wire actions
 * ======================================================================== */

(function (global) {
  "use strict";

  const STORE = "idea-vault:daily-challenge";

  // Curated fallback pool — works fully offline. ~30 prompts keep it fresh
  // for a month before any repeat.
  const POOL = [
    "What everyday annoyance could you remove with a tiny app?",
    "Reimagine a boring tool from your job as something people love to use.",
    "What would you build if you had a team of 100 AI agents for a week?",
    "Combine two unrelated hobbies into one product.",
    "What's a service that should exist in your city but doesn't?",
    "Design something that makes a 10-minute task feel delightful.",
    "What could you automate that you do every single morning?",
    "Invent a product for your 70-year-old self.",
    "What would a 'Netflix for ___' look like in an industry you know?",
    "Turn a frustrating customer experience into a startup.",
    "What's a creative project you could finish in one weekend?",
    "Imagine an app that only works offline — what would it do?",
    "What could schools teach with a game instead of a textbook?",
    "Design a tool that helps people make one better decision a day.",
    "What would you create if it had to help 1 million people?",
    "Pick a physical object near you — how would you make it 'smart'?",
    "What's a subscription you'd happily pay $5/month for that doesn't exist?",
    "Reinvent the to-do list for people who hate to-do lists.",
    "What could AI write for you that you waste hours on weekly?",
    "Design a community for a niche hobby you secretly love.",
    "What would make remote work feel less lonely?",
    "Build something that turns a bad habit into a good one.",
    "What's a 'boring' business that could be 10x better with software?",
    "Imagine a marketplace for something usually given away free.",
    "What would you invent to help your past self 5 years ago?",
    "Design an app that gets people outside more often.",
    "What creative work could you sell as a digital download?",
    "Turn your most-used spreadsheet into a real product.",
    "What would a 'calm' version of social media look like?",
    "Invent a tool that makes learning a new skill addictive.",
  ];

  /* ---------------------- Date helpers ---------------------- */
  function todayKey() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // Stable day index → deterministic pool pick (same prompt all day).
  function dayIndex() {
    const d = new Date();
    const epochDay = Math.floor(
      Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000
    );
    return epochDay;
  }

  function offlinePrompt(offset) {
    const idx = (dayIndex() + (offset || 0)) % POOL.length;
    return POOL[(idx + POOL.length) % POOL.length];
  }

  /* ---------------------- Persistence ---------------------- */
  function loadStored() {
    try { return JSON.parse(localStorage.getItem(STORE) || "null"); }
    catch (_) { return null; }
  }
  function store(obj) {
    try { localStorage.setItem(STORE, JSON.stringify(obj)); } catch (_) {}
  }

  // Return today's prompt: stored one if it's from today, else a fresh pick.
  function getToday() {
    const s = loadStored();
    if (s && s.date === todayKey() && s.prompt) return s;
    const fresh = { date: todayKey(), prompt: offlinePrompt(0), source: "offline", reroll: 0 };
    store(fresh);
    return fresh;
  }

  /* ---------------------- AI prompt (optional) ---------------------- */
  async function tryClaudePrompt() {
    if (!global.ClaudeAI || !global.ClaudeAI.hasKey() || !global.ClaudeAI.dailyPrompt) return null;
    try {
      const p = await global.ClaudeAI.dailyPrompt();
      return (p && p.trim()) ? p.trim() : null;
    } catch (_) { return null; }
  }

  /* ---------------------- UI ---------------------- */
  let els = {};
  let onUseCb = null;

  function mount() {
    const host = document.getElementById("daily-challenge");
    if (!host) return;
    host.innerHTML = `
      <div class="dc-inner">
        <div class="dc-icon">🎯</div>
        <div class="dc-main">
          <div class="dc-label">Daily Idea Challenge <span class="dc-badge" id="dc-source"></span></div>
          <div class="dc-prompt" id="dc-prompt">…</div>
        </div>
        <div class="dc-actions">
          <button class="dc-use" id="dc-use">✨ Use this prompt</button>
          <button class="dc-reroll" id="dc-reroll" title="Get another prompt">↻</button>
        </div>
      </div>`;
    els = {
      prompt: document.getElementById("dc-prompt"),
      source: document.getElementById("dc-source"),
      use: document.getElementById("dc-use"),
      reroll: document.getElementById("dc-reroll"),
    };

    els.use.addEventListener("click", () => {
      const text = els.prompt.textContent.trim();
      if (onUseCb && text) onUseCb(text);
    });
    els.reroll.addEventListener("click", reroll);
  }

  function paint(data, animate) {
    if (!els.prompt) return;
    if (animate) {
      els.prompt.classList.remove("dc-pop");
      void els.prompt.offsetWidth;
      els.prompt.classList.add("dc-pop");
    }
    els.prompt.textContent = data.prompt;
    els.source.textContent = data.source === "ai" ? "AI" : "today";
    els.source.className = "dc-badge" + (data.source === "ai" ? " dc-badge--ai" : "");
  }

  function reroll() {
    const cur = getToday();
    const next = { ...cur, reroll: (cur.reroll || 0) + 1 };
    // Try AI first if available; otherwise advance through the offline pool.
    els.reroll.classList.add("dc-spin");
    tryClaudePrompt().then((aiPrompt) => {
      if (aiPrompt) { next.prompt = aiPrompt; next.source = "ai"; }
      else { next.prompt = offlinePrompt(next.reroll); next.source = "offline"; }
      store(next);
      paint(next, true);
    }).finally(() => {
      setTimeout(() => els.reroll.classList.remove("dc-spin"), 500);
    });
  }

  function init(opts) {
    onUseCb = (opts && opts.onUse) || null;
    mount();
    const data = getToday();
    paint(data, false);

    // If a Claude key exists and we haven't upgraded to an AI prompt today,
    // fetch one quietly in the background and swap it in.
    if (data.source !== "ai" && global.ClaudeAI && global.ClaudeAI.hasKey()) {
      tryClaudePrompt().then((aiPrompt) => {
        if (!aiPrompt) return;
        const upgraded = { ...getToday(), prompt: aiPrompt, source: "ai" };
        store(upgraded);
        paint(upgraded, true);
      });
    }
  }

  global.DailyChallenge = { init, getToday };
})(typeof window !== "undefined" ? window : this);
