// Weave draft engine + realistic fabric renderer.
// Usage: <div class="weave-widget" data-mode="basic|lab" data-presets="plain,twill22,..." data-start="plain"></div>
(function () {
  "use strict";

  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  // ---------- Preset library ----------
  // Each preset builds {shafts, treadles, threading[], tieup[s][t], treadling[], warpColors[], weftColors[]}
  function range(n, f) { const a = []; for (let i = 0; i < n; i++) a.push(f(i)); return a; }
  function emptyTie(S, T) { return range(S, function () { return range(T, function () { return false; }); }); }

  function straight(S, T, liftFn) {
    const tie = emptyTie(S, T);
    for (let t = 0; t < T; t++) for (let s = 0; s < S; s++) tie[s][t] = liftFn(s, t);
    return tie;
  }

  const PRESETS = {
    plain: {
      name: "Plain weave (1/1)",
      info: "Over 1, under 1. Each pick is the opposite of the last. Every crossing is as short as possible → the firmest, flattest, strongest cloth. Looks the same on both sides. Most saree bodies (Kanjeevaram, Katan Banarasi, Mysore crepe) use this as the ground.",
      build: function (W, P) {
        return { shafts: 2, treadles: 2, threading: range(W, function (i) { return i % 2; }),
          tieup: straight(2, 2, function (s, t) { return s === t; }), treadling: range(P, function (j) { return j % 2; }) };
      }
    },
    warprib: {
      name: "Warp rib (1/1 with 2 picks per shed)",
      info: "Each shed is used twice, so every warp end floats over 2 picks. Result: small ridges running ACROSS the cloth (made by the warp bumps). Used for textured borders and grosgrain-like bands.",
      build: function (W, P) {
        return { shafts: 2, treadles: 2, threading: range(W, function (i) { return i % 2; }),
          tieup: straight(2, 2, function (s, t) { return s === t; }), treadling: range(P, function (j) { return Math.floor(j / 2) % 2; }) };
      }
    },
    weftrib: {
      name: "Weft rib (pairs of warp ends)",
      info: "Warp ends are threaded in pairs on the same shaft, so every weft floats over 2 ends. Result: ribs running ALONG the length. Adds a fine lined texture.",
      build: function (W, P) {
        return { shafts: 2, treadles: 2, threading: range(W, function (i) { return Math.floor(i / 2) % 2; }),
          tieup: straight(2, 2, function (s, t) { return s === t; }), treadling: range(P, function (j) { return j % 2; }) };
      }
    },
    basket: {
      name: "Basket / matt weave (2/2)",
      info: "Plain weave done with pairs in BOTH directions. Gives a tiny chequerboard of squares. Softer and more open than plain weave but can shift/snag a little.",
      build: function (W, P) {
        return { shafts: 2, treadles: 2, threading: range(W, function (i) { return Math.floor(i / 2) % 2; }),
          tieup: straight(2, 2, function (s, t) { return s === t; }), treadling: range(P, function (j) { return Math.floor(j / 2) % 2; }) };
      }
    },
    twill21: {
      name: "Twill 2/1 (warp-faced)",
      info: "Each warp goes OVER 2 picks, UNDER 1, and each row shifts one step → a diagonal line. 3 shafts needed. Warp colour dominates the front (2/3 of surface). Softer drape than plain weave.",
      build: function (W, P) {
        return { shafts: 3, treadles: 3, threading: range(W, function (i) { return i % 3; }),
          tieup: straight(3, 3, function (s, t) { return s === t || s === (t + 1) % 3; }), treadling: range(P, function (j) { return j % 3; }) };
      }
    },
    twill12: {
      name: "Twill 1/2 (weft-faced)",
      info: "The reverse of 2/1: warp over 1, under 2. Now the WEFT colour dominates the front. Same diagonal, opposite colour balance. (The back of a 2/1 twill looks like this.)",
      build: function (W, P) {
        return { shafts: 3, treadles: 3, threading: range(W, function (i) { return i % 3; }),
          tieup: straight(3, 3, function (s, t) { return s === t; }), treadling: range(P, function (j) { return j % 3; }) };
      }
    },
    twill22: {
      name: "Twill 2/2 (balanced)",
      info: "Over 2, under 2, shifting one step each pick. 4 shafts. Clear 45° diagonal, equal warp and weft on both faces. Dense, soft, drapey — used for silk scarves and tie silk.",
      build: function (W, P) {
        return { shafts: 4, treadles: 4, threading: range(W, function (i) { return i % 4; }),
          tieup: straight(4, 4, function (s, t) { return s === t || s === (t + 1) % 4; }), treadling: range(P, function (j) { return j % 4; }) };
      }
    },
    twill31: {
      name: "Twill 3/1 (warp-faced)",
      info: "Warp over 3, under 1. Longer floats → smoother and shinier, warp colour very dominant. Steeper-looking diagonal in practice. 4 shafts.",
      build: function (W, P) {
        return { shafts: 4, treadles: 4, threading: range(W, function (i) { return i % 4; }),
          tieup: straight(4, 4, function (s, t) { return s !== (t + 3) % 4; }), treadling: range(P, function (j) { return j % 4; }) };
      }
    },
    chevron: {
      name: "Chevron / point twill",
      info: "Same 2/2 tie-up, but the THREADING goes 1-2-3-4-3-2 (forward then back). The diagonal reverses direction → zig-zag stripes running along the length. Shows that threading alone can change the pattern.",
      build: function (W, P) {
        const seq = [0, 1, 2, 3, 2, 1];
        return { shafts: 4, treadles: 4, threading: range(W, function (i) { return seq[i % 6]; }),
          tieup: straight(4, 4, function (s, t) { return s === t || s === (t + 1) % 4; }), treadling: range(P, function (j) { return j % 4; }) };
      }
    },
    diamond: {
      name: "Diamond (point threading + point treadling)",
      info: "Point threading (1-2-3-4-3-2) AND point treadling (1-2-3-4-3-2). The zig-zags meet and close into diamonds. Small diamond fields like this are common dobby designs in silk bodies and borders.",
      build: function (W, P) {
        const seq = [0, 1, 2, 3, 2, 1];
        return { shafts: 4, treadles: 4, threading: range(W, function (i) { return seq[i % 6]; }),
          tieup: straight(4, 4, function (s, t) { return s === t || s === (t + 1) % 4; }), treadling: range(P, function (j) { return seq[j % 6]; }) };
      }
    },
    satin5: {
      name: "Satin 5-end (warp-faced)",
      info: "Each warp floats over 4 picks and is tied down by just 1. The tie-down points are scattered (move of 2), so no diagonal shows → a smooth, mirror-like warp surface. 5 shafts. The shiniest weave, but long floats can snag.",
      build: function (W, P) {
        return { shafts: 5, treadles: 5, threading: range(W, function (i) { return i % 5; }),
          tieup: straight(5, 5, function (s, t) { return s !== (2 * t) % 5; }), treadling: range(P, function (j) { return j % 5; }) };
      }
    },
    sateen5: {
      name: "Sateen 5-end (weft-faced)",
      info: "Satin turned over: now each WEFT floats over 4 ends. Weft colour fills the face with a satin glow. Many Banarasi figured grounds use satin/sateen so colours glow.",
      build: function (W, P) {
        return { shafts: 5, treadles: 5, threading: range(W, function (i) { return i % 5; }),
          tieup: straight(5, 5, function (s, t) { return s === (2 * t) % 5; }), treadling: range(P, function (j) { return j % 5; }) };
      }
    },
    satin8: {
      name: "Satin 8-end (warp-faced)",
      info: "Warp floats over 7 picks. Even smoother and more liquid than 5-end satin — this is the luxury 'charmeuse/duchess' look. Needs 8 shafts and fine, dense yarn so the long floats stay put.",
      build: function (W, P) {
        return { shafts: 8, treadles: 8, threading: range(W, function (i) { return i % 8; }),
          tieup: straight(8, 8, function (s, t) { return s !== (3 * t) % 8; }), treadling: range(P, function (j) { return j % 8; }) };
      }
    },
    checks: {
      name: "Kattam checks (plain weave + colour stripes)",
      info: "Plain weave, but warp AND weft are arranged in colour stripes. Where colour A crosses colour A you get pure A; where A crosses B you get a mixed 'shot' square. This is how woven checks are made — by colour planning, not by the weave.",
      build: function (W, P) {
        return { shafts: 2, treadles: 2, threading: range(W, function (i) { return i % 2; }),
          tieup: straight(2, 2, function (s, t) { return s === t; }), treadling: range(P, function (j) { return j % 2; }),
          warpColors: range(W, function (i) { return Math.floor(i / 6) % 2; }), weftColors: range(P, function (j) { return Math.floor(j / 6) % 2; }) };
      }
    },
    random: {
      name: "Blank (design your own)",
      info: "Everything cleared except a straight threading. Click the tie-up and treadling grids to build your own weave and watch the cloth appear.",
      build: function (W, P, S, T) {
        S = S || 4; T = T || 4;
        return { shafts: S, treadles: T, threading: range(W, function (i) { return i % S; }), tieup: emptyTie(S, T), treadling: range(P, function (j) { return j % T; }) };
      }
    }
  };

  // ---------- Widget ----------
  function WeaveWidget(root) {
    this.root = root;
    this.mode = root.getAttribute("data-mode") || "basic";
    this.W = this.mode === "lab" ? 32 : 24;
    this.P = this.mode === "lab" ? 32 : 24;
    const presetAttr = root.getAttribute("data-presets");
    this.presetIds = presetAttr ? presetAttr.split(",") : Object.keys(PRESETS);
    this.colorA = { warp: cssVar("--warp") || "#0f6e6e", weft: cssVar("--weft") || "#c0275d" };
    this.palette = { warpA: "#127a78", warpB: "#e9c46a", weftA: "#c0275d", weftB: "#f4efe6" };
    this.view = "close";
    this.hover = null;
    this.build();
    this.loadPreset(root.getAttribute("data-start") || this.presetIds[0]);
  }

  WeaveWidget.prototype.build = function () {
    const self = this;
    const isLab = this.mode === "lab";
    let html = '<div class="draft-presets">';
    this.presetIds.forEach(function (id) {
      if (PRESETS[id]) html += '<button type="button" class="btn" data-preset="' + id + '">' + PRESETS[id].name + "</button>";
    });
    html += "</div>";
    html += '<div class="controls">' +
      '<label class="ctl">Warp colour A<input type="color" data-col="warpA" value="' + this.palette.warpA + '"></label>' +
      (isLab ? '<label class="ctl">Warp colour B<input type="color" data-col="warpB" value="' + this.palette.warpB + '"></label>' : "") +
      '<label class="ctl">Weft colour A<input type="color" data-col="weftA" value="' + this.palette.weftA + '"></label>' +
      (isLab ? '<label class="ctl">Weft colour B<input type="color" data-col="weftB" value="' + this.palette.weftB + '"></label>' : "") +
      '<div class="ctl">Cloth view<div class="seg" data-role="view"><button type="button" data-v="close" class="on">Close-up</button><button type="button" data-v="far">Zoomed out</button></div></div>';
    if (isLab) {
      html += '<label class="ctl">Shafts <span class="val" data-out="S"></span><input type="range" min="2" max="8" step="1" data-ctl="S"></label>' +
        '<label class="ctl">Treadles <span class="val" data-out="T"></span><input type="range" min="2" max="8" step="1" data-ctl="T"></label>' +
        '<div class="ctl">Quick tools<div class="ctl-row"><button class="btn" type="button" data-act="invert">Flip face/back</button><button class="btn" type="button" data-act="clear">Clear tie-up</button></div></div>';
    }
    html += "</div>";
    html += '<div class="draft-layout">' +
      '<div><div class="panel-label"><span>The weave draft (click grids to edit)</span></div><div class="canvas-frame"><canvas data-role="draft"></canvas></div>' +
      '<div class="draft-legend"><span><i style="background:var(--ink)"></i>filled = warp is UP (on top)</span><span><i></i>empty = weft on top</span></div></div>' +
      '<div><div class="panel-label"><span>The woven cloth (simulated)</span></div><div class="canvas-frame"><canvas data-role="cloth"></canvas></div></div>' +
      "</div>";
    html += '<div class="readout" data-role="hover" style="margin-top:12px">Hover over the big grid (drawdown) to see WHY each square is warp-up or weft-up.</div>';
    html += '<div class="readout-grid" data-role="stats"></div>';
    html += '<div class="readout" data-role="info" style="margin-top:12px"></div>';
    this.root.innerHTML = html;

    this.draftCanvas = this.root.querySelector('[data-role="draft"]');
    this.clothCanvas = this.root.querySelector('[data-role="cloth"]');

    this.root.querySelectorAll("[data-preset]").forEach(function (b) {
      b.addEventListener("click", function () { self.loadPreset(b.getAttribute("data-preset")); });
    });
    this.root.querySelectorAll("[data-col]").forEach(function (inp) {
      inp.addEventListener("input", function () { self.palette[inp.getAttribute("data-col")] = inp.value; self.render(); });
    });
    this.root.querySelectorAll('[data-role="view"] button').forEach(function (b) {
      b.addEventListener("click", function () {
        self.view = b.getAttribute("data-v");
        self.root.querySelectorAll('[data-role="view"] button').forEach(function (x) { x.classList.toggle("on", x === b); });
        self.render();
      });
    });
    if (isLab) {
      const sIn = this.root.querySelector('[data-ctl="S"]');
      const tIn = this.root.querySelector('[data-ctl="T"]');
      sIn.addEventListener("input", function () { self.resize(+sIn.value, self.d.treadles); });
      tIn.addEventListener("input", function () { self.resize(self.d.shafts, +tIn.value); });
      this.root.querySelector('[data-act="invert"]').addEventListener("click", function () {
        for (let s = 0; s < self.d.shafts; s++) for (let t = 0; t < self.d.treadles; t++) self.d.tieup[s][t] = !self.d.tieup[s][t];
        self.render();
      });
      this.root.querySelector('[data-act="clear"]').addEventListener("click", function () {
        self.d.tieup = emptyTie(self.d.shafts, self.d.treadles); self.render();
      });
    }

    this.draftCanvas.addEventListener("click", function (e) { self.onDraftClick(e); });
    this.draftCanvas.addEventListener("mousemove", function (e) { self.onDraftHover(e); });
    this.draftCanvas.addEventListener("mouseleave", function () { self.hover = null; self.renderHover(); self.render(); });
    document.addEventListener("silk-theme-change", function () { self.render(); });
  };

  WeaveWidget.prototype.resize = function (S, T) {
    const d = this.d;
    const tie = emptyTie(S, T);
    for (let s = 0; s < Math.min(S, d.shafts); s++) for (let t = 0; t < Math.min(T, d.treadles); t++) tie[s][t] = d.tieup[s][t];
    // A straight threading/treadling stays straight (1-2-3-…-S) when the count changes.
    const straightThread = d.threading.every(function (v, i) { return v === i % d.shafts; });
    const straightTread = d.treadling.every(function (v, j) { return v === j % d.treadles; });
    d.shafts = S; d.treadles = T; d.tieup = tie;
    for (let i = 0; i < d.threading.length; i++) if (straightThread || d.threading[i] >= S) d.threading[i] = i % S;
    for (let j = 0; j < d.treadling.length; j++) if (straightTread || d.treadling[j] >= T) d.treadling[j] = j % T;
    this.render();
  };

  WeaveWidget.prototype.loadPreset = function (id) {
    const p = PRESETS[id] || PRESETS.plain;
    this.presetId = id;
    const d = p.build(this.W, this.P);
    if (!d.warpColors) d.warpColors = range(this.W, function () { return 0; });
    if (!d.weftColors) d.weftColors = range(this.P, function () { return 0; });
    this.d = d;
    this.root.querySelectorAll("[data-preset]").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-preset") === id); });
    const sIn = this.root.querySelector('[data-ctl="S"]');
    if (sIn) { sIn.value = d.shafts; this.root.querySelector('[data-ctl="T"]').value = d.treadles; }
    this.root.querySelector('[data-role="info"]').innerHTML = "<b>" + p.name + ":</b> " + p.info;
    this.render();
  };

  // drawdown[j][i] = true when warp end i is lifted on pick j (warp shows on top)
  WeaveWidget.prototype.drawdown = function () {
    const d = this.d, out = [];
    for (let j = 0; j < this.P; j++) {
      const row = [];
      const t = d.treadling[j];
      for (let i = 0; i < this.W; i++) {
        const s = d.threading[i];
        row.push(t >= 0 && s >= 0 ? Boolean(d.tieup[s][t]) : false);
      }
      out.push(row);
    }
    return out;
  };

  WeaveWidget.prototype.geom = function () {
    const d = this.d;
    const c = this.mode === "lab" ? 13 : 14;
    const gap = Math.round(c * 0.6);
    const m = 6;
    const g = { c: c, gap: gap, m: m };
    g.warpStripY = m;
    g.threadY = m + c + gap;
    g.ddY = g.threadY + d.shafts * c + gap;
    g.x0 = m;
    g.tieX = g.x0 + this.W * c + gap;
    g.weftStripX = g.tieX + d.treadles * c + gap;
    g.width = g.weftStripX + c + m;
    g.height = g.ddY + this.P * c + m;
    return g;
  };

  WeaveWidget.prototype.hit = function (e) {
    const r = this.draftCanvas.getBoundingClientRect();
    const g = this.geom();
    const scale = g.width / r.width;
    const x = (e.clientX - r.left) * scale, y = (e.clientY - r.top) * scale;
    const c = g.c, d = this.d;
    function inBox(bx, by, cols, rows) {
      if (x < bx || y < by || x >= bx + cols * c || y >= by + rows * c) return null;
      return { col: Math.floor((x - bx) / c), row: Math.floor((y - by) / c) };
    }
    let h;
    if ((h = inBox(g.x0, g.warpStripY, this.W, 1))) return { area: "warpStrip", i: h.col };
    if ((h = inBox(g.x0, g.threadY, this.W, d.shafts))) return { area: "thread", i: h.col, s: d.shafts - 1 - h.row };
    if ((h = inBox(g.tieX, g.threadY, d.treadles, d.shafts))) return { area: "tie", t: h.col, s: d.shafts - 1 - h.row };
    if ((h = inBox(g.tieX, g.ddY, d.treadles, this.P))) return { area: "treadle", t: h.col, j: h.row };
    if ((h = inBox(g.weftStripX, g.ddY, 1, this.P))) return { area: "weftStrip", j: h.row };
    if ((h = inBox(g.x0, g.ddY, this.W, this.P))) return { area: "dd", i: h.col, j: h.row };
    return null;
  };

  WeaveWidget.prototype.onDraftClick = function (e) {
    const h = this.hit(e);
    if (!h) return;
    const d = this.d;
    if (h.area === "thread") d.threading[h.i] = h.s;
    else if (h.area === "tie") d.tieup[h.s][h.t] = !d.tieup[h.s][h.t];
    else if (h.area === "treadle") d.treadling[h.j] = d.treadling[h.j] === h.t ? -1 : h.t;
    else if (h.area === "warpStrip" && this.mode === "lab") d.warpColors[h.i] = d.warpColors[h.i] ? 0 : 1;
    else if (h.area === "weftStrip" && this.mode === "lab") d.weftColors[h.j] = d.weftColors[h.j] ? 0 : 1;
    else return;
    this.render();
  };

  WeaveWidget.prototype.onDraftHover = function (e) {
    const h = this.hit(e);
    const key = h ? JSON.stringify(h) : null;
    if (key === this._lastHover) return;
    this._lastHover = key;
    this.hover = h;
    this.render();
    this.renderHover();
  };

  WeaveWidget.prototype.renderHover = function () {
    const out = this.root.querySelector('[data-role="hover"]');
    const h = this.hover, d = this.d;
    if (!h) { out.innerHTML = "Hover over the big grid (drawdown) to see WHY each square is warp-up or weft-up. Click the <b>threading</b> (top), <b>tie-up</b> (top-right) or <b>treadling</b> (right) to change the weave."; return; }
    if (h.area === "dd") {
      const s = d.threading[h.i], t = d.treadling[h.j];
      if (t < 0) { out.innerHTML = "Pick " + (h.j + 1) + ": no treadle pressed → nothing lifted → weft on top everywhere."; return; }
      const lifted = [];
      for (let k = 0; k < d.shafts; k++) if (d.tieup[k][t]) lifted.push(k + 1);
      const up = d.tieup[s][t];
      out.innerHTML = "<b>Warp end " + (h.i + 1) + "</b> is threaded on <b>shaft " + (s + 1) + "</b>. On <b>pick " + (h.j + 1) +
        "</b> the weaver presses <b>treadle " + (t + 1) + "</b>, which lifts shaft" + (lifted.length === 1 ? " " : "s ") + (lifted.length ? lifted.join(", ") : "— none") + ". " +
        (up ? 'Shaft ' + (s + 1) + ' is lifted → this warp end goes <b class="c-warp">UP</b> → the weft passes UNDER it → <b>warp shows on top</b> (filled square).'
          : 'Shaft ' + (s + 1) + ' stays down → the weft passes OVER this end → <b class="c-weft">weft shows on top</b> (empty square).');
    } else if (h.area === "thread") {
      out.innerHTML = "<b>Threading:</b> click to put warp end " + (h.i + 1) + " on shaft " + (h.s + 1) + ". (Each end goes through exactly one shaft.)";
    } else if (h.area === "tie") {
      out.innerHTML = "<b>Tie-up:</b> click to make treadle " + (h.t + 1) + " " + (d.tieup[h.s][h.t] ? "STOP lifting" : "ALSO lift") + " shaft " + (h.s + 1) + ".";
    } else if (h.area === "treadle") {
      out.innerHTML = "<b>Treadling:</b> click to press treadle " + (h.t + 1) + " on pick " + (h.j + 1) + ". (One treadle per pick here; click again to clear.)";
    } else if (h.area === "warpStrip" || h.area === "weftStrip") {
      out.innerHTML = this.mode === "lab" ? "<b>Colour strip:</b> click to switch this thread between colour A and colour B. Stripes in both = checks." : "Colour strip (editable in the Weave Lab).";
    }
  };

  function setupCanvas(cv, w, h) {
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + "px"; cv.style.height = h + "px";
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  WeaveWidget.prototype.render = function () {
    const d = this.d;
    if (!d) return;
    const dd = this.drawdown();
    this.renderDraft(dd);
    this.renderCloth(dd);
    this.renderStats(dd);
    const sOut = this.root.querySelector('[data-out="S"]');
    if (sOut) { sOut.textContent = d.shafts; this.root.querySelector('[data-out="T"]').textContent = d.treadles; }
  };

  WeaveWidget.prototype.warpCol = function (i) { return this.d.warpColors[i] ? this.palette.warpB : this.palette.warpA; };
  WeaveWidget.prototype.weftCol = function (j) { return this.d.weftColors[j] ? this.palette.weftB : this.palette.weftA; };

  WeaveWidget.prototype.renderDraft = function (dd) {
    const d = this.d, g = this.geom(), c = g.c;
    const ctx = setupCanvas(this.draftCanvas, g.width, g.height);
    const ink = cssVar("--ink"), line = cssVar("--line-2"), surface = cssVar("--surface"), muted = cssVar("--muted");
    const hl = "rgba(214,165,49,.35)";
    ctx.fillStyle = surface; ctx.fillRect(0, 0, g.width, g.height);

    function grid(x, y, cols, rows) {
      ctx.strokeStyle = line; ctx.lineWidth = 1;
      for (let k = 0; k <= cols; k++) { ctx.beginPath(); ctx.moveTo(x + k * c + .5, y); ctx.lineTo(x + k * c + .5, y + rows * c); ctx.stroke(); }
      for (let k = 0; k <= rows; k++) { ctx.beginPath(); ctx.moveTo(x, y + k * c + .5); ctx.lineTo(x + cols * c, y + k * c + .5); ctx.stroke(); }
    }
    function cell(x, y, col) { ctx.fillStyle = col; ctx.fillRect(x + 1.5, y + 1.5, c - 2, c - 2); }

    // Highlight row/column under hover
    const h = this.hover;
    if (h && h.area === "dd") {
      const s = d.threading[h.i], t = d.treadling[h.j];
      ctx.fillStyle = hl;
      ctx.fillRect(g.x0 + h.i * c, g.threadY, c, d.shafts * c);
      ctx.fillRect(g.x0, g.ddY + h.j * c, this.W * c, c);
      ctx.fillRect(g.x0 + h.i * c, g.ddY, c, this.P * c);
      ctx.fillRect(g.tieX, g.ddY + h.j * c, d.treadles * c, c);
      if (t >= 0) ctx.fillRect(g.tieX + t * c, g.threadY, c, d.shafts * c);
      if (s >= 0) ctx.fillRect(g.tieX, g.threadY + (d.shafts - 1 - s) * c, d.treadles * c, c);
    }

    // Colour strips
    for (let i = 0; i < this.W; i++) cell(g.x0 + i * c, g.warpStripY, this.warpCol(i));
    for (let j = 0; j < this.P; j++) cell(g.weftStripX, g.ddY + j * c, this.weftCol(j));
    grid(g.x0, g.warpStripY, this.W, 1);
    grid(g.weftStripX, g.ddY, 1, this.P);

    // Threading
    grid(g.x0, g.threadY, this.W, d.shafts);
    for (let i = 0; i < this.W; i++) {
      const s = d.threading[i];
      if (s >= 0) cell(g.x0 + i * c, g.threadY + (d.shafts - 1 - s) * c, ink);
    }
    // Tie-up
    grid(g.tieX, g.threadY, d.treadles, d.shafts);
    for (let s = 0; s < d.shafts; s++) for (let t = 0; t < d.treadles; t++) {
      if (d.tieup[s][t]) cell(g.tieX + t * c, g.threadY + (d.shafts - 1 - s) * c, cssVar("--accent"));
    }
    // Treadling
    grid(g.tieX, g.ddY, d.treadles, this.P);
    for (let j = 0; j < this.P; j++) {
      const t = d.treadling[j];
      if (t >= 0) cell(g.tieX + t * c, g.ddY + j * c, ink);
    }
    // Drawdown
    grid(g.x0, g.ddY, this.W, this.P);
    for (let j = 0; j < this.P; j++) for (let i = 0; i < this.W; i++) {
      if (dd[j][i]) cell(g.x0 + i * c, g.ddY + j * c, ink);
    }
    if (h && h.area === "dd") {
      ctx.strokeStyle = cssVar("--gold-bright"); ctx.lineWidth = 2.5;
      ctx.strokeRect(g.x0 + h.i * c + 1, g.ddY + h.j * c + 1, c - 1, c - 1);
    }
    // Labels
    ctx.fillStyle = muted; ctx.font = "600 9px system-ui, sans-serif";
    ctx.textAlign = "center";
    for (let s = 0; s < d.shafts; s++) ctx.fillText(String(s + 1), g.tieX + d.treadles * c + c / 2 + g.gap / 2 - 1, g.threadY + (d.shafts - 1 - s) * c + c * 0.72);
  };

  WeaveWidget.prototype.renderCloth = function (dd) {
    const far = this.view === "far";
    const tiles = far ? 3 : 1;
    const f = far ? (this.mode === "lab" ? 5 : 6) : (this.mode === "lab" ? 11 : 14);
    const cols = this.W * tiles, rows = this.P * tiles;
    const w = cols * f, h = rows * f;
    const ctx = setupCanvas(this.clothCanvas, w, h);
    ctx.fillStyle = "#1a1210"; ctx.fillRect(0, 0, w, h);
    const W = this.W, P = this.P, self = this;

    function up(j, i) { return dd[((j % P) + P) % P][((i % W) + W) % W]; }

    function shade(hex, amt) {
      let r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
      if (amt >= 0) { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; }
      else { r *= 1 + amt; g *= 1 + amt; b *= 1 + amt; }
      return "rgb(" + Math.round(r) + "," + Math.round(g) + "," + Math.round(b) + ")";
    }

    const inset = far ? 0.06 : 0.1;
    // Weft (horizontal) layer first — they're under the warp where warp is up
    for (let j = 0; j < rows; j++) {
      const col = self.weftCol(j % P);
      for (let i = 0; i < cols; i++) {
        if (up(j, i)) continue;
        const x = i * f, y = j * f;
        const gr = ctx.createLinearGradient(0, y, 0, y + f);
        gr.addColorStop(0, shade(col, -0.45)); gr.addColorStop(0.35, shade(col, 0.18)); gr.addColorStop(0.55, shade(col, 0.05)); gr.addColorStop(1, shade(col, -0.5));
        ctx.fillStyle = gr;
        const leftOpen = !up(j, i - 1), rightOpen = !up(j, i + 1);
        ctx.fillRect(x - 0.5, y + f * inset, f + 1, f * (1 - 2 * inset));
        if (!rightOpen) { ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(x + f - f * 0.12, y + f * inset, f * 0.12, f * (1 - 2 * inset)); }
        if (!leftOpen) { ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(x, y + f * inset, f * 0.12, f * (1 - 2 * inset)); }
      }
    }
    // Warp (vertical) on top where lifted
    for (let i = 0; i < cols; i++) {
      const col = self.warpCol(i % W);
      for (let j = 0; j < rows; j++) {
        if (!up(j, i)) continue;
        const x = i * f, y = j * f;
        const gr = ctx.createLinearGradient(x, 0, x + f, 0);
        gr.addColorStop(0, shade(col, -0.45)); gr.addColorStop(0.35, shade(col, 0.2)); gr.addColorStop(0.55, shade(col, 0.06)); gr.addColorStop(1, shade(col, -0.5));
        ctx.fillStyle = gr;
        ctx.fillRect(x + f * inset, y - 0.5, f * (1 - 2 * inset), f + 1);
        const topOpen = !up(j - 1, i), botOpen = !up(j + 1, i);
        if (topOpen) { ctx.fillStyle = "rgba(0,0,0,.33)"; ctx.fillRect(x + f * inset, y, f * (1 - 2 * inset), f * 0.14); }
        if (botOpen) { ctx.fillStyle = "rgba(0,0,0,.33)"; ctx.fillRect(x + f * inset, y + f - f * 0.14, f * (1 - 2 * inset), f * 0.14); }
      }
    }
    // Soft sheen sweep
    const sheen = ctx.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, "rgba(255,255,255,0)"); sheen.addColorStop(0.45, "rgba(255,255,255,.08)"); sheen.addColorStop(0.55, "rgba(255,255,255,.12)"); sheen.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sheen; ctx.fillRect(0, 0, w, h);
  };

  WeaveWidget.prototype.renderStats = function (dd) {
    const W = this.W, P = this.P;
    let warpUp = 0, maxWarpFloat = 0, maxWeftFloat = 0, crossings = 0;
    for (let i = 0; i < W; i++) {
      let run = 0;
      for (let j = 0; j < P; j++) {
        if (dd[j][i]) { warpUp++; run++; if (run > maxWarpFloat) maxWarpFloat = run; } else run = 0;
        if (j > 0 && dd[j][i] !== dd[j - 1][i]) crossings++;
      }
    }
    for (let j = 0; j < P; j++) {
      let run = 0;
      for (let i = 0; i < W; i++) {
        if (!dd[j][i]) { run++; if (run > maxWeftFloat) maxWeftFloat = run; } else run = 0;
        if (i > 0 && dd[j][i] !== dd[j][i - 1]) crossings++;
      }
    }
    const pct = Math.round((warpUp / (W * P)) * 100);
    const longest = Math.max(maxWarpFloat, maxWeftFloat);
    const density = crossings / (2 * W * P - W - P);

    let face = "Balanced (warp and weft show equally)";
    if (pct >= 62) face = "Warp-faced (warp colour dominates)";
    else if (pct <= 38) face = "Weft-faced (weft colour dominates)";
    if (pct === 0) face = "Nothing lifted — weft only (not real cloth)";
    if (pct === 100) face = "Everything lifted — warp only (not real cloth)";

    let feel;
    if (longest <= 1) feel = "Firm, flat, crisp, strongest. Least shine.";
    else if (longest <= 2) feel = "Still firm; a little softer with slight texture.";
    else if (longest <= 4) feel = "Softer drape, smoother & shinier surface.";
    else if (longest <= 7) feel = "Very smooth & lustrous, but floats can snag — needs fine, dense yarn.";
    else feel = "Floats too long for wearable cloth — threads would hang loose. Designers add binding points to stop this.";

    const html =
      stat("Warp on face", pct + "%", face) +
      stat("Longest warp float", maxWarpFloat, "warp passes over this many picks in a row") +
      stat("Longest weft float", maxWeftFloat, "weft passes over this many ends in a row") +
      stat("Interlacing density", Math.round(density * 100) + "%", "100% = plain weave (max crossings)") +
      stat("Predicted feel", longest <= 1 ? "Firm" : longest <= 4 ? "Soft" : "Silky / loose", feel);
    this.root.querySelector('[data-role="stats"]').innerHTML = html;

    function stat(label, value, note) {
      return '<div class="stat"><div class="stat-label">' + label + '</div><div class="stat-value">' + value + '</div><div class="stat-note">' + note + "</div></div>";
    }
  };

  function init() {
    document.querySelectorAll(".weave-widget").forEach(function (el) { new WeaveWidget(el); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.SilkWeave = { PRESETS: PRESETS };
})();
