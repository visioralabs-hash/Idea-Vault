/* ===========================================================================
 * Idea Vault — AI Engine
 * Fully offline heuristic engine that categorizes ideas and scores them on
 * feasibility and impact (1–10). No API key required.
 *
 * Designed to be swappable: replace `analyzeIdea` with a real LLM call later
 * and keep the same return shape: { category, feasibility, impact, reasons }.
 * ======================================================================== */

(function (global) {
  "use strict";

  // Category signal dictionaries. Words are weighted by how strongly they
  // indicate a given category. Matching is done on word stems / substrings.
  const CATEGORY_SIGNALS = {
    startup: {
      strong: ["startup", "saas", "b2b", "b2c", "marketplace", "monetize", "revenue", "subscription", "investor", "mvp", "business model", "customers", "pricing", "scale", "platform", "fintech"],
      weak: ["app", "company", "product", "users", "market", "sell", "launch", "growth", "venture", "service"],
    },
    tech: {
      strong: ["api", "algorithm", "machine learning", "ml", "ai", "neural", "blockchain", "database", "framework", "open source", "compiler", "kubernetes", "devops", "automation", "cli", "library", "encryption"],
      weak: ["code", "software", "app", "tool", "system", "data", "server", "cloud", "script", "bot", "integration", "plugin"],
    },
    creative: {
      strong: ["novel", "art", "music", "film", "comic", "painting", "poem", "story", "design", "animation", "podcast", "game world", "illustration", "photography", "sculpture", "fashion"],
      weak: ["creative", "draw", "write", "compose", "build a game", "character", "aesthetic", "style", "video", "content", "brand"],
    },
    personal: {
      strong: ["habit", "routine", "journal", "fitness", "diet", "meditation", "self-improvement", "productivity", "learn", "study", "goal", "budget", "savings", "health", "sleep", "morning"],
      weak: ["personal", "myself", "daily", "life", "organize", "plan", "track", "improve", "family", "home", "hobby"],
    },
  };

  // Signals that push feasibility up (simpler / doable) or down (hard).
  const FEASIBILITY_SIGNALS = {
    up: ["simple", "easy", "small", "quick", "weekend", "prototype", "mvp", "personal", "local", "offline", "free", "no-code", "template", "existing"],
    down: ["complex", "hard", "huge", "global", "scale", "millions", "blockchain", "ai", "neural", "quantum", "hardware", "regulation", "patent", "infrastructure", "enterprise"],
  };

  // Signals that push impact up (big reach / value).
  const IMPACT_SIGNALS = {
    up: ["world", "millions", "revolution", "disrupt", "billion", "everyone", "global", "industry", "platform", "save lives", "climate", "health", "education", "breakthrough", "scale", "viral"],
    down: ["personal", "myself", "small", "niche", "hobby", "fun", "toy", "experiment", "local", "minor"],
  };

  function normalize(text) {
    return " " + String(text || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ") + " ";
  }

  function countMatches(haystack, words) {
    let score = 0;
    const hits = [];
    for (const w of words) {
      // word boundary-ish match for multi-word phrases and single words
      if (haystack.indexOf(" " + w + " ") !== -1 || haystack.indexOf(" " + w) !== -1 && w.indexOf(" ") !== -1) {
        score += 1;
        hits.push(w);
      } else if (haystack.indexOf(w) !== -1 && w.length > 4) {
        // substring fallback for stems on longer words
        score += 0.5;
        hits.push(w);
      }
    }
    return { score, hits };
  }

  function classifyCategory(text) {
    const h = normalize(text);
    const scores = {};
    const evidence = {};

    for (const cat of Object.keys(CATEGORY_SIGNALS)) {
      const strong = countMatches(h, CATEGORY_SIGNALS[cat].strong);
      const weak = countMatches(h, CATEGORY_SIGNALS[cat].weak);
      scores[cat] = strong.score * 2 + weak.score;
      evidence[cat] = [...strong.hits, ...weak.hits];
    }

    // Pick highest scoring category; default to 'personal' on a tie/empty.
    let best = "personal";
    let bestScore = -1;
    for (const cat of Object.keys(scores)) {
      if (scores[cat] > bestScore) {
        bestScore = scores[cat];
        best = cat;
      }
    }
    if (bestScore <= 0) best = "personal";

    // Confidence: how dominant the winner is vs the runner-up.
    const sorted = Object.values(scores).sort((a, b) => b - a);
    const confidence = bestScore <= 0 ? 0.3 : Math.min(1, (sorted[0] - (sorted[1] || 0) + 1) / 4);

    return { category: best, confidence, evidence: evidence[best].slice(0, 4) };
  }

  function clampScore(n) {
    return Math.max(1, Math.min(10, Math.round(n)));
  }

  function scoreFeasibility(text) {
    const h = normalize(text);
    let base = 6; // neutral-ish starting point
    const up = countMatches(h, FEASIBILITY_SIGNALS.up);
    const down = countMatches(h, FEASIBILITY_SIGNALS.down);
    base += up.score * 1.2;
    base -= down.score * 1.3;

    // Shorter, more concrete ideas tend to be more feasible.
    const wordCount = (text || "").trim().split(/\s+/).length;
    if (wordCount > 0 && wordCount < 12) base += 0.5;
    if (wordCount > 40) base -= 0.5;

    return { value: clampScore(base), up: up.hits, down: down.hits };
  }

  function scoreImpact(text) {
    const h = normalize(text);
    let base = 5;
    const up = countMatches(h, IMPACT_SIGNALS.up);
    const down = countMatches(h, IMPACT_SIGNALS.down);
    base += up.score * 1.4;
    base -= down.score * 1.1;
    return { value: clampScore(base), up: up.hits, down: down.hits };
  }

  /**
   * Main entry point.
   * @param {string} text raw idea text (title + optional details)
   * @returns {{category, feasibility, impact, confidence, reasons}}
   */
  function analyzeIdea(text) {
    const cat = classifyCategory(text);
    const feas = scoreFeasibility(text);
    const imp = scoreImpact(text);

    const reasons = [];
    if (cat.evidence.length) {
      reasons.push(`Categorized as ${cat.category} (matched: ${cat.evidence.join(", ")})`);
    } else {
      reasons.push(`Categorized as ${cat.category} (no strong signals — default)`);
    }
    if (feas.down.length) reasons.push(`Feasibility lowered by: ${feas.down.join(", ")}`);
    else if (feas.up.length) reasons.push(`Feasibility raised by: ${feas.up.join(", ")}`);
    if (imp.up.length) reasons.push(`Impact raised by: ${imp.up.join(", ")}`);
    else if (imp.down.length) reasons.push(`Impact lowered by: ${imp.down.join(", ")}`);

    return {
      category: cat.category,
      confidence: Math.round(cat.confidence * 100),
      feasibility: feas.value,
      impact: imp.value,
      reasons,
    };
  }

  global.IdeaAI = { analyzeIdea };
})(typeof window !== "undefined" ? window : this);
