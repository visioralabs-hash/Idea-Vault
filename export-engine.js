/* ===========================================================================
 * Idea Vault — Export Engine
 * Two exporters, both 100% client-side (no libraries, work offline):
 *
 *   IdeaExport.toCSV(ideas)   → Notion-import-friendly .csv download
 *   IdeaExport.toPDF(ideas)   → opens a styled print window → "Save as PDF"
 *
 * Idea shape (from app.js):
 *   { text, category, feasibility, impact, confidence, createdAt,
 *     ai: { name, steps[], competitor:{exists,note} } | null }
 * ======================================================================== */

(function (global) {
  "use strict";

  const CATS = {
    startup:  { label: "Startup",  emoji: "🚀", grad: "linear-gradient(135deg,#f59e0b,#fb7185)", color: "#f59e0b" },
    tech:     { label: "Tech",     emoji: "⚙️", grad: "linear-gradient(135deg,#3b82f6,#38bdf8)", color: "#3b82f6" },
    creative: { label: "Creative", emoji: "🎨", grad: "linear-gradient(135deg,#ec4899,#a855f7)", color: "#ec4899" },
    personal: { label: "Personal", emoji: "🌱", grad: "linear-gradient(135deg,#22c55e,#14b8a6)", color: "#22c55e" },
  };
  const ORDER = ["startup", "tech", "creative", "personal"];

  /* ---------------------- Shared helpers ---------------------- */
  function fmtDate(ts) {
    try { return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }); }
    catch (_) { return ""; }
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }
  function stamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 0);
  }

  /* ===========================================================================
   * CSV  (Notion-friendly)
   * Notion's CSV import maps the first column to the page Title, and the rest
   * to properties. We lead with "Name" (the punchy AI name, or a trimmed idea).
   * ======================================================================== */
  function csvCell(v) {
    const s = String(v == null ? "" : v);
    // Quote if it contains comma, quote, or newline; double internal quotes.
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCSV(ideas) {
    if (!ideas || !ideas.length) return false;

    const headers = [
      "Name", "Idea", "Category", "Feasibility", "Impact",
      "Confidence", "Next Steps", "Competitor", "Created",
    ];

    const rows = ideas.map((i) => {
      const cat = CATS[i.category] ? CATS[i.category].label : i.category;
      const ai = i.ai || {};
      const name = (ai.name && ai.name.trim()) ||
        (i.text.length > 60 ? i.text.slice(0, 57) + "…" : i.text);
      const steps = Array.isArray(ai.steps) && ai.steps.length
        ? ai.steps.map((s, n) => `${n + 1}. ${s}`).join("  ")
        : "";
      const comp = ai.competitor
        ? (ai.competitor.exists ? "⚠️ " : "✅ ") + (ai.competitor.note || "")
        : "";
      return [
        name, i.text, cat,
        i.feasibility + "/10", i.impact + "/10", (i.confidence || 0) + "%",
        steps, comp, fmtDate(i.createdAt),
      ].map(csvCell).join(",");
    });

    // Prepend BOM so Excel/Notion read UTF-8 emoji correctly.
    const csv = "\uFEFF" + headers.map(csvCell).join(",") + "\r\n" + rows.join("\r\n");
    triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      `idea-vault-${stamp()}.csv`);
    return true;
  }

  /* ===========================================================================
   * PDF  (styled print window → "Save as PDF")
   * We build a self-contained, print-optimized HTML document and call print().
   * This keeps it dependency-free while producing a genuinely polished report.
   * ======================================================================== */
  function statColor(v) {
    if (v >= 8) return "#16a34a";
    if (v >= 5) return "#d97706";
    return "#dc2626";
  }

  function ideaCardHtml(i) {
    const cat = CATS[i.category] || CATS.personal;
    const ai = i.ai || {};
    const name = (ai.name && ai.name.trim()) ? `<div class="iname">${esc(ai.name)}</div>` : "";
    const steps = (Array.isArray(ai.steps) && ai.steps.length)
      ? `<div class="block"><div class="blabel">Next steps</div><ol>${
          ai.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></div>`
      : "";
    const comp = ai.competitor
      ? `<div class="warn ${ai.competitor.exists ? "warn-x" : "warn-ok"}">
           <b>${ai.competitor.exists ? "⚠️ Existing solution" : "✅ Looks novel"}</b>
           <span>${esc(ai.competitor.note || "")}</span>
         </div>`
      : "";
    return `
      <div class="idea">
        <div class="ihead">
          ${name}
          <div class="idate">${fmtDate(i.createdAt)}</div>
        </div>
        <p class="itext">${esc(i.text)}</p>
        <div class="scores">
          ${scoreBar("Feasibility", i.feasibility)}
          ${scoreBar("Impact", i.impact)}
          <div class="conf">${i.confidence || 0}% confidence</div>
        </div>
        ${steps}
        ${comp}
      </div>`;
  }

  function scoreBar(label, v) {
    const c = statColor(v);
    return `
      <div class="score">
        <span class="slabel">${label}</span>
        <span class="strack"><span class="sfill" style="width:${v * 10}%;background:${c}"></span></span>
        <span class="sval" style="color:${c}">${v}/10</span>
      </div>`;
  }

  function buildReportHtml(ideas) {
    const total = ideas.length;
    const avgF = (ideas.reduce((s, i) => s + i.feasibility, 0) / total).toFixed(1);
    const avgI = (ideas.reduce((s, i) => s + i.impact, 0) / total).toFixed(1);
    const counts = ORDER.map((k) => ({ k, n: ideas.filter((i) => i.category === k).length }));
    const today = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

    const sections = ORDER.map((k) => {
      const items = ideas.filter((i) => i.category === k);
      if (!items.length) return "";
      const cat = CATS[k];
      return `
        <section class="cat">
          <div class="catbar" style="background:${cat.grad}">
            <span>${cat.emoji} ${cat.label}</span>
            <span class="catn">${items.length}</span>
          </div>
          ${items.map(ideaCardHtml).join("")}
        </section>`;
    }).join("");

    const pills = counts.map((c) =>
      `<span class="pill" style="border-color:${CATS[c.k].color}">
         <i style="background:${CATS[c.k].color}"></i>${CATS[c.k].label}: <b>${c.n}</b>
       </span>`).join("");

    return `<!DOCTYPE html><html><head><meta charset="utf-8">
<title>Idea Vault Report — ${today}</title>
<style>
  @page { margin: 18mm 16mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: "Inter", system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
         color: #1a2233; margin: 0; line-height: 1.5; }

  /* Cover */
  .cover { padding: 40px 0 28px; border-bottom: 2px solid #ece9ff; margin-bottom: 26px; }
  .logo { display: inline-flex; align-items: center; gap: 12px; }
  .logo .mark { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center;
    font-size: 24px; background: linear-gradient(135deg,#7c5cff,#4f8cff,#ec4899); color: #fff; }
  .logo h1 { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -.02em; }
  .logo p { margin: 2px 0 0; font-size: 13px; color: #6b7280; }
  .meta { margin-top: 18px; font-size: 13px; color: #6b7280; }

  .summary { display: flex; gap: 14px; margin: 22px 0 4px; flex-wrap: wrap; }
  .stat { flex: 1; min-width: 120px; border: 1px solid #e8eaf2; border-radius: 12px; padding: 14px 16px; }
  .stat .num { font-size: 26px; font-weight: 800; }
  .stat .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #6b7280; font-weight: 700; }
  .pills { margin: 16px 0 4px; display: flex; gap: 8px; flex-wrap: wrap; }
  .pill { font-size: 12px; font-weight: 600; border: 1.5px solid; border-radius: 999px; padding: 5px 11px;
    display: inline-flex; align-items: center; gap: 7px; color: #374151; }
  .pill i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }

  /* Category sections */
  .cat { margin-top: 22px; break-inside: avoid-page; }
  .catbar { color: #fff; font-weight: 800; font-size: 15px; padding: 9px 14px; border-radius: 10px;
    display: flex; justify-content: space-between; align-items: center; }
  .catn { background: rgba(255,255,255,.25); border-radius: 999px; padding: 2px 10px; font-size: 13px; }

  .idea { border: 1px solid #e8eaf2; border-radius: 12px; padding: 14px 16px; margin-top: 12px;
    break-inside: avoid; }
  .ihead { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
  .iname { font-size: 15px; font-weight: 800; color: #4f3fd6; }
  .idate { font-size: 11px; color: #9aa0ad; white-space: nowrap; }
  .itext { margin: 6px 0 12px; font-size: 14px; }

  .scores { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; margin-bottom: 4px; }
  .score { display: flex; align-items: center; gap: 8px; }
  .slabel { font-size: 10px; text-transform: uppercase; letter-spacing: .04em; color: #6b7280; font-weight: 700; width: 64px; }
  .strack { width: 90px; height: 6px; background: #eef0f6; border-radius: 999px; overflow: hidden; }
  .sfill { display: block; height: 100%; border-radius: 999px; }
  .sval { font-size: 12px; font-weight: 800; }
  .conf { font-size: 11px; color: #9aa0ad; font-weight: 600; margin-left: auto; }

  .block { margin-top: 12px; }
  .blabel { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #6b7280; font-weight: 700; margin-bottom: 4px; }
  ol { margin: 0; padding-left: 20px; font-size: 13px; }
  ol li { margin: 2px 0; }

  .warn { margin-top: 10px; border-radius: 9px; padding: 9px 12px; font-size: 12.5px; }
  .warn b { display: block; margin-bottom: 2px; }
  .warn span { color: #4b5563; }
  .warn-x  { background: #fff7ed; border-left: 3px solid #f59e0b; }
  .warn-ok { background: #f0fdf4; border-left: 3px solid #22c55e; }

  .foot { margin-top: 30px; padding-top: 14px; border-top: 1px solid #ece9ff;
    font-size: 11px; color: #9aa0ad; text-align: center; }
</style></head>
<body>
  <div class="cover">
    <div class="logo">
      <div class="mark">💡</div>
      <div><h1>Idea Vault</h1><p>AI-powered idea report</p></div>
    </div>
    <div class="meta">Generated ${today}</div>
    <div class="summary">
      <div class="stat"><div class="num">${total}</div><div class="lbl">Total ideas</div></div>
      <div class="stat"><div class="num" style="color:${statColor(avgF)}">${avgF}</div><div class="lbl">Avg feasibility</div></div>
      <div class="stat"><div class="num" style="color:${statColor(avgI)}">${avgI}</div><div class="lbl">Avg impact</div></div>
    </div>
    <div class="pills">${pills}</div>
  </div>
  ${sections}
  <div class="foot">Made with Idea Vault — ${total} ideas captured ✨</div>
</body></html>`;
  }

  function toPDF(ideas) {
    if (!ideas || !ideas.length) return false;
    const html = buildReportHtml(ideas);
    const win = window.open("", "_blank");
    if (!win) {
      alert("Please allow pop-ups to export your PDF report.");
      return false;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    // Wait for layout/fonts, then open the print dialog ("Save as PDF").
    win.onload = function () {
      setTimeout(() => { win.focus(); win.print(); }, 350);
    };
    return true;
  }

  global.IdeaExport = { toCSV, toPDF };
})(typeof window !== "undefined" ? window : this);
