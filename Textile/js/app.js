// Site shell: sidebar, top bar, search, glossary popovers, on-page TOC, progress and prev/next.
(function () {
  const chapters = window.SILK_CHAPTERS || [];
  const glossary = window.SILK_GLOSSARY || [];
  const glossById = {};
  glossary.forEach(function (g) { glossById[g.id] = g; });

  const here = document.body.getAttribute("data-page") || location.pathname.split("/").pop() || "index.html";
  const DONE_KEY = "silk-done-v1";

  function getDone() {
    try { return JSON.parse(localStorage.getItem(DONE_KEY) || "{}"); } catch (e) { return {}; }
  }
  function setDone(map) {
    try { localStorage.setItem(DONE_KEY, JSON.stringify(map)); } catch (e) { /* storage blocked */ }
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function slugify(s) {
    return s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  }

  // ---------- Give every h2 an id ----------
  const h2s = Array.prototype.slice.call(document.querySelectorAll(".content h2"));
  h2s.forEach(function (h) {
    if (!h.id) h.id = slugify(h.textContent);
  });

  // ---------- Theme ----------
  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }
  function applyTheme(t) {
    if (t === "dark") document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    try { localStorage.setItem("silk-theme", t); } catch (e) { /* ignore */ }
    document.dispatchEvent(new CustomEvent("silk-theme-change", { detail: t }));
  }

  // ---------- Sidebar ----------
  const brandSvg =
    '<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">' +
    '<rect width="40" height="40" rx="10" fill="#8e1b3e"/>' +
    (function () {
      let s = "";
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const up = (r + c) % 2 === 0;
          const x = 6 + c * 5.6, y = 6 + r * 5.6;
          s += up
            ? '<rect x="' + (x + 1.3) + '" y="' + y + '" width="3" height="5.6" rx="1.2" fill="#3cc7c0"/>'
            : '<rect x="' + x + '" y="' + (y + 1.3) + '" width="5.6" height="3" rx="1.2" fill="#f3cf6a"/>';
        }
      }
      return s;
    })() +
    "</svg>";

  function buildSidebar() {
    const side = document.getElementById("sidebar");
    if (!side) return;
    const done = getDone();
    let html = '<a class="brand" href="index.html">' + brandSvg +
      '<span><span class="brand-title">Silk Textile Design</span><br><span class="brand-sub">From zero · visual · simple words</span></span></a>';

    let doneCount = 0, total = 0;
    chapters.forEach(function (c) {
      if (c.file === "index.html" || c.file === "13-glossary.html") return;
      total++;
      if (done[c.file]) doneCount++;
    });
    const pct = total ? Math.round((doneCount / total) * 100) : 0;
    html += '<div class="nav-progress">Your progress: <b>' + doneCount + " / " + total + "</b> chapters" +
      '<div class="nav-progress-bar"><span style="width:' + pct + '%"></span></div></div>';

    let lastGroup = null;
    chapters.forEach(function (c) {
      if (c.group !== lastGroup) {
        if (lastGroup !== null) html += "</ul>";
        html += '<div class="nav-group-title">' + esc(c.group) + '</div><ul class="nav-list">';
        lastGroup = c.group;
      }
      const isActive = c.file === here;
      const cls = (isActive ? "active " : "") + (done[c.file] ? "done" : "");
      html += '<li><a class="' + cls + '" href="' + c.file + '"><span class="nav-num">' + (done[c.file] && !isActive ? "✓" : esc(c.num)) +
        "</span><span>" + esc(c.title) + "</span></a>";
      if (isActive && h2s.length) {
        html += '<ul class="nav-sublist">';
        h2s.forEach(function (h) {
          html += '<li><a href="#' + h.id + '">' + esc(h.textContent.replace(/^\s*\d+(\.\d+)?\s*/, "")) + "</a></li>";
        });
        html += "</ul>";
      }
      html += "</li>";
    });
    html += "</ul>";
    side.innerHTML = html;
  }

  // ---------- Top bar ----------
  function buildTopbar() {
    const bar = document.getElementById("topbar");
    if (!bar) return;
    const ch = chapters.find(function (c) { return c.file === here; });
    const title = ch ? (ch.file === "index.html" ? "Start Here" : (/^[0-9]+$/.test(ch.num) ? "Chapter " + ch.num + ": " : "") + ch.title) : document.title;
    bar.innerHTML =
      '<button class="icon-btn menu-btn" type="button" aria-label="Open chapter menu">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h18M3 18h18"/></svg></button>' +
      '<div class="topbar-title">Silk Textile Design · <strong>' + esc(title) + "</strong></div>" +
      '<div class="search-wrap"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
      '<input type="search" id="site-search" placeholder="Search any term… (press /)" autocomplete="off" aria-label="Search terms and chapters">' +
      '<div class="search-results" id="search-results" role="listbox"></div></div>' +
      '<button class="icon-btn" id="theme-btn" type="button" aria-label="Toggle dark mode" title="Light / dark">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>';

    bar.querySelector(".menu-btn").addEventListener("click", function () {
      document.body.classList.toggle("nav-open");
    });
    document.addEventListener("click", function (e) {
      if (!document.body.classList.contains("nav-open")) return;
      const side = document.getElementById("sidebar");
      if (side && !side.contains(e.target) && !e.target.closest(".menu-btn")) document.body.classList.remove("nav-open");
    });
    document.getElementById("theme-btn").addEventListener("click", function () {
      applyTheme(currentTheme() === "dark" ? "light" : "dark");
    });
    setupSearch();
  }

  // ---------- Search ----------
  function setupSearch() {
    const input = document.getElementById("site-search");
    const box = document.getElementById("search-results");
    let focusIndex = -1;

    function render(q) {
      q = q.trim().toLowerCase();
      if (!q) { box.classList.remove("open"); box.innerHTML = ""; return; }
      const results = [];
      chapters.forEach(function (c) {
        const hay = (c.title + " " + c.desc).toLowerCase();
        if (hay.indexOf(q) !== -1) results.push({ score: c.title.toLowerCase().indexOf(q) !== -1 ? 1 : 3, html: '<a href="' + c.file + '"><span class="sr-cat">Chapter</span>' + esc(c.title) + "<small>" + esc(c.desc) + "</small></a>" });
      });
      glossary.forEach(function (g) {
        const t = g.term.toLowerCase();
        const a = (g.aka || "").toLowerCase();
        let score = -1;
        if (t === q) score = 0;
        else if (t.indexOf(q) === 0) score = 1;
        else if (t.indexOf(q) !== -1 || a.indexOf(q) !== -1) score = 2;
        else if (g.def.toLowerCase().indexOf(q) !== -1) score = 4;
        if (score >= 0) {
          results.push({ score: score, html: '<a href="13-glossary.html#g-' + g.id + '"><span class="sr-cat">' + esc(g.cat) + "</span>" + esc(g.term) +
            (g.aka ? ' <span class="muted">(' + esc(g.aka) + ")</span>" : "") + "<small>" + esc(g.def) + "</small></a>" });
        }
      });
      results.sort(function (x, y) { return x.score - y.score; });
      const top = results.slice(0, 14);
      box.innerHTML = top.length ? top.map(function (r) { return r.html; }).join("") : '<div class="search-empty">No match. Try another word (e.g. "pallu", "zari", "warp").</div>';
      box.classList.add("open");
      focusIndex = -1;
    }
    input.addEventListener("input", function () { render(input.value); });
    input.addEventListener("focus", function () { if (input.value) render(input.value); });
    input.addEventListener("keydown", function (e) {
      const links = box.querySelectorAll("a");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!links.length) return;
        focusIndex = e.key === "ArrowDown" ? Math.min(links.length - 1, focusIndex + 1) : Math.max(0, focusIndex - 1);
        links.forEach(function (l, i) { l.classList.toggle("focus", i === focusIndex); });
        links[focusIndex].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        const target = links[focusIndex >= 0 ? focusIndex : 0];
        if (target) location.href = target.getAttribute("href");
      } else if (e.key === "Escape") {
        box.classList.remove("open"); input.blur();
      }
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".search-wrap")) box.classList.remove("open");
    });
    document.addEventListener("keydown", function (e) {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault(); input.focus();
      }
    });
  }

  // ---------- On-page table of contents ----------
  function buildToc() {
    const toc = document.querySelector(".toc[data-auto]");
    if (!toc || !h2s.length) return;
    let html = '<div class="toc-title">On this page</div><ol>';
    h2s.forEach(function (h) {
      html += '<li><a href="#' + h.id + '">' + esc(h.textContent.replace(/^\s*\d+(\.\d+)?\s*/, "")) + "</a></li>";
    });
    toc.innerHTML = html + "</ol>";
  }

  // ---------- Glossary popovers ----------
  function setupPopovers() {
    const pop = document.createElement("div");
    pop.id = "gpop";
    pop.setAttribute("role", "tooltip");
    document.body.appendChild(pop);
    let hideTimer = null;
    let pinned = null;

    function show(el) {
      const id = el.getAttribute("data-t");
      const g = glossById[id];
      if (!g) return;
      clearTimeout(hideTimer);
      pop.innerHTML =
        '<span class="gp-cat">' + esc(g.cat) + '</span><div class="gp-term">' + esc(g.term) + "</div>" +
        (g.aka ? '<div class="gp-aka">Also: ' + esc(g.aka) + "</div>" : "") +
        '<div class="gp-def">' + esc(g.def) + "</div>" +
        (g.why ? '<div class="gp-why"><b>Why it matters:</b> ' + esc(g.why) + "</div>" : "") +
        '<a class="gp-link" href="13-glossary.html#g-' + g.id + '">Open in glossary →</a>' +
        (g.ch && g.ch !== here ? ' · <a class="gp-link" href="' + g.ch + '">Chapter that explains it →</a>' : "");
      pop.classList.add("open");
      const r = el.getBoundingClientRect();
      const pw = pop.offsetWidth, ph = pop.offsetHeight;
      let left = r.left + window.scrollX + r.width / 2 - pw / 2;
      left = Math.max(12 + window.scrollX, Math.min(left, window.scrollX + document.documentElement.clientWidth - pw - 12));
      let top = r.bottom + window.scrollY + 8;
      if (r.bottom + ph + 16 > window.innerHeight && r.top > ph + 16) top = r.top + window.scrollY - ph - 8;
      pop.style.left = left + "px";
      pop.style.top = top + "px";
    }
    function scheduleHide() {
      if (pinned) return;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () { pop.classList.remove("open"); }, 180);
    }

    document.querySelectorAll(".t[data-t]").forEach(function (el) {
      if (!glossById[el.getAttribute("data-t")]) {
        console.warn("Glossary id missing:", el.getAttribute("data-t"));
        return;
      }
      el.setAttribute("tabindex", "0");
      el.addEventListener("mouseenter", function () { show(el); });
      el.addEventListener("mouseleave", scheduleHide);
      el.addEventListener("focus", function () { show(el); });
      el.addEventListener("blur", scheduleHide);
      el.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (pinned === el) { pinned = null; pop.classList.remove("open"); return; }
        pinned = el; show(el);
      });
    });
    pop.addEventListener("mouseenter", function () { clearTimeout(hideTimer); });
    pop.addEventListener("mouseleave", scheduleHide);
    document.addEventListener("click", function (e) {
      if (pinned && !pop.contains(e.target)) { pinned = null; pop.classList.remove("open"); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { pinned = null; pop.classList.remove("open"); }
    });
  }

  // ---------- Done button + pager ----------
  function buildPageEnd() {
    const end = document.getElementById("page-end");
    if (!end) return;
    const idx = chapters.findIndex(function (c) { return c.file === here; });
    const prev = idx > 0 ? chapters[idx - 1] : null;
    const next = idx >= 0 && idx < chapters.length - 1 ? chapters[idx + 1] : null;
    let html = "";
    const countsForProgress = here !== "index.html" && here !== "13-glossary.html";
    if (countsForProgress) {
      html += '<div class="done-row"><button class="btn done-btn" id="done-btn" type="button"></button></div>';
    }
    html += '<nav class="pager" aria-label="Chapter navigation">';
    if (prev) html += '<a class="prev" href="' + prev.file + '"><small>← Previous</small>' + esc(prev.title) + "</a>";
    if (next) html += '<a class="next" href="' + next.file + '"><small>Next →</small>' + esc(next.title) + "</a>";
    html += '</nav><div class="site-foot">Silk Textile Design from Zero · static learning site · hover any <span class="t" style="cursor:default">dotted word</span> for its meaning</div>';
    end.innerHTML = html;

    const btn = document.getElementById("done-btn");
    if (!btn) return;
    function paint() {
      const done = getDone();
      if (done[here]) { btn.textContent = "✓ Chapter marked as understood (click to undo)"; btn.classList.add("is-done"); }
      else { btn.textContent = "I understood this chapter — mark as done"; btn.classList.remove("is-done"); }
    }
    btn.addEventListener("click", function () {
      const done = getDone();
      if (done[here]) delete done[here]; else done[here] = true;
      setDone(done);
      paint();
      buildSidebar();
    });
    paint();
  }

  buildSidebar();
  buildTopbar();
  buildToc();
  buildPageEnd();
  setupPopovers();

  // Expose small helpers for widgets.
  window.SilkUI = {
    cssVar: function (name) {
      return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    },
    isDark: function () { return currentTheme() === "dark"; },
    esc: esc
  };
})();
