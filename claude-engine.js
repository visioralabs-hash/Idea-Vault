/* ===========================================================================
 * Idea Vault — Claude Engine
 * Calls the Anthropic Claude API to enrich an idea with:
 *   1. a punchy one-line name
 *   2. three concrete "next steps"
 *   3. a competitor / existing-solution warning
 *
 * Pure client-side: the user supplies their own Anthropic API key, stored in
 * localStorage. Browser calls require the special direct-access header.
 *
 * Returns shape: { name, steps: [s1,s2,s3], competitor: {exists, note} }
 * ======================================================================== */

(function (global) {
  "use strict";

  const KEY_STORE = "idea-vault:anthropic-key";
  const MODEL_STORE = "idea-vault:anthropic-model";
  const API_URL = "https://api.anthropic.com/v1/messages";
  const DEFAULT_MODEL = "claude-haiku-4-5";

  /* ---------------------- Key management ---------------------- */
  function getKey() {
    return (localStorage.getItem(KEY_STORE) || "").trim();
  }
  function setKey(k) {
    if (k && k.trim()) localStorage.setItem(KEY_STORE, k.trim());
    else localStorage.removeItem(KEY_STORE);
  }
  function hasKey() {
    return getKey().length > 0;
  }
  function getModel() {
    return localStorage.getItem(MODEL_STORE) || DEFAULT_MODEL;
  }
  function setModel(m) {
    if (m && m.trim()) localStorage.setItem(MODEL_STORE, m.trim());
  }

  /* ---------------------- Prompt ---------------------- */
  function buildPrompt(ideaText) {
    return [
      "You are an expert startup and product advisor analyzing a raw idea.",
      "Analyze the following idea and respond with STRICT JSON only — no prose, no markdown fences.",
      "",
      "Idea: \"" + ideaText + "\"",
      "",
      "Return a JSON object with EXACTLY these keys:",
      '{',
      '  "name": "a punchy, memorable one-line product/idea name (max 5 words)",',
      '  "steps": ["first concrete next step", "second next step", "third next step"],',
      '  "competitor": {',
      '    "exists": true or false,',
      '    "note": "if a similar product/competitor exists, name it and explain in one sentence; if genuinely novel, say so briefly"',
      '  }',
      '}',
      "",
      "Rules: steps must be specific and actionable (not generic). Keep every string concise.",
    ].join("\n");
  }

  /* ---------------------- Response parsing ---------------------- */
  function extractJson(text) {
    if (!text) throw new Error("Empty response");
    // Strip markdown fences if the model added them despite instructions.
    let t = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
    // Find the first {...} block as a fallback.
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start !== -1 && end !== -1) t = t.slice(start, end + 1);
    return JSON.parse(t);
  }

  function normalizeResult(raw) {
    const steps = Array.isArray(raw.steps) ? raw.steps.filter(Boolean).slice(0, 3) : [];
    while (steps.length < 3) steps.push("—");
    const comp = raw.competitor || {};
    return {
      name: String(raw.name || "Untitled idea").trim(),
      steps: steps.map((s) => String(s).trim()),
      competitor: {
        exists: !!comp.exists,
        note: String(comp.note || "No competitor analysis available.").trim(),
      },
    };
  }

  /* ---------------------- Main call ---------------------- */
  /**
   * @param {string} ideaText
   * @returns {Promise<{name, steps, competitor}>}
   * @throws Error on missing key or API failure (caller handles UI state).
   */
  async function enrichIdea(ideaText) {
    const key = getKey();
    if (!key) {
      const err = new Error("NO_KEY");
      err.code = "NO_KEY";
      throw err;
    }

    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        // Required to allow calls straight from the browser.
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: getModel(),
        max_tokens: 512,
        messages: [{ role: "user", content: buildPrompt(ideaText) }],
      }),
    });

    if (!res.ok) {
      let detail = "";
      try {
        const j = await res.json();
        detail = (j.error && j.error.message) || JSON.stringify(j);
      } catch (_) { detail = res.statusText; }
      const err = new Error("API " + res.status + ": " + detail);
      err.code = "API_ERROR";
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    const text = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("");

    return normalizeResult(extractJson(text));
  }

  /* ---------------------- Elevator pitch ---------------------- */
  function buildPitchPrompt(ideaText, name) {
    return [
      "You are a charismatic startup founder pitching to investors on a stage.",
      "Write a punchy 30-SECOND elevator pitch for the idea below — the kind that wins a room.",
      "Respond with STRICT JSON only — no prose, no markdown fences.",
      "",
      'Idea name: "' + (name || "this idea") + '"',
      'Idea: "' + ideaText + '"',
      "",
      "Return a JSON object with EXACTLY these keys:",
      "{",
      '  "hook": "an attention-grabbing opening line that makes investors lean in",',
      '  "problem": "the painful problem, made vivid and relatable in 1-2 sentences",',
      '  "solution": "how this idea solves it — clear, confident, differentiated, 1-2 sentences",',
      '  "cta": "a bold closing call-to-action / the ask that ends the pitch"',
      "}",
      "",
      "Rules: spoken, energetic, first-person plural ('we'). No buzzword soup.",
      "Total length must be readable aloud in ~30 seconds (roughly 70-90 words across all four parts).",
    ].join("\n");
  }

  function normalizePitch(raw) {
    const s = (v, fallback) => String(v == null ? fallback : v).trim();
    return {
      hook: s(raw.hook, "Imagine a world where this just works."),
      problem: s(raw.problem, "People struggle with this every day."),
      solution: s(raw.solution, "Our idea solves it elegantly."),
      cta: s(raw.cta, "Join us — let's build it together."),
    };
  }

  /**
   * Generate a 30-second investor elevator pitch.
   * @param {string} ideaText raw idea
   * @param {string} [name] optional punchy name (from prior enrichment)
   * @returns {Promise<{hook, problem, solution, cta}>}
   * @throws Error on missing key / API failure (caller handles UI state).
   */
  async function pitchIdea(ideaText, name) {
    const key = getKey();
    if (!key) {
      const err = new Error("NO_KEY");
      err.code = "NO_KEY";
      throw err;
    }

    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: getModel(),
        max_tokens: 512,
        temperature: 0.9,
        messages: [{ role: "user", content: buildPitchPrompt(ideaText, name) }],
      }),
    });

    if (!res.ok) {
      let detail = "";
      try {
        const j = await res.json();
        detail = (j.error && j.error.message) || JSON.stringify(j);
      } catch (_) { detail = res.statusText; }
      const err = new Error("API " + res.status + ": " + detail);
      err.code = "API_ERROR";
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    const text = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("");

    return normalizePitch(extractJson(text));
  }

  /* ---------------------- Daily challenge prompt ---------------------- */
  /**
   * Ask Claude for a single fresh, thought-provoking idea prompt.
   * @returns {Promise<string>} a one-line creative prompt
   * @throws Error on missing key / API failure (caller falls back to offline).
   */
  async function dailyPrompt() {
    const key = getKey();
    if (!key) {
      const err = new Error("NO_KEY");
      err.code = "NO_KEY";
      throw err;
    }

    const ask = [
      "You run a 'Daily Idea Challenge' for ambitious builders and creators.",
      "Give me ONE short, punchy, thought-provoking prompt (max 18 words) that sparks a fresh product, startup, or creative idea.",
      "Make it specific and energizing — not generic. Vary the angle each time.",
      "Respond with the prompt text ONLY — no quotes, no preamble, no numbering.",
      // A nonce nudges variety across rerolls within the same day.
      "Variation seed: " + Math.random().toString(36).slice(2, 8),
    ].join("\n");

    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: getModel(),
        max_tokens: 80,
        temperature: 1,
        messages: [{ role: "user", content: ask }],
      }),
    });

    if (!res.ok) {
      const err = new Error("API " + res.status);
      err.code = "API_ERROR";
      throw err;
    }

    const data = await res.json();
    const text = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "") // strip stray wrapping quotes
      .replace(/\s+/g, " ");
    return text;
  }

  global.ClaudeAI = {
    enrichIdea,
    pitchIdea,
    dailyPrompt,
    getKey, setKey, hasKey,
    getModel, setModel,
    DEFAULT_MODEL,
  };
})(typeof window !== "undefined" ? window : this);
