/* ===========================================================================
 * Idea Vault — App
 * UI orchestration, state, persistence (localStorage), kanban rendering.
 * ======================================================================== */

(function () {
  "use strict";

  const STORE_KEY = "idea-vault:ideas";
  const THEME_KEY = "idea-vault:theme";

  // Category metadata: order, label, emoji, CSS color var.
  const CATEGORIES = {
    startup:  { label: "Startup",  emoji: "🚀", color: "var(--c-startup)" },
    tech:     { label: "Tech",     emoji: "⚙️", color: "var(--c-tech)" },
    creative: { label: "Creative", emoji: "🎨", color: "var(--c-creative)" },
    personal: { label: "Personal", emoji: "🌱", color: "var(--c-personal)" },
  };
  const CAT_ORDER = ["startup", "tech", "creative", "personal"];

  const SAMPLES = [
    "A SaaS platform that auto-summarizes long meeting recordings into action items with AI",
    "Build a simple morning routine habit tracker for myself with daily streaks",
    "Write a sci-fi novel about a colony ship where the AI develops emotions",
    "An open source CLI tool that converts any API into a typed client library",
    "A marketplace connecting local farmers directly with restaurants, subscription based",
    "Learn to paint with watercolors on weekends as a relaxing hobby",
    "A neural network that predicts global climate patterns to help save lives at scale",
    "Design a minimalist comic series about a wandering robot photographer",
  ];

  // ---- State ----
  let ideas = load();
  let activeFilter = "all";
  let sortMode = "newest";

  // IDs of cards that should play the entrance animation on next render.
  let enteringIds = new Set();
  // Idea that just earned a confetti celebration (fired after its card renders).
  let pendingConfettiId = null;

  // ---- DOM ----
  const $ = (id) => document.getElementById(id);
  const board = $("board");
  const input = $("idea-input");
  const addBtn = $("add-btn");
  const emptyState = $("empty-state");
  const statTotal = $("stat-total");
  const sortSelect = $("sort-select");
  const modal = $("modal");
  const modalBody = $("modal-body");

  /* ---------------------- Persistence ---------------------- */
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      // Backward-compat: ensure AI fields exist on older saved ideas.
      list.forEach((i) => {
        if (typeof i.aiStatus === "undefined") i.aiStatus = i.ai ? "done" : "idle";
        if (typeof i.ai === "undefined") i.ai = null;
        if (typeof i.aiError === "undefined") i.aiError = null;
      });
      return list;
    } catch (e) {
      console.warn("Failed to load ideas:", e);
      return [];
    }
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(ideas));
    } catch (e) {
      console.warn("Failed to save ideas:", e);
    }
  }

  /* ---------------------- Theme ---------------------- */
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || "dark";
    document.documentElement.setAttribute("data-theme", saved);
    updateThemeIcon(saved);
  }
  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
    updateThemeIcon(next);
  }
  function updateThemeIcon(theme) {
    const el = document.querySelector(".theme-icon");
    if (el) el.textContent = theme === "dark" ? "🌙" : "☀️";
  }

  /* ---------------------- Add / delete ---------------------- */
  function addIdea(text) {
    const trimmed = (text || "").trim();
    if (!trimmed) return;

    const analysis = window.IdeaAI.analyzeIdea(trimmed);
    const idea = {
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      text: trimmed,
      category: analysis.category,
      feasibility: analysis.feasibility,
      impact: analysis.impact,
      confidence: analysis.confidence,
      reasons: analysis.reasons,
      createdAt: Date.now(),
      ai: null,            // Claude analysis result
      aiStatus: "idle",    // idle | loading | done | error | no-key
      aiError: null,
    };
    ideas.unshift(idea);
    save();

    // Flag this card for the entrance animation, and queue confetti if it's
    // a standout feasibility score (>8).
    enteringIds.add(idea.id);
    if (idea.feasibility > 8) pendingConfettiId = idea.id;

    render();

    // Kick off Claude enrichment asynchronously (card already visible).
    runClaude(idea.id);
  }

  /* ---------------------- Claude enrichment ---------------------- */
  function getIdea(id) {
    return ideas.find((i) => i.id === id);
  }

  async function runClaude(id) {
    const idea = getIdea(id);
    if (!idea) return;

    if (!window.ClaudeAI || !window.ClaudeAI.hasKey()) {
      idea.aiStatus = "no-key";
      save();
      patchCard(id);
      return;
    }

    idea.aiStatus = "loading";
    idea.aiError = null;
    patchCard(id);

    try {
      const result = await window.ClaudeAI.enrichIdea(idea.text);
      const cur = getIdea(id);
      if (!cur) return; // deleted while loading
      cur.ai = result;
      cur.aiStatus = "done";
      save();
      patchCard(id);
    } catch (e) {
      const cur = getIdea(id);
      if (!cur) return;
      cur.aiStatus = e.code === "NO_KEY" ? "no-key" : "error";
      cur.aiError = e.message || "Request failed";
      save();
      patchCard(id);
    }
  }

  // Re-analyze every idea that hasn't been enriched yet (after key is set).
  function runClaudePending() {
    ideas
      .filter((i) => i.aiStatus !== "done" && i.aiStatus !== "loading")
      .forEach((i) => runClaude(i.id));
  }

  // Update a single card in place (preserves expand state of others).
  function patchCard(id) {
    const idea = getIdea(id);
    const el = board.querySelector(`.card[data-id="${id}"]`);
    if (!idea || !el) { render(); return; }
    const wasOpen = el.classList.contains("card--open");
    el.outerHTML = cardHtml(idea, wasOpen);
  }

  function deleteIdea(id) {
    ideas = ideas.filter((i) => i.id !== id);
    save();
    render();
  }

  function clearAll() {
    if (!ideas.length) return;
    if (!confirm("Delete all ideas? This cannot be undone.")) return;
    ideas = [];
    save();
    render();
  }

  function seed() {
    SAMPLES.forEach((s) => {
      const a = window.IdeaAI.analyzeIdea(s);
      const id = Date.now() + "-" + Math.random().toString(36).slice(2, 7);
      enteringIds.add(id); // play entrance animation for each sample
      ideas.push({
        id,
        text: s, category: a.category, feasibility: a.feasibility,
        impact: a.impact, confidence: a.confidence, reasons: a.reasons,
        createdAt: Date.now() - Math.floor(Math.random() * 1e6),
        ai: null, aiStatus: "idle", aiError: null,
      });
    });
    save();
    render();
    // Enrich samples too, if a key is configured.
    if (window.ClaudeAI && window.ClaudeAI.hasKey()) runClaudePending();
  }

  /* ---------------------- Sorting / filtering ---------------------- */
  function sortIdeas(list) {
    const copy = [...list];
    switch (sortMode) {
      case "feasibility": return copy.sort((a, b) => b.feasibility - a.feasibility);
      case "impact":      return copy.sort((a, b) => b.impact - a.impact);
      case "combined":    return copy.sort((a, b) => (b.feasibility + b.impact) - (a.feasibility + a.impact));
      default:            return copy.sort((a, b) => b.createdAt - a.createdAt);
    }
  }

  /* ---------------------- Rendering ---------------------- */
  function scoreColor(v) {
    if (v >= 8) return "#22c55e";
    if (v >= 5) return "#f59e0b";
    return "#ef4444";
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function cardHtml(idea, open) {
    const cat = CATEGORIES[idea.category];
    const isOpen = !!open;
    return `
      <div class="card${isOpen ? " card--open" : ""}" data-id="${idea.id}" style="--cat-color:${cat.color}">
        <button class="card-del" data-del="${idea.id}" title="Delete">✕</button>
        <p class="card-text">${escapeHtml(idea.text)}</p>
        <div class="card-scores">
          ${scoreBlock("Feasibility", idea.feasibility)}
          ${scoreBlock("Impact", idea.impact)}
        </div>
        <span class="confidence-tag">${idea.confidence}% confidence</span>
        ${aiSectionHtml(idea, isOpen)}
      </div>`;
  }

  // The expandable Claude analysis block at the bottom of each card.
  function aiSectionHtml(idea, isOpen) {
    const status = idea.aiStatus || "idle";

    // Header summary line depends on status.
    let summary, badge, clickable = true;
    switch (status) {
      case "loading":
        summary = "Analyzing with Claude…";
        badge = `<span class="ai-spinner"></span>`;
        clickable = false;
        break;
      case "done":
        summary = idea.ai && idea.ai.name ? escapeHtml(idea.ai.name) : "AI analysis";
        badge = `<span class="ai-chevron">▾</span>`;
        break;
      case "error":
        summary = "Claude analysis failed — tap to retry";
        badge = `<span class="ai-retry" data-retry="${idea.id}">↻</span>`;
        break;
      case "no-key":
        summary = "Connect Claude for AI analysis";
        badge = `<span class="ai-chevron">⚙</span>`;
        break;
      default:
        summary = "AI analysis";
        badge = `<span class="ai-chevron">▾</span>`;
    }

    const body = status === "done" ? aiBodyHtml(idea.ai)
      : status === "error" ? `<div class="ai-msg ai-msg--err">${escapeHtml(idea.aiError || "Request failed")}</div>`
      : status === "no-key" ? `<div class="ai-msg">Add your Anthropic API key in ⚙️ Settings to generate a name, next steps and competitor warning.</div>`
      : "";

    return `
      <div class="ai-section ai-${status}${isOpen ? " open" : ""}">
        <button class="ai-toggle" data-ai-toggle="${idea.id}" ${clickable ? "" : "disabled"}>
          <span class="ai-spark">✨</span>
          <span class="ai-summary">${summary}</span>
          ${badge}
        </button>
        <div class="ai-body">${body}</div>
      </div>`;
  }

  function aiBodyHtml(ai) {
    if (!ai) return "";
    const steps = (ai.steps || []).map((s, i) =>
      `<li><span class="ai-step-num">${i + 1}</span>${escapeHtml(s)}</li>`).join("");
    const comp = ai.competitor || {};
    const compClass = comp.exists ? "ai-warn ai-warn--exists" : "ai-warn ai-warn--novel";
    const compIcon = comp.exists ? "⚠️" : "✅";
    const compTitle = comp.exists ? "Existing solution / competitor" : "Looks novel";
    return `
      <div class="ai-block">
        <div class="ai-block-title">🎯 Next steps</div>
        <ol class="ai-steps">${steps}</ol>
      </div>
      <div class="ai-block">
        <div class="${compClass}">
          <div class="ai-warn-head">${compIcon} ${compTitle}</div>
          <div class="ai-warn-note">${escapeHtml(comp.note || "")}</div>
        </div>
      </div>`;
  }

  function scoreBlock(label, val) {
    const color = scoreColor(val);
    return `
      <div class="score">
        <div class="score-label">${label}</div>
        <div class="score-bar"><div class="score-fill" style="width:${val * 10}%;background:${color}"></div></div>
        <div class="score-val" style="color:${color}">${val}/10</div>
      </div>`;
  }

  // Capture current on-screen positions of every card (for FLIP animation).
  function capturePositions() {
    const map = new Map();
    board.querySelectorAll(".card").forEach((el) => {
      map.set(el.getAttribute("data-id"), el.getBoundingClientRect());
    });
    return map;
  }

  // FLIP: given the "first" positions, invert+play each surviving card so it
  // glides from where it was to where it now is. New cards pop in instead.
  function playTransitions(firstRects) {
    const reduce = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let enterIndex = 0;
    board.querySelectorAll(".card").forEach((el) => {
      const id = el.getAttribute("data-id");

      // Brand-new card → entrance animation (staggered when many appear).
      if (enteringIds.has(id)) {
        if (!reduce) {
          el.style.setProperty("--enter-delay", (enterIndex++ * 55) + "ms");
          el.classList.add("card--enter");
          el.addEventListener("animationend", function done() {
            el.classList.remove("card--enter");
            el.style.removeProperty("--enter-delay");
            el.removeEventListener("animationend", done);
          });
        }
        return;
      }

      // Existing card that moved → FLIP glide.
      const first = firstRects.get(id);
      if (!first || reduce) return;
      const last = el.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

      el.style.transition = "none";
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      // Force reflow so the starting transform is committed.
      void el.offsetWidth;
      el.classList.add("card--flip");
      el.style.transition = "";
      el.style.transform = "";
      el.addEventListener("transitionend", function done() {
        el.classList.remove("card--flip");
        el.removeEventListener("transitionend", done);
      });
    });

    enteringIds.clear();

    // Fire confetti from the freshly-rendered standout card.
    if (pendingConfettiId) {
      const el = board.querySelector(`.card[data-id="${pendingConfettiId}"]`);
      if (el && window.Confetti) {
        el.classList.add("card--celebrate");
        Confetti.fromElement(el, { count: 110, power: 11 });
        setTimeout(() => el.classList.remove("card--celebrate"), 900);
      }
      pendingConfettiId = null;
    }
  }

  function render() {
    // Stats
    statTotal.textContent = ideas.length + (ideas.length === 1 ? " idea" : " ideas");

    // Empty state
    const hasAny = ideas.length > 0;
    emptyState.hidden = hasAny;
    board.style.display = hasAny ? "" : "none";
    if (!hasAny) { board.innerHTML = ""; return; }

    // FLIP step 1 — record where everything is *before* we re-render.
    const firstRects = capturePositions();

    const visibleCats = activeFilter === "all" ? CAT_ORDER : [activeFilter];

    board.innerHTML = visibleCats.map((catKey) => {
      const cat = CATEGORIES[catKey];
      const items = sortIdeas(ideas.filter((i) => i.category === catKey));
      const cards = items.length
        ? items.map((i) => cardHtml(i)).join("")
        : `<div class="col-empty">No ${cat.label.toLowerCase()} ideas yet</div>`;
      return `
        <section class="column" data-cat="${catKey}">
          <div class="column-head">
            <div class="column-title">
              <span class="column-dot" style="background:${cat.color}"></span>
              ${cat.emoji} ${cat.label}
            </div>
            <span class="column-count">${items.length}</span>
          </div>
          <div class="cards">${cards}</div>
        </section>`;
    }).join("");

    // Single-column filter looks better not stretched full width
    board.style.gridTemplateColumns = activeFilter === "all" ? "" : "repeat(auto-fill, minmax(280px, 1fr))";

    // FLIP step 2 — animate from old positions to new ones.
    playTransitions(firstRects);
  }

  /* ---------------------- Modal ---------------------- */
  let activeModalId = null;

  function openModal(idea) {
    activeModalId = idea.id;
    renderModal(idea);
    modal.hidden = false;
  }

  function renderModal(idea) {
    const cat = CATEGORIES[idea.category];
    modalBody.innerHTML = `
      <span class="modal-cat" style="background:${cat.color}">${cat.emoji} ${cat.label}</span>
      <p class="modal-idea">${escapeHtml(idea.text)}</p>
      <div class="modal-metrics">
        <div class="metric">
          <div class="metric-num" style="color:${scoreColor(idea.feasibility)}">${idea.feasibility}</div>
          <div class="metric-lbl">Feasibility</div>
        </div>
        <div class="metric">
          <div class="metric-num" style="color:${scoreColor(idea.impact)}">${idea.impact}</div>
          <div class="metric-lbl">Impact</div>
        </div>
        <div class="metric">
          <div class="metric-num" style="color:var(--accent)">${idea.confidence}%</div>
          <div class="metric-lbl">Confidence</div>
        </div>
      </div>
      <div class="reasons-title">AI reasoning</div>
      <ul class="reasons">
        ${idea.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
      </ul>
      ${modalClaudeHtml(idea)}
      ${pitchHtml(idea)}`;
  }
  function closeModal() { modal.hidden = true; activeModalId = null; }

  // Claude analysis block for the detail modal (only when done).
  function modalClaudeHtml(idea) {
    if (idea.aiStatus !== "done" || !idea.ai) return "";
    const ai = idea.ai;
    return `
      <div class="modal-claude">
        <div class="reasons-title">✨ Claude analysis</div>
        <div class="modal-claude-name">${escapeHtml(ai.name || "")}</div>
        ${aiBodyHtml(ai)}
      </div>`;
  }

  /* ---------------------- Pitch Me This Idea ---------------------- */
  // Pitch state lives on the idea: pitchStatus (idle|loading|done|error|no-key),
  // pitch ({hook,problem,solution,cta}), pitchError.
  function pitchHtml(idea) {
    const status = idea.pitchStatus || "idle";
    const hasKey = window.ClaudeAI && window.ClaudeAI.hasKey();

    // Header with the signature button.
    let btnLabel, btnIcon, busy = false;
    if (status === "loading") { btnLabel = "Writing your pitch…"; btnIcon = `<span class="pitch-spinner"></span>`; busy = true; }
    else if (status === "done") { btnLabel = "Regenerate pitch"; btnIcon = "🎤"; }
    else { btnLabel = "Pitch Me This Idea"; btnIcon = "🎤"; }

    let body = "";
    if (status === "done" && idea.pitch) {
      const p = idea.pitch;
      const part = (cls, icon, label, text) => `
        <div class="pitch-part pitch-${cls}">
          <div class="pitch-part-label">${icon} ${label}</div>
          <div class="pitch-part-text">${escapeHtml(text)}</div>
        </div>`;
      body = `
        <div class="pitch-deck">
          <div class="pitch-quote-mark">“</div>
          ${part("hook", "🎯", "Hook", p.hook)}
          ${part("problem", "🔥", "Problem", p.problem)}
          ${part("solution", "💡", "Solution", p.solution)}
          ${part("cta", "🚀", "Call to action", p.cta)}
          <div class="pitch-foot">
            <span class="pitch-timer">⏱️ ~30-second investor pitch</span>
            <button class="pitch-copy" data-pitch-copy="${idea.id}">📋 Copy pitch</button>
          </div>
        </div>`;
    } else if (status === "error") {
      body = `<div class="pitch-msg pitch-msg--err">${escapeHtml(idea.pitchError || "Pitch generation failed.")} <b>Tap the button to retry.</b></div>`;
    } else if (status === "no-key" || (status === "idle" && !hasKey)) {
      body = `<div class="pitch-msg">Add your Anthropic API key in ⚙️ Settings to let Claude write a 30-second investor pitch — with a hook, problem, solution, and call to action.</div>`;
    } else if (status === "idle") {
      body = `<div class="pitch-msg pitch-msg--invite">Let Claude pitch this idea to investors in 30 seconds — structured as hook → problem → solution → call to action.</div>`;
    }

    const clickAttr = (status === "no-key" || (status === "idle" && !hasKey))
      ? `data-pitch-settings="1"` : `data-pitch="${idea.id}"`;

    return `
      <div class="pitch-section pitch-${status}">
        <button class="pitch-btn" ${clickAttr} ${busy ? "disabled" : ""}>
          <span class="pitch-btn-icon">${btnIcon}</span>
          <span class="pitch-btn-label">${btnLabel}</span>
          <span class="pitch-btn-sub">${status === "done" ? "" : "30-sec elevator pitch for investors"}</span>
        </button>
        ${body}
      </div>`;
  }

  async function runPitch(id) {
    const idea = getIdea(id);
    if (!idea) return;

    if (!window.ClaudeAI || !window.ClaudeAI.hasKey()) {
      idea.pitchStatus = "no-key";
      if (activeModalId === id) renderModal(idea);
      return;
    }

    idea.pitchStatus = "loading";
    idea.pitchError = null;
    if (activeModalId === id) renderModal(idea);

    try {
      const name = idea.ai && idea.ai.name ? idea.ai.name : "";
      const pitch = await window.ClaudeAI.pitchIdea(idea.text, name);
      const cur = getIdea(id);
      if (!cur) return;
      cur.pitch = pitch;
      cur.pitchStatus = "done";
      save();
      if (activeModalId === id) {
        renderModal(cur);
        // Subtle entrance animation on the freshly built deck.
        const deck = modalBody.querySelector(".pitch-deck");
        if (deck) {
          deck.querySelectorAll(".pitch-part").forEach((el, i) => {
            el.style.setProperty("--pi", i);
          });
        }
      }
    } catch (e) {
      const cur = getIdea(id);
      if (!cur) return;
      cur.pitchStatus = e.code === "NO_KEY" ? "no-key" : "error";
      cur.pitchError = e.message || "Request failed";
      if (activeModalId === id) renderModal(cur);
    }
  }

  function copyPitch(id) {
    const idea = getIdea(id);
    if (!idea || !idea.pitch) return;
    const p = idea.pitch;
    const text = `${p.hook}\n\n${p.problem}\n\n${p.solution}\n\n${p.cta}`;
    const btn = modalBody.querySelector(`[data-pitch-copy="${id}"]`);
    const done = () => { if (btn) { btn.textContent = "✓ Copied!"; setTimeout(() => { btn.textContent = "📋 Copy pitch"; }, 1600); } };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, cb) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (_) {}
    document.body.removeChild(ta);
    cb && cb();
  }

  /* ---------------------- Settings (Claude API key) ---------------------- */
  const settingsModal = $("settings-modal");

  function openSettings() {
    const keyInput = $("api-key-input");
    const modelInput = $("model-input");
    keyInput.value = window.ClaudeAI ? window.ClaudeAI.getKey() : "";
    modelInput.value = window.ClaudeAI ? window.ClaudeAI.getModel() : "";
    updateSettingsStatus();
    settingsModal.hidden = false;
    keyInput.focus();
  }
  function closeSettings() { settingsModal.hidden = true; }

  function updateSettingsStatus() {
    const el = $("settings-status");
    if (!el || !window.ClaudeAI) return;
    if (window.ClaudeAI.hasKey()) {
      el.textContent = "✅ Key connected";
      el.className = "settings-status settings-status--ok";
    } else {
      el.textContent = "○ No key — using offline scoring only";
      el.className = "settings-status";
    }
  }

  function saveSettings() {
    if (!window.ClaudeAI) return;
    const hadKey = window.ClaudeAI.hasKey();
    window.ClaudeAI.setKey($("api-key-input").value);
    window.ClaudeAI.setModel($("model-input").value || window.ClaudeAI.DEFAULT_MODEL);
    updateSettingsStatus();
    closeSettings();
    // If a key was just added, enrich any ideas still missing analysis
    // and refresh the daily challenge so it can upgrade to an AI prompt.
    if (window.ClaudeAI.hasKey()) {
      runClaudePending();
      if (window.DailyChallenge) initDailyChallenge();
    } else if (hadKey) {
      render(); // key removed — refresh card states
    }
  }

  function clearKey() {
    if (!window.ClaudeAI) return;
    window.ClaudeAI.setKey("");
    $("api-key-input").value = "";
    updateSettingsStatus();
    render();
  }

  /* ---------------------- Events ---------------------- */
  addBtn.addEventListener("click", () => {
    addIdea(input.value);
    input.value = "";
    input.focus();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      addBtn.click();
    }
  });

  // Board click delegation: delete, AI toggle/retry, or open detail.
  board.addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-del]");
    if (delBtn) {
      e.stopPropagation();
      deleteIdea(delBtn.getAttribute("data-del"));
      return;
    }

    // Retry a failed Claude call.
    const retryBtn = e.target.closest("[data-retry]");
    if (retryBtn) {
      e.stopPropagation();
      runClaude(retryBtn.getAttribute("data-retry"));
      return;
    }

    // Expand / collapse the AI analysis section.
    const aiToggle = e.target.closest("[data-ai-toggle]");
    if (aiToggle) {
      e.stopPropagation();
      const id = aiToggle.getAttribute("data-ai-toggle");
      const idea = getIdea(id);
      // No key → open settings instead of expanding empty content.
      if (idea && idea.aiStatus === "no-key") { openSettings(); return; }
      const section = aiToggle.closest(".ai-section");
      const cardEl = aiToggle.closest(".card");
      if (section) section.classList.toggle("open");
      if (cardEl) cardEl.classList.toggle("card--open", section.classList.contains("open"));
      return;
    }

    const card = e.target.closest(".card");
    if (card) {
      const idea = ideas.find((i) => i.id === card.getAttribute("data-id"));
      if (idea) openModal(idea);
    }
  });

  // Filters
  $("filters").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("chip--active"));
    chip.classList.add("chip--active");
    activeFilter = chip.getAttribute("data-filter");
    render();
  });

  // Pointer-following glow on cards (updates --mx/--my for the radial highlight).
  let glowQueued = false, lastGlow = null;
  board.addEventListener("pointermove", (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    lastGlow = { card, x: e.clientX, y: e.clientY };
    if (glowQueued) return;
    glowQueued = true;
    requestAnimationFrame(() => {
      glowQueued = false;
      if (!lastGlow) return;
      const r = lastGlow.card.getBoundingClientRect();
      lastGlow.card.style.setProperty("--mx", (lastGlow.x - r.left) + "px");
      lastGlow.card.style.setProperty("--my", (lastGlow.y - r.top) + "px");
    });
  });

  sortSelect.addEventListener("change", () => { sortMode = sortSelect.value; render(); });

  $("theme-toggle").addEventListener("click", toggleTheme);
  $("seed-btn").addEventListener("click", seed);
  $("seed-inline").addEventListener("click", seed);
  $("clear-btn").addEventListener("click", clearAll);

  // Export
  function exportGuard() {
    if (!ideas.length) {
      alert("No ideas to export yet — add a few first!");
      return false;
    }
    return true;
  }
  $("export-pdf").addEventListener("click", () => {
    if (exportGuard() && window.IdeaExport) IdeaExport.toPDF(sortIdeas(ideas));
  });
  $("export-csv").addEventListener("click", () => {
    if (exportGuard() && window.IdeaExport) IdeaExport.toCSV(sortIdeas(ideas));
  });

  // Settings
  $("settings-btn").addEventListener("click", openSettings);
  $("settings-close").addEventListener("click", closeSettings);
  $("api-key-save").addEventListener("click", saveSettings);
  $("api-key-clear").addEventListener("click", clearKey);
  settingsModal.addEventListener("click", (e) => { if (e.target === settingsModal) closeSettings(); });

  // Modal close
  $("modal-close").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });

  // In-modal actions: pitch / regenerate / copy / connect-key.
  modalBody.addEventListener("click", (e) => {
    const settingsBtn = e.target.closest("[data-pitch-settings]");
    if (settingsBtn) { openSettings(); return; }

    const copyBtn = e.target.closest("[data-pitch-copy]");
    if (copyBtn) { copyPitch(copyBtn.getAttribute("data-pitch-copy")); return; }

    const pitchBtn = e.target.closest("[data-pitch]");
    if (pitchBtn) { runPitch(pitchBtn.getAttribute("data-pitch")); return; }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeModal(); closeSettings(); }
  });

  /* ---------------------- Daily Idea Challenge ---------------------- */
  function initDailyChallenge() {
    if (!window.DailyChallenge) return;
    DailyChallenge.init({
      onUse: (promptText) => {
        // Prefill the composer with the challenge prompt and focus it.
        input.value = promptText;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        window.scrollTo({ top: 0, behavior: "smooth" });
        input.classList.add("idea-input--flash");
        setTimeout(() => input.classList.remove("idea-input--flash"), 700);
      },
    });
  }

  /* ---------------------- Init ---------------------- */
  initTheme();
  render();
  initDailyChallenge();
})();
