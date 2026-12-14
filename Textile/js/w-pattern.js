// Motif library + Jacquard painter (with extra-weft front/back views) + Repeat/layout generator.
(function () {
  "use strict";
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function setupCanvas(cv, w, h) {
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + "px"; cv.style.height = h + "px";
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  // ---------- Motif library (drawn in a 100 × 100 box) ----------
  // Shapes: {d: "svg path"} or {c: [cx, cy, r]};  role: "main" | "accent"
  const MOTIFS = {
    buti: { name: "Buti (small flower)", shapes: [
      { c: [50, 28, 16], role: "main" }, { c: [72, 50, 16], role: "main" }, { c: [50, 72, 16], role: "main" }, { c: [28, 50, 16], role: "main" },
      { c: [50, 50, 10], role: "accent" }] },
    kairi: { name: "Kairi / paisley", shapes: [
      { d: "M50 95 C25 95 12 75 15 55 C18 35 35 25 50 28 C62 30 68 22 66 8 C83 20 89 40 86 60 C83 80 68 95 50 95 Z", role: "main" },
      { d: "M50 83 C36 83 28 72 30 60 C32 48 42 42 52 44 C62 46 69 55 67 65 C65 76 58 83 50 83 Z", role: "accent" },
      { c: [50, 63, 6], role: "main" }] },
    mayil: { name: "Mayil (peacock)", shapes: [
      { d: "M60 80 C76 72 90 58 95 38 C99 60 97 82 81 92 C72 97 61 94 58 86 Z", role: "main" },
      { d: "M38 60 C29 60 25 68 29 76 C35 88 58 90 66 80 C70 74 65 66 57 63 C50 61 45 60 43 54 C41 46 43 36 41 28 C39 21 31 21 29 26 C27 31 34 34 36 40 C38 47 38 53 38 60 Z", role: "main" },
      { c: [86, 62, 4.5], role: "accent" }, { c: [79, 80, 4.5], role: "accent" }, { c: [92, 46, 3.8], role: "accent" },
      { d: "M30 24 L20 28 L30 29 Z", role: "accent" },
      { c: [30, 12, 2.6], role: "accent" }, { c: [36, 10, 2.6], role: "accent" }, { c: [42, 13, 2.6], role: "accent" },
      { d: "M44 86 L41 97 L45 97 L47 87 Z M55 87 L57 97 L61 97 L58 86 Z", role: "main" }] },
    annam: { name: "Annam (swan)", shapes: [
      { d: "M18 70 C18 86 44 93 70 87 C86 83 94 70 90 58 C82 65 70 66 60 62 C51 58 47 51 49 41 C51 31 47 21 37 19 C29 17 23 23 25 29 L15 34 L27 34 C33 32 39 34 39 42 C39 52 37 59 29 61 C23 62 18 65 18 70 Z", role: "main" },
      { d: "M46 71 C57 61 74 61 85 66 C77 77 59 81 46 71 Z", role: "accent" },
      { c: [32, 25, 2], role: "accent" }] },
    temple: { name: "Gopuram (temple)", shapes: [
      { d: "M50 8 L88 94 L12 94 Z", role: "main" },
      { d: "M25 74 H75 V80 H25 Z M33 55 H67 V60 H33 Z M41 36 H59 V40 H41 Z", role: "accent" },
      { c: [50, 8, 4.5], role: "accent" }] },
    rudraksham: { name: "Rudraksham", shapes: (function () {
      const s = [{ c: [50, 50, 32], role: "main" }];
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; s.push({ c: [50 + 21 * Math.cos(a), 50 + 21 * Math.sin(a), 4.2], role: "accent" }); }
      s.push({ c: [50, 50, 9], role: "accent" });
      return s;
    })() },
    asharfi: { name: "Asharfi (coin)", shapes: [
      { c: [50, 50, 30], role: "main" }, { c: [50, 50, 21], role: "accent" }, { c: [50, 50, 13], role: "main" }] },
    lotus: { name: "Lotus", shapes: [
      { d: "M46 90 C26 92 10 80 6 66 C22 68 36 76 46 90 Z M54 90 C74 92 90 80 94 66 C78 68 64 76 54 90 Z", role: "accent" },
      { d: "M48 88 C30 80 18 60 20 38 C34 50 44 66 48 88 Z M52 88 C70 80 82 60 80 38 C66 50 56 66 52 88 Z", role: "main" },
      { d: "M50 88 C38 70 38 40 50 16 C62 40 62 70 50 88 Z", role: "main" }] },
    star: { name: "Star / diamond", shapes: [
      { d: "M50 4 L63 37 L96 50 L63 63 L50 96 L37 63 L4 50 L37 37 Z", role: "main" }, { c: [50, 50, 9], role: "accent" }] }
  };

  function motifToSvg(id, x, y, size, mainCol, accentCol, flip) {
    const m = MOTIFS[id]; if (!m) return "";
    const k = size / 100;
    let t = "translate(" + x + "," + y + ") scale(" + k + ")";
    if (flip) t = "translate(" + (x + size) + "," + y + ") scale(" + -k + "," + k + ")";
    let s = '<g transform="' + t + '">';
    m.shapes.forEach(function (sh) {
      const col = sh.role === "accent" ? accentCol : mainCol;
      if (sh.c) s += '<circle cx="' + sh.c[0] + '" cy="' + sh.c[1] + '" r="' + sh.c[2] + '" fill="' + col + '"/>';
      else s += '<path d="' + sh.d + '" fill="' + col + '"/>';
    });
    return s + "</g>";
  }

  function drawMotif(ctx, id, x, y, size, mainCol, accentCol, opts) {
    const m = MOTIFS[id]; if (!m) return;
    opts = opts || {};
    ctx.save();
    ctx.translate(x + size / 2, y + size / 2);
    if (opts.rot) ctx.rotate(opts.rot);
    if (opts.flip) ctx.scale(-1, 1);
    ctx.scale(size / 100, size / 100);
    ctx.translate(-50, -50);
    m.shapes.forEach(function (sh) {
      ctx.fillStyle = sh.role === "accent" ? accentCol : mainCol;
      if (sh.c) { ctx.beginPath(); ctx.arc(sh.c[0], sh.c[1], sh.c[2], 0, Math.PI * 2); ctx.fill(); }
      else ctx.fill(new Path2D(sh.d));
    });
    ctx.restore();
  }

  // Rasterise a motif into a boolean grid (used for jacquard presets)
  function rasterMotif(id, cols, rows, pad) {
    const cv = document.createElement("canvas");
    cv.width = 400; cv.height = 400;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 400, 400);
    drawMotif(ctx, id, 0, 0, 400, "#000", "#000");
    const data = ctx.getImageData(0, 0, 400, 400).data;
    const grid = [];
    const innerC = cols - 2 * pad, innerR = rows - 2 * pad;
    for (let j = 0; j < rows; j++) {
      const row = [];
      for (let i = 0; i < cols; i++) {
        const u = (i - pad + 0.5) / innerC, v = (j - pad + 0.5) / innerR;
        let on = false;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
          const px = Math.min(399, Math.floor(u * 400)), py = Math.min(399, Math.floor(v * 400));
          on = data[(py * 400 + px) * 4] < 128;
        }
        row.push(on);
      }
      grid.push(row);
    }
    return grid;
  }

  // =====================================================================
  // JACQUARD PAINTER
  // =====================================================================
  function initJacquard(root) {
    const COLS = 28, ROWS = 24;
    let html = '<div class="controls">' +
      '<div class="ctl">Start from a motif<div class="draft-presets" style="margin:0">';
    ["kairi", "buti", "mayil", "annam", "temple", "star"].forEach(function (id) { html += '<button class="btn" type="button" data-m="' + id + '">' + MOTIFS[id].name + "</button>"; });
    html += '<button class="btn" type="button" data-m="clear">Clear</button></div></div></div>' +
      '<div class="controls">' +
      '<div class="ctl">Extra-weft technique<div class="seg" data-k="tech"><button type="button" data-v="fekuwa" class="on">Fekuwa (continuous)</button><button type="button" data-v="cutwork">Cutwork</button><button type="button" data-v="kadhua">Kadhua (discontinuous)</button></div></div>' +
      '<label class="ctl"><span>Binding points (tie down long floats)</span><span class="ctl-row"><input type="checkbox" data-k="bind" checked> on</span></label>' +
      '<label class="ctl">Card shown for design row: <span class="val" data-o="row"></span><input type="range" min="1" max="' + ROWS + '" value="12" data-k="row"></label>' +
      "</div>" +
      '<div class="grid-2">' +
      '<div><div class="panel-label"><span>1 · Point paper — click / drag to paint</span><span>' + COLS + " ends × " + ROWS + ' rows</span></div><div class="canvas-frame"><canvas data-c="paper" style="cursor:crosshair"></canvas></div></div>' +
      '<div><div class="panel-label"><span>2 · Punched card for the zari pick</span><span>● hole = hook LIFTS</span></div><div class="canvas-frame"><canvas data-c="card"></canvas></div>' +
      '<div class="readout small" data-o="cardtxt" style="margin-top:8px"></div></div>' +
      '<div><div class="panel-label"><span>3 · Woven cloth — FRONT</span></div><div class="canvas-frame"><canvas data-c="front"></canvas></div></div>' +
      '<div><div class="panel-label"><span>4 · Woven cloth — BACK (flipped over)</span></div><div class="canvas-frame"><canvas data-c="back"></canvas></div></div>' +
      "</div>" +
      '<div class="readout-grid" data-o="stats"></div><div class="readout" data-o="techtxt" style="margin-top:12px"></div>';
    root.innerHTML = html;

    const st = { grid: rasterMotif("kairi", COLS, ROWS, 3), tech: "fekuwa", bind: true, row: 12, painting: null };
    const paper = root.querySelector('[data-c="paper"]'), card = root.querySelector('[data-c="card"]');
    const front = root.querySelector('[data-c="front"]'), back = root.querySelector('[data-c="back"]');
    const cell = 13;

    root.querySelectorAll("[data-m]").forEach(function (b) {
      b.addEventListener("click", function () {
        const id = b.getAttribute("data-m");
        if (id === "clear") {
          st.grid = [];
          for (let j = 0; j < ROWS; j++) { const row = []; for (let i = 0; i < COLS; i++) row.push(false); st.grid.push(row); }
        } else st.grid = rasterMotif(id, COLS, ROWS, id === "buti" ? 5 : 2);
        draw();
      });
    });
    root.querySelector('[data-k="tech"]').addEventListener("click", function (e) {
      const b = e.target.closest("button"); if (!b) return;
      st.tech = b.getAttribute("data-v");
      this.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); });
      draw();
    });
    root.querySelector('[data-k="bind"]').addEventListener("change", function (e) { st.bind = e.target.checked; draw(); });
    root.querySelector('[data-k="row"]').addEventListener("input", function (e) { st.row = +e.target.value; draw(); });

    function cellAt(e) {
      const r = paper.getBoundingClientRect();
      const sx = (COLS * cell) / r.width;
      const i = Math.floor(((e.clientX - r.left) * sx) / cell), j = Math.floor(((e.clientY - r.top) * sx) / cell);
      if (i < 0 || j < 0 || i >= COLS || j >= ROWS) return null;
      return [i, j];
    }
    paper.addEventListener("mousedown", function (e) {
      const c = cellAt(e); if (!c) return;
      st.painting = !st.grid[c[1]][c[0]];
      st.grid[c[1]][c[0]] = st.painting; st.row = c[1] + 1; root.querySelector('[data-k="row"]').value = st.row; draw();
    });
    paper.addEventListener("mousemove", function (e) {
      if (st.painting === null) return;
      const c = cellAt(e); if (!c) return;
      if (st.grid[c[1]][c[0]] !== st.painting) { st.grid[c[1]][c[0]] = st.painting; draw(); }
    });
    window.addEventListener("mouseup", function () { st.painting = null; });
    paper.addEventListener("touchstart", function (e) { const t = e.touches[0]; const c = cellAt(t); if (!c) return; e.preventDefault(); st.painting = !st.grid[c[1]][c[0]]; st.grid[c[1]][c[0]] = st.painting; draw(); }, { passive: false });
    paper.addEventListener("touchmove", function (e) { const t = e.touches[0]; const c = cellAt(t); if (!c || st.painting === null) return; e.preventDefault(); st.grid[c[1]][c[0]] = st.painting; draw(); }, { passive: false });
    paper.addEventListener("touchend", function () { st.painting = null; });

    function isBind(i, j) { return st.bind && st.grid[j][i] && ((i * 2 + j * 3) % 6 === 0); }
    function rowHasMotif(j) { for (let i = 0; i < COLS; i++) if (st.grid[j][i]) return true; return false; }
    function motifSpan(j) { let a = -1, b = -1; for (let i = 0; i < COLS; i++) if (st.grid[j][i]) { if (a < 0) a = i; b = i; } return [a, b]; }

    function drawPaper() {
      const ctx = setupCanvas(paper, COLS * cell, ROWS * cell);
      ctx.fillStyle = cssVar("--surface"); ctx.fillRect(0, 0, COLS * cell, ROWS * cell);
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
        if (st.grid[j][i]) { ctx.fillStyle = isBind(i, j) ? "#0f6e6e" : "#d6a531"; ctx.fillRect(i * cell, j * cell, cell, cell); }
      }
      ctx.fillStyle = "rgba(214,165,49,.18)"; ctx.fillRect(0, (st.row - 1) * cell, COLS * cell, cell);
      ctx.strokeStyle = cssVar("--line-2"); ctx.lineWidth = 1;
      for (let i = 0; i <= COLS; i++) { ctx.globalAlpha = i % 4 === 0 ? 0.9 : 0.4; ctx.beginPath(); ctx.moveTo(i * cell + .5, 0); ctx.lineTo(i * cell + .5, ROWS * cell); ctx.stroke(); }
      for (let j = 0; j <= ROWS; j++) { ctx.globalAlpha = j % 4 === 0 ? 0.9 : 0.4; ctx.beginPath(); ctx.moveTo(0, j * cell + .5); ctx.lineTo(COLS * cell, j * cell + .5); ctx.stroke(); }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = cssVar("--accent"); ctx.lineWidth = 2; ctx.strokeRect(1, (st.row - 1) * cell + 1, COLS * cell - 2, cell - 2);
    }

    function drawCard() {
      const j = st.row - 1;
      const w = COLS * cell, h = 92;
      const ctx = setupCanvas(card, w, h);
      ctx.fillStyle = cssVar("--surface"); ctx.fillRect(0, 0, w, h);
      // card body
      ctx.fillStyle = "#e9d8b4"; ctx.strokeStyle = "#a88a5a"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.rect(4, 10, w - 8, 44); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#a88a5a"; ctx.beginPath(); ctx.arc(10, 32, 3, 0, 6.3); ctx.fill(); ctx.beginPath(); ctx.arc(w - 10, 32, 3, 0, 6.3); ctx.fill();
      const has = rowHasMotif(j);
      let lifts = 0;
      for (let i = 0; i < COLS; i++) {
        let lift;
        if (!has) lift = false;
        else if (st.tech === "kadhua") { const sp = motifSpan(j); lift = i >= sp[0] && i <= sp[1] ? (!st.grid[j][i] || isBind(i, j)) : false; }
        else lift = !st.grid[j][i] || isBind(i, j);
        const cx = i * cell + cell / 2, cy = 32;
        if (lift) { lifts++; ctx.fillStyle = "#2b1d17"; ctx.beginPath(); ctx.arc(cx, cy, 4.2, 0, 6.3); ctx.fill(); }
        else { ctx.strokeStyle = "rgba(120,90,50,.35)"; ctx.beginPath(); ctx.arc(cx, cy, 4.2, 0, 6.3); ctx.stroke(); }
        // hooks indicator
        ctx.fillStyle = lift ? "#0f6e6e" : cssVar("--line-2");
        ctx.fillRect(cx - 1.5, 60, 3, lift ? 26 : 12);
      }
      ctx.fillStyle = cssVar("--muted"); ctx.font = "10px system-ui"; ctx.fillText("card for row " + st.row, 6, 8);
      root.querySelector('[data-o="row"]').textContent = st.row;
      let txt;
      if (!has) txt = "Row " + st.row + " has <b>no motif</b>, so no zari pick is needed here — only the normal ground picks (plain weave cards).";
      else if (st.tech === "kadhua") txt = "Kadhua: the weaver lays a small zari spool by hand only across the motif. Inside the motif, ends that must be <b>lifted</b> (ground showing or binding points) are holes; outside the motif nothing matters for zari, because the zari never travels there. Lifted hooks: <b>" + lifts + "</b>.";
      else txt = "For this zari pick, <b>holes lift the warp ends where zari must HIDE</b> (the ground area): the zari slides under them, onto the back. No hole = end stays down = zari passes OVER it and shows on the front. " + (st.bind ? "Green squares are <b>binding points</b>: lifted on purpose to tie the long zari float down." : "") + " Lifted hooks: <b>" + lifts + "</b> of " + COLS + ".";
      root.querySelector('[data-o="cardtxt"]').innerHTML = txt;
    }

    function zariGrad(ctx, y, f, dull) {
      const g = ctx.createLinearGradient(0, y, 0, y + f);
      if (dull) { g.addColorStop(0, "#6e5418"); g.addColorStop(0.5, "#b38b2e"); g.addColorStop(1, "#6e5418"); }
      else { g.addColorStop(0, "#8a6414"); g.addColorStop(0.4, "#ffe08a"); g.addColorStop(0.6, "#e0b13e"); g.addColorStop(1, "#7a5810"); }
      return g;
    }
    function drawGround(ctx, x, y, f) {
      const h = f / 2;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        ctx.fillStyle = (a + b) % 2 === 0 ? "#7a1435" : "#a41f4a";
        ctx.fillRect(x + a * h, y + b * h, h, h);
      }
    }

    function drawCloth(cv, side) {
      const f = 13, w = COLS * f, h = ROWS * f;
      const ctx = setupCanvas(cv, w, h);
      for (let j = 0; j < ROWS; j++) {
        const has = rowHasMotif(j);
        const span = motifSpan(j);
        for (let ii = 0; ii < COLS; ii++) {
          const i = side === "back" ? COLS - 1 - ii : ii; // back is mirrored
          const x = ii * f, y = j * f;
          drawGround(ctx, x, y, f);
          const m = st.grid[j][i];
          if (side === "front") {
            if (m) {
              ctx.fillStyle = zariGrad(ctx, y, f, false); ctx.fillRect(x - 0.3, y + 1.2, f + 0.6, f - 2.4);
              if (isBind(i, j)) { ctx.fillStyle = "#7a1435"; ctx.fillRect(x + f * 0.35, y, f * 0.3, f); }
            } else if (has && st.tech === "cutwork") {
              // cut float tails show through edges slightly
              const nearL = i > 0 && st.grid[j][i - 1], nearR = i < COLS - 1 && st.grid[j][i + 1];
              if (nearL || nearR) { ctx.fillStyle = "rgba(214,165,49,.25)"; ctx.fillRect(x, y + f * 0.4, f, f * 0.2); }
            }
          } else {
            if (!has) continue;
            if (st.tech === "fekuwa") {
              if (!m) { ctx.fillStyle = zariGrad(ctx, y, f, true); ctx.fillRect(x - 0.3, y + 2, f + 0.6, f - 4); }
            } else if (st.tech === "cutwork") {
              if (!m) {
                const nearL = i > 0 && st.grid[j][i - 1], nearR = i < COLS - 1 && st.grid[j][i + 1];
                if (nearL || nearR) {
                  ctx.strokeStyle = "#b38b2e"; ctx.lineWidth = 1.6;
                  const dir = (side === "back") ? (nearL ? 1 : -1) : 1;
                  const sx = nearL ? (dir > 0 ? x + f : x) : (dir > 0 ? x : x + f);
                  for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(sx, y + 3 + k * 3.5); ctx.lineTo(sx + (nearL ? -1 : 1) * dir * (5 + k), y + 2 + k * 4.2); ctx.stroke(); }
                }
              }
            } else if (st.tech === "kadhua") {
              if (i >= span[0] && i <= span[1] && m) { ctx.fillStyle = "rgba(179,139,46,.55)"; ctx.fillRect(x, y + f * 0.38, f, f * 0.24); }
              if (i === span[0] || i === span[1]) { ctx.fillStyle = "#b38b2e"; ctx.beginPath(); ctx.arc(x + f / 2, y + f / 2, 2.4, 0, 6.3); ctx.fill(); }
            }
          }
        }
      }
    }

    function drawStats() {
      let motifCells = 0, figRows = 0, runs = 0, spanCells = 0;
      for (let j = 0; j < ROWS; j++) {
        let inRun = false;
        if (rowHasMotif(j)) { figRows++; const sp = motifSpan(j); spanCells += sp[1] - sp[0] + 1 + 2; }
        for (let i = 0; i < COLS; i++) {
          if (st.grid[j][i]) { motifCells++; if (!inRun) { runs++; inRun = true; } } else inRun = false;
        }
      }
      const fullWidth = figRows * COLS;
      const zFek = fullWidth, zKad = spanCells;
      function stat(l, v, n) { return '<div class="stat"><div class="stat-label">' + l + '</div><div class="stat-value">' + v + '</div><div class="stat-note">' + n + "</div></div>"; }
      let zariUsed, onCloth;
      if (st.tech === "kadhua") { zariUsed = zKad; onCloth = zKad; }
      else if (st.tech === "cutwork") { zariUsed = zFek; onCloth = motifCells + figRows * 2; }
      else { zariUsed = zFek; onCloth = zFek; }
      root.querySelector('[data-o="stats"]').innerHTML =
        stat("Zari picks needed", figRows, "rows that contain the motif") +
        stat("Zari thrown (cells)", zariUsed, st.tech === "kadhua" ? "only across each motif" : "full width every zari pick") +
        stat("Zari left in saree", onCloth, st.tech === "cutwork" ? "the rest was cut off & wasted" : "all of it stays (weight!)") +
        stat("Zari visible on front", motifCells, "the part you actually see") +
        stat("Separate hand spools", st.tech === "kadhua" ? Math.max(1, Math.round(runs / Math.max(1, figRows))) + "+ per row" : "0", st.tech === "kadhua" ? "one per motif section — slow!" : "one shuttle does it all");
      const t = {
        fekuwa: "<b>Fekuwa (continuous extra weft):</b> the zari is thrown from selvedge to selvedge on every figure pick. Where it isn't needed it lies loose on the back as long <b>floats</b>. Fast and strong, but heavy (lots of hidden zari) and the back floats can snag on jewellery.",
        cutwork: "<b>Cutwork:</b> woven exactly like fekuwa, then the loose back floats are <b>cut off</b>. Lighter and cheaper (and the cut zari is wasted). Flip to the back: short cut tails sit around each motif. Over years, motif edges can loosen slightly.",
        kadhua: "<b>Kadhua (discontinuous extra weft):</b> each motif gets its own small spool, worked back and forth only inside that motif, and turned around at its edge. The back is clean — no floats, no cut ends — and motifs are firmly locked. Takes far longer, so it costs far more. Kadhua is a mark of high-end handloom Banarasi."
      };
      root.querySelector('[data-o="techtxt"]').innerHTML = t[st.tech];
    }

    function draw() { drawPaper(); drawCard(); drawCloth(front, "front"); drawCloth(back, "back"); drawStats(); }
    document.addEventListener("silk-theme-change", draw);
    draw();
  }

  // =====================================================================
  // REPEAT / LAYOUT GENERATOR
  // =====================================================================
  function initRepeat(root) {
    let html = '<div class="controls"><div class="ctl">Motif<select data-k="motif">';
    Object.keys(MOTIFS).forEach(function (id) { html += '<option value="' + id + '">' + MOTIFS[id].name + "</option>"; });
    html += "</select></div>" +
      '<div class="ctl">Layout<div class="seg" data-k="layout">' +
      '<button type="button" data-v="straight">Straight</button><button type="button" data-v="halfdrop" class="on">Half-drop</button><button type="button" data-v="brick">Brick</button>' +
      '<button type="button" data-v="mirror">Mirror</button><button type="button" data-v="tossed">Tossed</button><button type="button" data-v="jaal">Jaal (net)</button></div></div></div>' +
      '<div class="controls">' +
      '<label class="ctl">Spacing: <span class="val" data-o="sp"></span><input type="range" min="4" max="16" step="0.5" value="8" data-k="spacing"></label>' +
      '<label class="ctl">Motif size: <span class="val" data-o="sz"></span><input type="range" min="2" max="12" step="0.5" value="5" data-k="size"></label>' +
      '<label class="ctl">Ground<input type="color" data-k="ground" value="#7a1435"></label>' +
      '<label class="ctl">Motif<input type="color" data-k="main" value="#d6a531"></label>' +
      '<label class="ctl">Accent<input type="color" data-k="accent" value="#2e9e4f"></label>' +
      '<label class="ctl"><span>Show repeat box</span><span class="ctl-row"><input type="checkbox" data-k="box" checked> on</span></label>' +
      "</div>" +
      '<div class="canvas-frame"><canvas></canvas></div>' +
      '<div class="readout-grid" data-o="stats"></div><div class="readout" data-o="txt" style="margin-top:12px"></div>';
    root.innerHTML = html;
    const st = { motif: "kairi", layout: "halfdrop", spacing: 8, size: 5, ground: "#7a1435", main: "#d6a531", accent: "#2e9e4f", box: true };
    const cv = root.querySelector("canvas");
    root.querySelector('[data-k="motif"]').value = st.motif;
    root.querySelector('[data-k="motif"]').addEventListener("change", function (e) { st.motif = e.target.value; draw(); });
    root.querySelector('[data-k="layout"]').addEventListener("click", function (e) {
      const b = e.target.closest("button"); if (!b) return;
      st.layout = b.getAttribute("data-v");
      this.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); });
      draw();
    });
    ["spacing", "size"].forEach(function (k) { root.querySelector('[data-k="' + k + '"]').addEventListener("input", function (e) { st[k] = +e.target.value; draw(); }); });
    ["ground", "main", "accent"].forEach(function (k) { root.querySelector('[data-k="' + k + '"]').addEventListener("input", function (e) { st[k] = e.target.value; draw(); }); });
    root.querySelector('[data-k="box"]').addEventListener("change", function (e) { st.box = e.target.checked; draw(); });

    function hash(a, b) { let h = (a * 374761393 + b * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return (h % 10000) / 10000; }

    function draw() {
      const W = 720, H = 400;
      const pxPerCm = 16; // canvas shows 45 cm × 25 cm of saree body
      const ctx = setupCanvas(cv, W, H);
      ctx.fillStyle = st.ground; ctx.fillRect(0, 0, W, H);
      // subtle weave texture
      ctx.globalAlpha = 0.08; ctx.fillStyle = "#000";
      for (let y = 0; y < H; y += 2) ctx.fillRect(0, y, W, 1);
      ctx.globalAlpha = 1;
      const sp = st.spacing * pxPerCm, sz = st.size * pxPerCm;
      root.querySelector('[data-o="sp"]').textContent = st.spacing + " cm";
      root.querySelector('[data-o="sz"]').textContent = st.size + " cm";
      let repW = sp, repH = sp;

      if (st.layout === "jaal") {
        // ogee-like net lines, motifs in half-drop at cell centres
        ctx.strokeStyle = st.main; ctx.lineWidth = Math.max(2, sz * 0.06); ctx.globalAlpha = 0.85;
        for (let cx = -sp; cx < W + sp; cx += sp) {
          ctx.beginPath();
          for (let y = -sp; y < H + sp; y += 2) {
            const x = cx + Math.sin((y / sp) * Math.PI) * sp * 0.5;
            if (y === -sp) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.beginPath();
          for (let y = -sp; y < H + sp; y += 2) {
            const x = cx + sp - Math.sin((y / sp) * Math.PI) * sp * 0.5;
            if (y === -sp) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        repW = sp; repH = sp;
      }
      let col = 0;
      for (let x = -sp; x < W + sp; x += sp, col++) {
        let row = 0;
        for (let y = -sp; y < H + sp; y += sp, row++) {
          let px = x, py = y, flip = false, rot = 0;
          if (st.layout === "halfdrop" && col % 2) py += sp / 2;
          if (st.layout === "brick" && row % 2) px += sp / 2;
          if (st.layout === "mirror") { flip = col % 2 === 1; }
          if (st.layout === "tossed") {
            const a = hash(((col % 4) + 4) % 4, ((row % 3) + 3) % 3), b = hash(((row % 3) + 3) % 3 + 7, ((col % 4) + 4) % 4 + 3);
            px += (a - 0.5) * sp * 0.45; py += (b - 0.5) * sp * 0.45; rot = (a - 0.5) * 1.6;
          }
          // Jaal: the net's closed "lens" cells are centred on the column lines, so shift motifs half a step left.
          if (st.layout === "jaal") { px = x - sp / 2; }
          drawMotif(ctx, st.motif, px + (sp - sz) / 2, py + (sp - sz) / 2, sz, st.main, st.accent, { flip: flip, rot: rot });
        }
      }
      if (st.layout === "halfdrop") { repW = 2 * sp; repH = sp; }
      if (st.layout === "brick") { repW = sp; repH = 2 * sp; }
      if (st.layout === "mirror") { repW = 2 * sp; repH = sp; }
      if (st.layout === "tossed") { repW = 4 * sp; repH = 3 * sp; }
      if (st.box) {
        ctx.setLineDash([7, 5]); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.2;
        ctx.strokeRect(Math.round(sp * 0.0) + 0.5 + 0, 0.5, repW, repH);
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(6, repH + 6 > H - 26 ? H - 30 : repH + 6, 150, 22);
        ctx.fillStyle = "#fff"; ctx.font = "700 12px system-ui"; ctx.fillText("one repeat unit", 14, (repH + 6 > H - 26 ? H - 30 : repH + 6) + 15);
      }
      // scale bar
      ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(W - 120, H - 30, 112, 22);
      ctx.fillStyle = "#fff"; ctx.fillRect(W - 112, H - 20, pxPerCm * 5, 3);
      ctx.font = "11px system-ui"; ctx.fillText("5 cm", W - 112 + pxPerCm * 5 + 6, H - 14);

      const repWcm = repW / pxPerCm, repHcm = repH / pxPerCm;
      const epi = 120, ppi = 110;
      const ends = Math.round((repWcm / 2.54) * epi), picks = Math.round((repHcm / 2.54) * ppi);
      function stat(l, v, n) { return '<div class="stat"><div class="stat-label">' + l + '</div><div class="stat-value">' + v + '</div><div class="stat-note">' + n + "</div></div>"; }
      const sareeWidthCm = 45 * 2.54;
      const totalEnds = 45 * epi;
      const repeatsAcross = (sareeWidthCm / repWcm).toFixed(1);
      root.querySelector('[data-o="stats"]').innerHTML =
        stat("Repeat unit", repWcm.toFixed(1) + " × " + repHcm.toFixed(1) + " cm", "width × height") +
        stat("Warp ends in 1 repeat", ends, "at an example 120 EPI") +
        stat("Picks (cards) in 1 repeat", picks, "at an example 110 PPI") +
        stat("Fits a 240-hook jacquard?", ends <= 240 ? "Yes" : "No", ends <= 240 ? "each hook can be tied to ~" + Math.floor(totalEnds / ends) + " ends across the width" : "needs a bigger jacquard or a smaller repeat") +
        stat("Repeats across width", repeatsAcross, "across a 45-inch (114 cm) saree body");
      const T = {
        straight: "<b>Straight (block) repeat:</b> motifs in neat rows and columns. Formal and orderly — but your eye easily sees the straight lines and gaps (unwanted stripes). Used for checks, coins, small regular butis.",
        halfdrop: "<b>Half-drop:</b> every second column drops by half a step. Gaps get filled, no obvious stripes — the most common way to scatter butis on a saree body. Notice the repeat box is now 2 columns wide.",
        brick: "<b>Brick:</b> every second ROW shifts sideways by half a step — like bricks in a wall. Similar effect to half-drop but staggered sideways.",
        mirror: "<b>Mirror repeat:</b> every other motif is flipped left-right, so pairs face each other (classic for peacocks and swans in pallus and borders). On a jacquard this is cheap: the harness can be tied 'point-wise' so the same hooks make both halves.",
        tossed: "<b>Tossed:</b> motifs look randomly scattered and turned. 'Random' is still a repeat — here the pattern repeats every 4 × 3 motifs. Feels modern, informal, natural.",
        jaal: "<b>Jaal (net):</b> motifs sit inside a connected lattice of curving lines (ogee). Covers the whole body evenly and looks rich — think Jangla and heavy brocades. Lots of zari = heavy and costly."
      };
      root.querySelector('[data-o="txt"]').innerHTML = T[st.layout];
    }
    draw();
  }

  // Motif gallery (static SVG cards built from the same library)
  function initGallery(root) {
    const ids = (root.getAttribute("data-ids") || Object.keys(MOTIFS).join(",")).split(",");
    let html = '<div class="grid-3">';
    ids.forEach(function (id) {
      if (!MOTIFS[id]) return;
      html += '<div class="card" style="text-align:center;padding:10px"><svg viewBox="0 0 120 120" style="width:100%;max-width:140px;height:auto;background:#7a1435;border-radius:10px">' +
        motifToSvg(id, 10, 10, 100, "#e0b13e", "#3fbf73", false) + '</svg><div style="font-weight:700;margin-top:6px">' + MOTIFS[id].name + "</div></div>";
    });
    root.innerHTML = html + "</div>";
  }

  function init() {
    document.querySelectorAll('[data-widget="jacquard"]').forEach(initJacquard);
    document.querySelectorAll('[data-widget="repeat"]').forEach(initRepeat);
    document.querySelectorAll('[data-widget="motif-gallery"]').forEach(initGallery);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.SilkMotifs = { MOTIFS: MOTIFS, toSvg: motifToSvg, draw: drawMotif };
})();
