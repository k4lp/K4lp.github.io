// Widgets for chapters 1–3: twist, denier, shot silk (dhoop-chhaon), ikat.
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
  function hexToRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function rgbStr(c) { return "rgb(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + ")"; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function scale(c, k) { return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)]; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function bars(rows) {
    let h = '<div class="bars">';
    rows.forEach(function (r) {
      h += '<div class="bar-row"><span>' + r[0] + '</span><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(r[1]) + '%;background:' + (r[2] || "var(--accent)") + '"></div></div><span class="bar-val">' + Math.round(r[1]) + "</span></div>";
    });
    return h + "</div>";
  }

  // =====================================================================
  // TWIST
  // =====================================================================
  function initTwist(root) {
    root.innerHTML =
      '<div class="controls">' +
      '<div class="ctl">Twist direction<div class="seg" data-k="dir"><button type="button" data-v="S">S twist</button><button type="button" data-v="Z" class="on">Z twist</button></div></div>' +
      '<label class="ctl">Twist amount: <span class="val" data-o="tpm"></span><input type="range" min="0" max="3200" step="20" value="120" data-k="tpm"></label>' +
      '<div class="ctl">Strands (ply)<div class="seg" data-k="ply"><button type="button" data-v="1" class="on">1 (single)</button><button type="button" data-v="2">2-ply</button><button type="button" data-v="3">3-ply</button></div></div>' +
      '<div class="ctl">Jump to<div class="seg" data-k="jump"><button type="button" data-v="0">Raw (0)</button><button type="button" data-v="150">Tram</button><button type="button" data-v="600">Organzine</button><button type="button" data-v="2600">Crepe</button></div></div>' +
      "</div>" +
      '<div class="split"><div><div class="panel-label"><span>Yarn (twist exaggerated so you can see it)</span></div><div class="canvas-frame"><canvas></canvas></div></div>' +
      '<div><div class="panel-label"><span>What this yarn does</span></div><div class="readout" data-o="read"></div><div data-o="bars"></div></div></div>';
    const st = { dir: "Z", tpm: 120, ply: 1 };
    const cv = root.querySelector("canvas");
    const tpmIn = root.querySelector('[data-k="tpm"]');

    root.querySelectorAll(".seg").forEach(function (seg) {
      seg.addEventListener("click", function (e) {
        const b = e.target.closest("button"); if (!b) return;
        const k = seg.getAttribute("data-k"), v = b.getAttribute("data-v");
        if (k === "jump") { st.tpm = +v; tpmIn.value = v; }
        else {
          st[k] = k === "ply" ? +v : v;
          seg.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); });
        }
        draw();
      });
    });
    tpmIn.addEventListener("input", function () { st.tpm = +tpmIn.value; draw(); });
    document.addEventListener("silk-theme-change", draw);

    function draw() {
      const W = 420, H = 330;
      const ctx = setupCanvas(cv, W, H);
      ctx.fillStyle = cssVar("--surface"); ctx.fillRect(0, 0, W, H);
      const top = 18, bot = H - 18, len = bot - top;
      const turnsVisible = st.tpm === 0 ? 0 : 0.4 + Math.sqrt(st.tpm) / 5.8;
      const sign = st.dir === "S" ? 1 : -1; // see note: screen-y down; + gives "\" on front = S
      const warpCol = hexToRgb("#e8dcc0");
      const pts = [];

      function addHelixTube(cx, R, nFil, filR, turns, dirSign, phase0, baseCol, axisFn) {
        for (let k = 0; k < nFil; k++) {
          const ph = phase0 + (2 * Math.PI * k) / nFil;
          for (let y = top; y <= bot; y += 1.2) {
            const a = dirSign * 2 * Math.PI * turns * ((y - top) / len) + ph;
            const ax = axisFn ? axisFn(y) : { x: cx, z: 0 };
            const x = ax.x + R * Math.sin(a);
            const z = ax.z + Math.cos(a);
            pts.push({ x: x, y: y, z: z, r: filR, c: baseCol });
          }
        }
      }

      if (st.ply === 1) {
        addHelixTube(W / 2, 22, 9, 4.2, turnsVisible, sign, 0, warpCol, null);
      } else {
        // Each single strand twisted one way, then plied the opposite way around the yarn axis.
        const plyTurns = Math.max(1.2, turnsVisible * 0.55);
        const plySign = -sign;
        const plyR = st.ply === 2 ? 16 : 19;
        const cols = [hexToRgb("#e8dcc0"), hexToRgb("#d9c79c"), hexToRgb("#f1e6cf")];
        for (let p = 0; p < st.ply; p++) {
          const pPhase = (2 * Math.PI * p) / st.ply;
          const axis = (function (pp) {
            return function (y) {
              const a = plySign * 2 * Math.PI * plyTurns * ((y - top) / len) + pp;
              return { x: W / 2 + plyR * Math.sin(a), z: 2.2 * Math.cos(a) };
            };
          })(pPhase);
          addHelixTube(0, 10, 6, 3.4, turnsVisible * 1.3, sign, 0, cols[p], axis);
        }
      }
      pts.sort(function (a, b) { return a.z - b.z; });
      const minZ = pts[0].z, maxZ = pts[pts.length - 1].z + 1e-6;
      pts.forEach(function (p) {
        const t = clamp((p.z - minZ) / (maxZ - minZ), 0, 1);
        const c = scale(p.c, 0.45 + 0.65 * t);
        ctx.fillStyle = rgbStr(c);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      });
      // Letter guide
      ctx.font = "700 64px Georgia, serif";
      ctx.fillStyle = cssVar("--gold");
      ctx.globalAlpha = 0.85;
      const visibleDir = st.ply === 1 ? st.dir : (st.dir === "S" ? "Z" : "S");
      ctx.fillText(visibleDir, 26, 80);
      ctx.globalAlpha = 1;
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillStyle = cssVar("--muted");
      ctx.fillText(st.ply === 1 ? "spiral slope = middle of '" + st.dir + "'" : "ply twist " + visibleDir + " (singles " + st.dir + ")", 22, 100);
      ctx.fillText(st.tpm + " turns / metre ≈ " + (st.tpm / 39.37).toFixed(1) + " TPI", 22, H - 26);

      root.querySelector('[data-o="tpm"]').textContent = st.tpm + " TPM (" + (st.tpm / 39.37).toFixed(1) + " TPI)";
      let name, text;
      if (st.tpm === 0) { name = "Untwisted raw silk"; text = "Filaments just lie side by side, held only by gum. Very shiny but fuzzes, splits and breaks — not used directly for weaving (except some special weft effects)."; }
      else if (st.tpm < 300) { name = "TRAM-type (low twist) → used as WEFT"; text = "Filaments stay flat and spread out, so they reflect a lot of light and cover the warp well. Soft, lustrous, full. Weak on its own — fine for weft which isn't under tension."; }
      else if (st.tpm < 1000) { name = "ORGANZINE-type (medium twist) → used as WARP"; text = "Twist locks filaments together so the yarn survives the constant tension and rubbing of the loom. A little less shiny than tram, much stronger."; }
      else if (st.tpm < 2000) { name = "Hard twist (voile/organza type)"; text = "Yarn becomes round, firm and crisp. Fabric made from it feels dry and is more see-through (gaps between round yarns)."; }
      else { name = "CREPE yarn (very high twist)"; text = "So much twist that the yarn wants to snap back and kink when wetted. Woven into cloth and degummed, it crinkles — giving crepe, georgette and chiffon their grainy, springy, matte feel."; }
      if (st.ply > 1) text += " <br><br><b>" + st.ply + "-ply:</b> " + st.ply + " twisted singles are twisted together in the OPPOSITE direction. The two twists balance, so the yarn doesn't snarl, and it becomes rounder, thicker and stronger (think Kanjeevaram's 3-ply).";
      root.querySelector('[data-o="read"]').innerHTML = "<b>" + name + "</b><br>" + text;

      const t = st.tpm;
      const shine = clamp(100 - Math.sqrt(t) * 1.55, 12, 100) - (st.ply - 1) * 6;
      const strength = clamp(30 + Math.min(t, 700) / 10 - Math.max(0, t - 1800) / 60, 15, 100) + (st.ply - 1) * 12;
      const soft = clamp(95 - t / 32, 10, 95) - (st.ply - 1) * 8;
      const crinkle = clamp((t - 1200) / 18, 0, 100);
      root.querySelector('[data-o="bars"]').innerHTML = bars([
        ["Shine", shine, "var(--gold)"], ["Strength", clamp(strength, 0, 100), "var(--warp)"], ["Softness", clamp(soft, 0, 100), "var(--weft)"], ["Crinkle / grain", crinkle, "var(--extra)"]
      ]);
    }
    draw();
  }

  // =====================================================================
  // DENIER
  // =====================================================================
  function initDenier(root) {
    root.innerHTML =
      '<div class="controls">' +
      '<label class="ctl">Denier of ONE strand: <span class="val" data-o="d"></span><input type="range" min="10" max="150" step="1" value="21" data-k="den"></label>' +
      '<label class="ctl">Strands (ply): <span class="val" data-o="p"></span><input type="range" min="1" max="4" step="1" value="1" data-k="ply"></label>' +
      '<label class="ctl">Warp ends in saree: <span class="val" data-o="e"></span><input type="range" min="2000" max="9000" step="100" value="5600" data-k="ends"></label>' +
      "</div>" +
      '<div class="split"><div><div class="panel-label"><span>Cross-sections, true relative size</span></div><div class="canvas-frame"><canvas></canvas></div></div>' +
      '<div><div class="panel-label"><span>The numbers</span></div><div class="readout-grid" data-o="stats" style="margin-top:0"></div></div></div>';
    const cv = root.querySelector("canvas");
    const inputs = root.querySelectorAll("input");
    inputs.forEach(function (i) { i.addEventListener("input", draw); });
    document.addEventListener("silk-theme-change", draw);

    function diamUm(den) { // silk density ≈ 1.34 g/cm³
      const area = den / 9e5 / 1.34; // cm²
      return Math.sqrt((4 * area) / Math.PI) * 1e4;
    }
    function draw() {
      const den = +root.querySelector('[data-k="den"]').value;
      const ply = +root.querySelector('[data-k="ply"]').value;
      const ends = +root.querySelector('[data-k="ends"]').value;
      const total = den * ply;
      root.querySelector('[data-o="d"]').textContent = den + " den";
      root.querySelector('[data-o="p"]').textContent = ply;
      root.querySelector('[data-o="e"]').textContent = ends.toLocaleString();

      const W = 420, H = 250;
      const ctx = setupCanvas(cv, W, H);
      ctx.fillStyle = cssVar("--surface"); ctx.fillRect(0, 0, W, H);
      const pxPerUm = 1.35;
      const items = [
        { label: "1 silk brin", d: diamUm(1.2), col: "#f1e6cf" },
        { label: "Your yarn (" + total + " den)", d: diamUm(total), col: "#e0b84f" },
        { label: "Human hair", d: 75, col: "#5b4636" }
      ];
      let x = 30;
      ctx.textAlign = "center";
      items.forEach(function (it) {
        const r = Math.max(1.5, (it.d * pxPerUm) / 2);
        const cx = x + Math.max(r, 34);
        const cy = 120;
        ctx.fillStyle = it.col; ctx.strokeStyle = cssVar("--ink"); ctx.lineWidth = 1;
        if (it.label.indexOf("Your") === 0 && ply > 1) {
          // draw ply strands as smaller circles packed
          const rs = (diamUm(den) * pxPerUm) / 2;
          const ring = ply === 2 ? rs : ply === 3 ? rs * 1.15 : rs * 1.41;
          for (let p = 0; p < ply; p++) {
            const a = (2 * Math.PI * p) / ply - Math.PI / 2;
            ctx.beginPath(); ctx.arc(cx + ring * Math.cos(a), cy + ring * Math.sin(a), rs, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          }
        } else {
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = cssVar("--ink"); ctx.font = "600 12px system-ui, sans-serif";
        ctx.fillText(it.label, cx, 210);
        ctx.fillStyle = cssVar("--muted"); ctx.font = "11px system-ui, sans-serif";
        ctx.fillText("≈ " + Math.round(it.d) + " µm", cx, 226);
        x = cx + Math.max(r, 34) + 40;
      });
      ctx.textAlign = "left";
      ctx.fillStyle = cssVar("--muted"); ctx.font = "11px system-ui, sans-serif";
      ctx.fillText("µm = micrometre = 1/1000 mm", 14, 18);

      const gPerKm = total / 9;
      const warpKm = (ends * 6.5) / 1000;
      const warpG = warpKm * gPerKm;
      root.querySelector('[data-o="stats"]').innerHTML =
        stat("Total yarn denier", total, ply > 1 ? ply + " × " + den + " = " + total + " (ply adds up)" : "single strand") +
        stat("Weight of 1 km", gPerKm.toFixed(2) + " g", "denier ÷ 9 (because denier = grams per 9 km)") +
        stat("Length in 100 g", Math.round(900000 / total).toLocaleString() + " m", "finer yarn = more metres per gram") +
        stat("Warp yarn needed", warpKm.toFixed(1) + " km", ends.toLocaleString() + " ends × 6.5 m (one saree length)") +
        stat("Warp weight", Math.round(warpG) + " g", "before crimp & waste (add ~8–12%)");
    }
    function stat(l, v, n) { return '<div class="stat"><div class="stat-label">' + l + '</div><div class="stat-value">' + v + '</div><div class="stat-note">' + n + "</div></div>"; }
    draw();
  }

  // =====================================================================
  // SHOT SILK (dhoop-chhaon)
  // =====================================================================
  function initShot(root) {
    const presets = [
      ["Rani pink × Gold yellow", "#c2185b", "#f2b705"],
      ["Peacock blue × Green", "#0b4f8a", "#2e9e4f"],
      ["Purple × Green", "#5b2a86", "#58a83a"],
      ["Red × Black", "#b71c1c", "#1b1b1b"],
      ["Same colour (not shot)", "#8e1b3e", "#8e1b3e"]
    ];
    let html = '<div class="controls">' +
      '<label class="ctl"><span class="c-warp">Warp</span> colour<input type="color" data-k="warp" value="#c2185b"></label>' +
      '<label class="ctl"><span class="c-weft">Weft</span> colour<input type="color" data-k="weft" value="#f2b705"></label>' +
      '<label class="ctl">Tilt the saree (viewing angle)<input type="range" min="-100" max="100" value="0" data-k="angle"></label>' +
      '<div class="ctl">&nbsp;<button class="btn primary" type="button" data-k="play">▶ Sway it</button></div>' +
      '</div><div class="draft-presets">';
    presets.forEach(function (p, i) { html += '<button class="btn" type="button" data-p="' + i + '">' + p[0] + "</button>"; });
    html += "</div>" +
      '<div class="split-3-2"><div><div class="panel-label"><span>Saree in light (simulated drape)</span></div><div class="canvas-frame"><canvas data-c="drape"></canvas></div></div>' +
      '<div><div class="panel-label"><span>Magnified weave</span></div><div class="canvas-frame"><canvas data-c="zoom"></canvas></div>' +
      '<div class="readout small" style="margin-top:10px" data-o="read"></div></div></div>';
    root.innerHTML = html;
    const st = { warp: "#c2185b", weft: "#f2b705", angle: 0, playing: false, t: 0 };
    const drape = root.querySelector('[data-c="drape"]'), zoom = root.querySelector('[data-c="zoom"]');
    root.querySelector('[data-k="warp"]').addEventListener("input", function (e) { st.warp = e.target.value; draw(); });
    root.querySelector('[data-k="weft"]').addEventListener("input", function (e) { st.weft = e.target.value; draw(); });
    const angIn = root.querySelector('[data-k="angle"]');
    angIn.addEventListener("input", function () { st.angle = +angIn.value / 100; draw(); });
    root.querySelectorAll("[data-p]").forEach(function (b) {
      b.addEventListener("click", function () {
        const p = presets[+b.getAttribute("data-p")];
        st.warp = p[1]; st.weft = p[2];
        root.querySelector('[data-k="warp"]').value = p[1]; root.querySelector('[data-k="weft"]').value = p[2];
        draw();
      });
    });
    const playBtn = root.querySelector('[data-k="play"]');
    playBtn.addEventListener("click", function () {
      st.playing = !st.playing;
      playBtn.textContent = st.playing ? "❚❚ Stop" : "▶ Sway it";
      if (st.playing) loop();
    });
    function loop() {
      if (!st.playing) return;
      st.t += 0.025;
      st.angle = Math.sin(st.t);
      angIn.value = Math.round(st.angle * 100);
      draw();
      requestAnimationFrame(loop);
    }

    function draw() {
      const A = hexToRgb(st.warp), B = hexToRgb(st.weft);
      // Drape
      const W = 460, H = 280;
      const ctx = setupCanvas(drape, W, H);
      const img = ctx.createImageData(W, H);
      const v = st.angle;
      for (let x = 0; x < W; x++) {
        const n = Math.sin(x * 0.028 + 0.6) * 0.9 + Math.sin(x * 0.0105 + 1.7) * 0.6;
        const t = clamp(0.5 + 0.55 * Math.sin(n * 1.5 + v * 2.4), 0, 1);
        const light = 0.5 + 0.5 * Math.cos(n - v * 0.9);
        const spec = Math.pow(clamp(Math.cos(n * 1.3 - v * 1.2), 0, 1), 14) * 0.45;
        const base = mix(A, B, t);
        for (let y = 0; y < H; y++) {
          const sag = Math.sin(y * 0.02 + x * 0.004) * 0.06;
          const tex = ((x + y) & 1) ? 0.97 : 1.03;
          let k = (0.45 + 0.7 * light + sag) * tex;
          const c = scale(base, k);
          const idx = (y * W + x) * 4;
          img.data[idx] = Math.min(255, c[0] + spec * 255);
          img.data[idx + 1] = Math.min(255, c[1] + spec * 255);
          img.data[idx + 2] = Math.min(255, c[2] + spec * 255);
          img.data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);

      // Zoom: plain weave
      const Z = 220, f = 22;
      const zc = setupCanvas(zoom, Z, Z);
      zc.fillStyle = "#140e0c"; zc.fillRect(0, 0, Z, Z);
      const n = Z / f;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const up = (i + j) % 2 === 0;
        const x = i * f, y = j * f;
        let gr;
        if (up) {
          gr = zc.createLinearGradient(x, 0, x + f, 0);
          gr.addColorStop(0, rgbStr(scale(A, 0.55))); gr.addColorStop(0.4, rgbStr(scale(A, 1.25))); gr.addColorStop(1, rgbStr(scale(A, 0.5)));
          zc.fillStyle = gr; zc.fillRect(x + 3, y, f - 6, f);
        } else {
          gr = zc.createLinearGradient(0, y, 0, y + f);
          gr.addColorStop(0, rgbStr(scale(B, 0.55))); gr.addColorStop(0.4, rgbStr(scale(B, 1.25))); gr.addColorStop(1, rgbStr(scale(B, 0.5)));
          zc.fillStyle = gr; zc.fillRect(x, y + 3, f, f - 6);
        }
      }
      const same = st.warp.toLowerCase() === st.weft.toLowerCase();
      root.querySelector('[data-o="read"]').innerHTML = same
        ? "Warp and weft are the <b>same colour</b> → solid colour from every angle. No dhoop-chhaon."
        : "Up close, every square is either pure <b class='c-warp'>warp colour</b> or pure <b class='c-weft'>weft colour</b>. From a distance your eye blends them. When the saree tilts, the light catches the warp threads more from one side and the weft threads more from the other — so the colour seems to <b>shift</b>. That's <b>shot silk / dhoop-chhaon</b>.";
    }
    document.addEventListener("silk-theme-change", draw);
    draw();
  }

  // =====================================================================
  // IKAT
  // =====================================================================
  function initIkat(root) {
    root.innerHTML =
      '<div class="controls">' +
      '<div class="ctl">Stage<div class="seg" data-k="stage"><button type="button" data-v="tie">1. Tie the yarn</button><button type="button" data-v="dye">2. Dye</button><button type="button" data-v="weave" class="on">3. Weave</button></div></div>' +
      '<div class="ctl">Type<div class="seg" data-k="type"><button type="button" data-v="single" class="on">Single (warp) ikat</button><button type="button" data-v="double">Double ikat</button></div></div>' +
      '<div class="ctl">Pattern<div class="seg" data-k="pat"><button type="button" data-v="diamond" class="on">Diamond</button><button type="button" data-v="chevron">Chevron</button><button type="button" data-v="steps">Steps</button></div></div>' +
      '<label class="ctl">Thread shift (imprecision): <span class="val" data-o="s"></span><input type="range" min="0" max="6" step="1" value="2" data-k="shift"></label>' +
      "</div>" +
      '<div class="canvas-frame"><canvas></canvas></div><div class="readout" data-o="read" style="margin-top:12px"></div>';
    const st = { stage: "weave", type: "single", pat: "diamond", shift: 2 };
    const cv = root.querySelector("canvas");
    root.querySelectorAll(".seg").forEach(function (seg) {
      seg.addEventListener("click", function (e) {
        const b = e.target.closest("button"); if (!b) return;
        st[seg.getAttribute("data-k")] = b.getAttribute("data-v");
        seg.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); });
        draw();
      });
    });
    const sh = root.querySelector('[data-k="shift"]');
    sh.addEventListener("input", function () { st.shift = +sh.value; draw(); });

    // Seeded random so the picture doesn't jump around on every redraw
    function rng(seed) { let s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

    function pattern(x, y) { // x,y in cells; true = motif (resist, stays undyed)
      if (st.pat === "diamond") {
        const tx = ((x % 30) + 30) % 30 - 15, ty = ((y % 24) + 24) % 24 - 12;
        const d = Math.abs(tx) / 15 + Math.abs(ty) / 12;
        return (d > 0.45 && d < 0.75) || d < 0.15;
      }
      if (st.pat === "chevron") {
        const tx = ((x % 24) + 24) % 24 - 12;
        const v = ((y + Math.abs(tx) * 0.9) % 16 + 16) % 16;
        return v < 5;
      }
      const bx = Math.floor(x / 10), by = Math.floor(y / 8);
      return (bx + by) % 3 === 0 && ((x % 10) > 1) && ((y % 8) > 1);
    }

    function draw() {
      const cols = 96, rows = 56, f = 6;
      const W = cols * f, H = rows * f;
      const ctx = setupCanvas(cv, W, H);
      ctx.fillStyle = "#120c0a"; ctx.fillRect(0, 0, W, H);
      const dyed = hexToRgb("#8e1b3e"), resist = hexToRgb("#f3e6c8"), weftSolid = hexToRgb("#5a0f24");
      const rand = rng(7);
      const warpOff = [], weftOff = [];
      for (let i = 0; i < cols; i++) warpOff.push(Math.round((rand() * 2 - 1) * st.shift));
      for (let j = 0; j < rows; j++) weftOff.push(Math.round((rand() * 2 - 1) * st.shift));
      root.querySelector('[data-o="s"]').textContent = st.shift === 0 ? "perfect" : "±" + st.shift + " cells";

      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const x = i * f, y = j * f;
        if (st.stage === "tie") {
          // Warp threads stretched on a frame; tied areas wrapped in black thread
          const tied = pattern(i, j);
          ctx.fillStyle = tied ? "#1b1b1b" : "#e9dfcc";
          ctx.fillRect(x + 1, y, f - 2, f);
          if (tied && j % 2 === 0) { ctx.fillStyle = "#444"; ctx.fillRect(x, y + 2, f, 1); }
          continue;
        }
        if (st.stage === "dye") {
          ctx.fillStyle = rgbStr(pattern(i, j) ? resist : dyed);
          ctx.fillRect(x + 1, y, f - 2, f);
          continue;
        }
        // Weave stage: plain weave interleaving of warp and weft
        const warpColor = pattern(i, j + warpOff[i]) ? resist : dyed;
        let weftColor = weftSolid;
        if (st.type === "double") weftColor = pattern(i + weftOff[j], j) ? resist : dyed;
        const up = (i + j) % 2 === 0;
        const c = up ? warpColor : weftColor;
        const gr = up ? ctx.createLinearGradient(x, 0, x + f, 0) : ctx.createLinearGradient(0, y, 0, y + f);
        gr.addColorStop(0, rgbStr(scale(c, 0.7))); gr.addColorStop(0.45, rgbStr(scale(c, 1.12))); gr.addColorStop(1, rgbStr(scale(c, 0.68)));
        ctx.fillStyle = gr;
        if (up) ctx.fillRect(x + 0.6, y, f - 1.2, f); else ctx.fillRect(x, y + 0.6, f, f - 1.2);
      }
      let text;
      if (st.stage === "tie") text = "<b>Step 1 – Tie.</b> Bundles of warp yarn are stretched on a frame. Wherever the pattern should stay light, the bundle is tightly wrapped with thread or rubber strips (black). Dye can't get under the wrap. (For multi-colour ikat they untie/retie and dye again for each colour.)";
      else if (st.stage === "dye") text = "<b>Step 2 – Dye.</b> The whole bundle is dyed. Wrapped parts stay the original colour (cream); the rest takes the dye (maroon). The pattern now exists ON THE YARN — before any weaving.";
      else if (st.type === "single") text = "<b>Step 3 – Weave (single ikat).</b> Only the warp carries the pattern; the weft is a solid colour, so the motif looks a little speckled. Each warp thread slips a bit when it is untied and set up, so motif edges become <b>feathery/blurred</b> — the signature of genuine ikat. Push the shift slider to 0: perfectly sharp edges usually mean a printed imitation.";
      else text = "<b>Step 3 – Weave (double ikat).</b> Warp AND weft are both pre-dyed, and the weaver adjusts every pick so the two patterns land exactly on top of each other. Where both are cream → crisp motif. This is Patan Patola territory: months of work, and the pattern looks the same on both sides.";
      root.querySelector('[data-o="read"]').innerHTML = text;
    }
    draw();
  }

  function init() {
    document.querySelectorAll('[data-widget="twist"]').forEach(initTwist);
    document.querySelectorAll('[data-widget="denier"]').forEach(initDenier);
    document.querySelectorAll('[data-widget="shot"]').forEach(initShot);
    document.querySelectorAll('[data-widget="ikat"]').forEach(initIkat);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
