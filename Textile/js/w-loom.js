// Animated handloom: side view (how the shed opens) + top view (how cloth forms), step by step.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";

  const STEPS = [
    { key: "rest", title: "Ready position", to: { dy1: 0, dy2: 0 }, tread: 0, dur: 600,
      text: "All warp threads lie level, stretched from the <b>warp beam</b> (back, right) to the <b>cloth beam</b> (front, left). The weaver sits at the left. Odd-numbered warp ends go through heddles on <b>shaft 1</b>; even-numbered ends through heddles on <b>shaft 2</b>." },
    { key: "shed1", title: "Motion 1 · SHEDDING", to: { dy1: -34, dy2: 34 }, tread: 1, dur: 900, hl: ["shaft1", "shaft2", "tread1"],
      text: "The weaver presses <b>treadle 1</b>. Through cords and levers this lifts <b>shaft 1</b> (and lets shaft 2 sink). Every odd warp end rises, every even one drops. The triangle-shaped gap that opens between them is the <b>shed</b>. In the top view, the lifted ends look bright." },
    { key: "pick1", title: "Motion 2 · PICKING", shuttle: [-1, 1], tread: 1, dur: 1400, hl: ["shuttle"],
      text: "The <b>shuttle</b> (carrying weft yarn on a pirn) is sent through the shed from left to right. It lays one weft thread — one <b>pick</b> — UNDER all lifted ends and OVER all lowered ends. That is one row of the weave." },
    { key: "beat1", title: "Motion 3 · BEATING-UP", beat: true, commit: true, tread: 1, dur: 900, hl: ["beater"],
      text: "The weaver pulls the <b>beater</b>. The <b>reed</b> inside it swings forward and pushes the loose pick tight against the <b>fell</b> (the edge of the finished cloth). How hard and evenly this is done decides the picks-per-inch and evenness." },
    { key: "shed2", title: "Motion 1 again · CHANGE THE SHED", to: { dy1: 34, dy2: -34 }, tread: 2, dur: 900, hl: ["shaft1", "shaft2", "tread2"],
      text: "Now <b>treadle 2</b>: shaft 2 rises, shaft 1 sinks. The warp ends swap places and cross over the pick just beaten — this crossing LOCKS the weft in. Plain weave = just alternating these two sheds forever." },
    { key: "pick2", title: "Motion 2 again · PICK BACK", shuttle: [1, -1], tread: 2, dur: 1400, hl: ["shuttle"],
      text: "The shuttle returns right-to-left. Because the weft turns around at each edge and comes back, it forms the <b>selvedge</b> — the self-finished edge that doesn't fray." },
    { key: "beat2", title: "Motion 3 again · BEAT", beat: true, commit: true, tread: 2, dur: 900, hl: ["beater"],
      text: "Beat again. Two picks done: one row with odd ends up, one with even ends up. Look at the top view — the checkerboard of plain weave is forming." },
    { key: "take", title: "Motions 4 & 5 · LET-OFF and TAKE-UP", rotate: true, to: { dy1: 0, dy2: 0 }, tread: 0, dur: 1200, hl: ["clothbeam", "warpbeam"],
      text: "Every few picks the <b>cloth beam</b> winds the new cloth forward (take-up) and the <b>warp beam</b> releases more warp (let-off). This keeps tension the same and keeps the weaving point in the same place. Then the cycle repeats — thousands of times per saree." }
  ];

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function ease(p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }

  function initLoom(root) {
    root.innerHTML =
      '<div class="controls"><button class="btn primary" type="button" data-a="play">▶ Play weaving cycle</button>' +
      '<button class="btn" type="button" data-a="prev">◀ Step back</button><button class="btn" type="button" data-a="next">Next step ▶</button>' +
      '<label class="ctl">Speed<input type="range" min="0.4" max="2.5" step="0.1" value="1" data-a="speed"></label>' +
      '<span class="chip">Picks woven: <b data-o="picks">0</b></span></div>' +
      '<div class="readout" data-o="text" style="margin-bottom:12px;min-height:84px"></div>' +
      '<div class="panel-label"><span>SIDE VIEW — how the shed opens (weaver sits on the left)</span></div>' +
      '<div class="canvas-frame" style="padding:4px"><svg data-v="side" viewBox="0 0 900 400" style="width:100%;height:auto"></svg></div>' +
      '<div class="panel-label" style="margin-top:12px"><span>TOP VIEW — looking down on the warp; cloth forms at the bottom</span></div>' +
      '<div class="canvas-frame" style="padding:4px"><svg data-v="top" viewBox="0 0 900 250" style="width:100%;height:auto"></svg></div>';

    const side = root.querySelector('[data-v="side"]');
    const top = root.querySelector('[data-v="top"]');
    const S = { dy1: 0, dy2: 0, beat: 0, shuttle: null, tread: 0, rot: 0, pendingPick: null, picks: [], stepIndex: 0, playing: false, speed: 1 };

    // ---------- Build side view ----------
    const g = {};
    el("rect", { x: 0, y: 0, width: 900, height: 400, class: "svg-surface" }, side);
    el("line", { x1: 20, y1: 392, x2: 880, y2: 392, class: "stroke-muted", "stroke-width": 2 }, side);
    // frame
    el("line", { x1: 140, y1: 46, x2: 820, y2: 46, stroke: "#8a6a4f", "stroke-width": 8, "stroke-linecap": "round" }, side);
    el("line", { x1: 140, y1: 46, x2: 140, y2: 392, stroke: "#8a6a4f", "stroke-width": 8 }, side);
    el("line", { x1: 820, y1: 46, x2: 820, y2: 392, stroke: "#8a6a4f", "stroke-width": 8 }, side);
    // weaver hint
    const wt = el("text", { x: 22, y: 236, class: "svg-muted", "font-size": 12, "font-weight": 700 }, side); wt.textContent = "Weaver";
    const wt2 = el("text", { x: 22, y: 252, class: "svg-muted", "font-size": 12 }, side); wt2.textContent = "sits here →";
    // cloth beam
    g.clothbeam = el("g", {}, side);
    el("circle", { cx: 178, cy: 322, r: 30, fill: "#c9a77f", stroke: "#6b4f37", "stroke-width": 2 }, g.clothbeam);
    el("circle", { cx: 178, cy: 322, r: 22, fill: "none", stroke: "#c0275d", "stroke-width": 6, opacity: 0.8 }, g.clothbeam);
    g.clothSpokes = el("g", {}, g.clothbeam);
    for (let k = 0; k < 4; k++) el("line", { x1: 178, y1: 322, x2: 178 + 16 * Math.cos((k * Math.PI) / 2), y2: 322 + 16 * Math.sin((k * Math.PI) / 2), stroke: "#6b4f37", "stroke-width": 3 }, g.clothSpokes);
    // breast beam + cloth path
    el("rect", { x: 166, y: 202, width: 34, height: 22, rx: 4, fill: "#b8916a", stroke: "#6b4f37" }, side);
    el("path", { d: "M 168 204 C 150 230 150 280 150 318", fill: "none", stroke: "#c0275d", "stroke-width": 6, opacity: 0.85 }, side);
    // woven cloth (from breast beam to fell)
    el("line", { x1: 183, y1: 200, x2: 340, y2: 200, stroke: "#c0275d", "stroke-width": 7 }, side);
    el("line", { x1: 183, y1: 200, x2: 340, y2: 200, stroke: "#17a2a2", "stroke-width": 7, "stroke-dasharray": "3 3" }, side);
    el("line", { x1: 340, y1: 186, x2: 340, y2: 214, class: "stroke-ink", "stroke-width": 1.5, "stroke-dasharray": "2 2" }, side);
    // warp threads (open part)
    g.warpA = el("polyline", { fill: "none", stroke: "#17a2a2", "stroke-width": 2.6 }, side);
    g.warpB = el("polyline", { fill: "none", stroke: "#0d5f5f", "stroke-width": 2.6 }, side);
    // lease rods, back rest, warp beam
    el("circle", { cx: 615, cy: 196, r: 6, fill: "#8a6a4f" }, side);
    el("circle", { cx: 637, cy: 204, r: 6, fill: "#8a6a4f" }, side);
    el("circle", { cx: 762, cy: 200, r: 11, fill: "#b8916a", stroke: "#6b4f37" }, side);
    g.warpbeam = el("g", {}, side);
    el("circle", { cx: 772, cy: 318, r: 38, fill: "#c9a77f", stroke: "#6b4f37", "stroke-width": 2 }, g.warpbeam);
    el("circle", { cx: 772, cy: 318, r: 30, fill: "none", stroke: "#17a2a2", "stroke-width": 9, opacity: 0.75 }, g.warpbeam);
    g.warpSpokes = el("g", {}, g.warpbeam);
    for (let k = 0; k < 4; k++) el("line", { x1: 772, y1: 318, x2: 772 + 20 * Math.cos((k * Math.PI) / 2), y2: 318 + 20 * Math.sin((k * Math.PI) / 2), stroke: "#6b4f37", "stroke-width": 3 }, g.warpSpokes);
    // shafts (heddle frames)
    function shaft(x, label) {
      const grp = el("g", {}, side);
      el("rect", { x: x - 9, y: 112, width: 18, height: 176, rx: 3, fill: "none", stroke: "#6b4f37", "stroke-width": 3 }, grp);
      el("line", { x1: x, y1: 114, x2: x, y2: 286, stroke: "#9b8b7a", "stroke-width": 1.4 }, grp);
      el("ellipse", { cx: x, cy: 200, rx: 3.5, ry: 6, fill: "none", stroke: "#3a2a20", "stroke-width": 1.6 }, grp);
      const t = el("text", { x: x, y: 104, "text-anchor": "middle", "font-size": 11, "font-weight": 700, class: "svg-ink" }, grp); t.textContent = label;
      el("line", { x1: x, y1: 112, x2: x, y2: 50, stroke: "#9b8b7a", "stroke-width": 1.2, "stroke-dasharray": "3 3" }, grp);
      return grp;
    }
    g.shaft1 = shaft(470, "Shaft 1");
    g.shaft2 = shaft(505, "Shaft 2");
    // beater with reed
    g.beater = el("g", {}, side);
    el("line", { x1: 404, y1: 388, x2: 404, y2: 126, stroke: "#8a6a4f", "stroke-width": 6 }, g.beater);
    el("rect", { x: 396, y: 150, width: 14, height: 100, fill: "none", stroke: "#555", "stroke-width": 2 }, g.beater);
    for (let k = 0; k < 9; k++) el("line", { x1: 398 + k * 1.3, y1: 152, x2: 398 + k * 1.3, y2: 248, stroke: "#888", "stroke-width": 0.6 }, g.beater);
    el("rect", { x: 366, y: 212, width: 40, height: 6, fill: "#8a6a4f" }, g.beater);
    el("circle", { cx: 404, cy: 388, r: 5, fill: "#6b4f37" }, side);
    // shuttle (side view: seen end-on, crossing into the page)
    g.shuttle = el("g", { opacity: 0 }, side);
    el("ellipse", { cx: 384, cy: 203, rx: 15, ry: 6.5, fill: "#8b5a2b", stroke: "#3a2a20" }, g.shuttle);
    el("circle", { cx: 384, cy: 203, r: 2.5, fill: "#e0457c" }, g.shuttle);
    const stx = el("text", { x: 384, y: 236, "text-anchor": "middle", "font-size": 10.5, "font-weight": 700, fill: "#8b5a2b" }, g.shuttle); stx.textContent = "shuttle crossing ⊗";
    // treadles
    g.tread1 = el("line", { x1: 210, y1: 372, x2: 560, y2: 362, stroke: "#6b4f37", "stroke-width": 6, "stroke-linecap": "round" }, side);
    g.tread2 = el("line", { x1: 210, y1: 382, x2: 560, y2: 374, stroke: "#8a6a4f", "stroke-width": 6, "stroke-linecap": "round" }, side);
    el("line", { x1: 470, y1: 290, x2: 470, y2: 360, stroke: "#9b8b7a", "stroke-width": 1, "stroke-dasharray": "2 3" }, side);
    el("line", { x1: 505, y1: 290, x2: 505, y2: 368, stroke: "#9b8b7a", "stroke-width": 1, "stroke-dasharray": "2 3" }, side);
    // labels
    const labels = [
      [178, 372, "Cloth beam"], [183, 236, "Breast beam"], [262, 188, "Woven cloth"], [340, 180, "Fell"],
      [404, 118, "Reed in beater"], [487, 84, "Heddles on shafts"], [626, 186, "Lease rods"], [762, 182, "Back rest"],
      [772, 376, "Warp beam (warp stored here)"], [380, 398, "Treadles (pedals)"], [690, 228, "Open warp"]
    ];
    labels.forEach(function (l) {
      const t = el("text", { x: l[0], y: l[1], "text-anchor": "middle", "font-size": 11.5, "font-weight": 600, class: "svg-ink2" }, side);
      t.textContent = l[2];
    });

    // ---------- Build top view ----------
    const T = { fellY: 150, ends: 22, x0: 135, dx: 30 };
    el("rect", { x: 0, y: 0, width: 900, height: 250, class: "svg-surface" }, top);
    const tWarp = el("g", {}, top);
    const tCloth = el("g", {}, top);
    const tPick = el("g", {}, top);
    const tReed = el("g", {}, top);
    const tShuttle = el("g", {}, top);
    const tl1 = el("text", { x: 10, y: 20, "font-size": 11.5, "font-weight": 700, class: "svg-muted" }, top); tl1.textContent = "↑ back of loom (open warp)";
    const tl2 = el("text", { x: 10, y: 243, "font-size": 11.5, "font-weight": 700, class: "svg-muted" }, top); tl2.textContent = "↓ weaver / finished cloth";
    const tl3 = el("text", { x: 878, y: T.fellY + 4, "font-size": 11, "font-weight": 700, "text-anchor": "end", class: "svg-ink2" }, top); tl3.textContent = "fell";

    function drawTop() {
      while (tWarp.firstChild) tWarp.removeChild(tWarp.firstChild);
      while (tCloth.firstChild) tCloth.removeChild(tCloth.firstChild);
      while (tPick.firstChild) tPick.removeChild(tPick.firstChild);
      while (tReed.firstChild) tReed.removeChild(tReed.firstChild);
      while (tShuttle.firstChild) tShuttle.removeChild(tShuttle.firstChild);
      // open warp: lifted ends brighter
      for (let i = 0; i < T.ends; i++) {
        const x = T.x0 + i * T.dx;
        const isOdd = i % 2 === 0; // end 1,3,5... -> shaft 1
        const dy = isOdd ? S.dy1 : S.dy2;
        const lifted = dy < -5;
        el("line", { x1: x, y1: 0, x2: x, y2: T.fellY, stroke: lifted ? "#3fe0d6" : "#0d5f5f", "stroke-width": lifted ? 6 : 3.5, opacity: lifted ? 1 : 0.75 }, tWarp);
      }
      // woven cloth rows (newest at the fell)
      const rowH = 9;
      const n = Math.min(S.picks.length, 11);
      for (let k = 0; k < n; k++) {
        const parity = S.picks[S.picks.length - 1 - k];
        const y = T.fellY + 2 + k * rowH;
        el("rect", { x: T.x0 - 22, y: y + 1.5, width: T.dx * (T.ends - 1) + 44, height: rowH - 3, rx: 3, fill: "#c0275d" }, tCloth);
        for (let i = 0; i < T.ends; i++) {
          const over = (i + parity) % 2 === 0;
          if (over) el("rect", { x: T.x0 + i * T.dx - 4, y: y, width: 8, height: rowH, rx: 2, fill: "#17a2a2" }, tCloth);
        }
        // selvedge turn loops
        if (k > 0) {
          const leftTurn = (S.picks.length - 1 - k) % 2 === 1;
          const lx = leftTurn ? T.x0 - 22 : T.x0 + T.dx * (T.ends - 1) + 22;
          el("path", { d: "M " + lx + " " + (y + rowH / 2) + " q " + (leftTurn ? -8 : 8) + " " + (-rowH / 2) + " 0 " + (-rowH), fill: "none", stroke: "#c0275d", "stroke-width": 4 }, tCloth);
        }
      }
      for (let i = 0; i < T.ends; i++) {
        el("line", { x1: T.x0 + i * T.dx, y1: T.fellY + 2 + n * rowH, x2: T.x0 + i * T.dx, y2: 250, stroke: "#17a2a2", "stroke-width": 3, opacity: 0.35 }, tCloth);
      }
      // reed
      const reedY = T.fellY - 40 + 38 * S.beat;
      for (let k = 0; k < T.ends + 1; k++) {
        el("line", { x1: T.x0 - T.dx / 2 + k * T.dx, y1: reedY - 4, x2: T.x0 - T.dx / 2 + k * T.dx, y2: reedY + 4, stroke: "#777", "stroke-width": 2 }, tReed);
      }
      el("line", { x1: T.x0 - T.dx / 2, y1: reedY, x2: T.x0 - T.dx / 2 + T.ends * T.dx, y2: reedY, stroke: "#777", "stroke-width": 1 }, tReed);
      const rl = el("text", { x: T.x0 + T.ends * T.dx + 2, y: reedY + 4, "font-size": 10.5, "font-weight": 700, class: "svg-muted" }, tReed); rl.textContent = "reed";
      // pick being laid
      if (S.pendingPick) {
        const p = S.pendingPick;
        const pickY = Math.min(reedY - 9, T.fellY - 6);
        const xStart = p.from < 0 ? T.x0 - 30 : T.x0 + T.dx * (T.ends - 1) + 30;
        const xEnd = T.x0 - 30 + (T.dx * (T.ends - 1) + 60) * ((p.cur + 1) / 2);
        el("line", { x1: xStart, y1: pickY, x2: xEnd, y2: pickY, stroke: "#e0457c", "stroke-width": 5, "stroke-linecap": "round" }, tPick);
        // redraw lifted ends over the pick so you can see it going UNDER them
        for (let i = 0; i < T.ends; i++) {
          const isOdd = i % 2 === 0;
          const lifted = (isOdd ? S.dy1 : S.dy2) < -5;
          const x = T.x0 + i * T.dx;
          const minX = Math.min(xStart, xEnd), maxX = Math.max(xStart, xEnd);
          if (lifted && x > minX && x < maxX) el("line", { x1: x, y1: pickY - 6, x2: x, y2: pickY + 6, stroke: "#3fe0d6", "stroke-width": 6 }, tPick);
        }
      }
      // shuttle
      if (S.shuttle !== null) {
        const sx = T.x0 - 30 + (T.dx * (T.ends - 1) + 60) * ((S.shuttle + 1) / 2);
        const sy = T.fellY - 26;
        el("path", { d: "M " + (sx - 30) + " " + sy + " Q " + sx + " " + (sy - 11) + " " + (sx + 30) + " " + sy + " Q " + sx + " " + (sy + 11) + " " + (sx - 30) + " " + sy + " Z", fill: "#8b5a2b", stroke: "#3a2a20" }, tShuttle);
        el("rect", { x: sx - 9, y: sy - 3, width: 18, height: 6, rx: 3, fill: "#e0457c" }, tShuttle);
      }
      root.querySelector('[data-o="picks"]').textContent = S.picks.length;
    }

    function drawSide() {
      const fell = [340, 200];
      const e1 = [470, 200 + S.dy1], e2 = [505, 200 + S.dy2];
      const lease = [626, 200], back = [762, 189], beam = [806, 306];
      g.warpA.setAttribute("points", [fell, e1, lease, back, beam].map(function (p) { return p.join(","); }).join(" "));
      g.warpB.setAttribute("points", [fell, e2, lease, back, beam].map(function (p) { return p.join(","); }).join(" "));
      g.shaft1.setAttribute("transform", "translate(0," + S.dy1 + ")");
      g.shaft2.setAttribute("transform", "translate(0," + S.dy2 + ")");
      g.beater.setAttribute("transform", "rotate(" + (-17 * S.beat) + " 404 388)");
      g.shuttle.setAttribute("opacity", S.shuttle !== null && Math.abs(S.shuttle) < 0.98 ? 1 : 0);
      g.tread1.setAttribute("y2", 362 + (S.tread === 1 ? 14 : 0));
      g.tread2.setAttribute("y2", 374 + (S.tread === 2 ? 12 : 0));
      g.clothSpokes.setAttribute("transform", "rotate(" + (-S.rot) + " 178 322)");
      g.warpSpokes.setAttribute("transform", "rotate(" + (-S.rot * 0.8) + " 772 318)");
      const hl = (STEPS[S.stepIndex] && STEPS[S.stepIndex].hl) || [];
      ["shaft1", "shaft2", "beater", "clothbeam", "warpbeam", "tread1", "tread2", "shuttle"].forEach(function (k) {
        g[k].style.filter = hl.indexOf(k) !== -1 ? "drop-shadow(0 0 5px rgba(214,165,49,.95))" : "";
      });
    }

    function render() { drawSide(); drawTop(); }

    let anim = null;
    function runStep(i, onDone) {
      const step = STEPS[i];
      S.stepIndex = i;
      root.querySelector('[data-o="text"]').innerHTML = '<b style="font-size:1.02rem">' + step.title + "</b><br>" + step.text;
      const from = { dy1: S.dy1, dy2: S.dy2, rot: S.rot };
      const dur = step.dur / S.speed;
      const t0 = performance.now();
      S.tread = step.tread;
      if (step.shuttle) S.pendingPick = { from: step.shuttle[0], cur: step.shuttle[0] };
      cancelAnimationFrame(anim);
      function frame(now) {
        const p = Math.min(1, (now - t0) / dur);
        const e = ease(p);
        if (step.to) { S.dy1 = from.dy1 + (step.to.dy1 - from.dy1) * e; S.dy2 = from.dy2 + (step.to.dy2 - from.dy2) * e; }
        if (step.shuttle) { S.shuttle = step.shuttle[0] + (step.shuttle[1] - step.shuttle[0]) * e; S.pendingPick.cur = S.shuttle; }
        if (step.beat) S.beat = Math.sin(Math.PI * p);
        if (step.rotate) S.rot = from.rot + 40 * e;
        render();
        if (p < 1) { anim = requestAnimationFrame(frame); return; }
        if (step.shuttle) S.shuttle = null;
        if (step.commit && S.pendingPick) {
          S.picks.push(S.dy1 < 0 ? 0 : 1);
          if (S.picks.length > 40) S.picks.shift();
          S.pendingPick = null;
        }
        if (step.beat) S.beat = 0;
        render();
        if (onDone) onDone();
      }
      anim = requestAnimationFrame(frame);
    }

    function nextIndex(i) { return i + 1 < STEPS.length ? i + 1 : 1; }
    function play() {
      if (!S.playing) return;
      runStep(nextIndex(S.stepIndex), function () { setTimeout(play, 350 / S.speed); });
    }
    const playBtn = root.querySelector('[data-a="play"]');
    playBtn.addEventListener("click", function () {
      S.playing = !S.playing;
      playBtn.textContent = S.playing ? "❚❚ Pause" : "▶ Play weaving cycle";
      if (S.playing) play();
    });
    root.querySelector('[data-a="next"]').addEventListener("click", function () {
      S.playing = false; playBtn.textContent = "▶ Play weaving cycle";
      runStep(nextIndex(S.stepIndex));
    });
    root.querySelector('[data-a="prev"]').addEventListener("click", function () {
      S.playing = false; playBtn.textContent = "▶ Play weaving cycle";
      let i = S.stepIndex - 1; if (i < 0) i = STEPS.length - 1;
      runStep(i);
    });
    root.querySelector('[data-a="speed"]').addEventListener("input", function (e) { S.speed = +e.target.value; });

    // Start with some cloth already woven so the top view isn't empty
    for (let k = 0; k < 8; k++) S.picks.push(k % 2);
    runStep(0);
  }

  function init() { document.querySelectorAll('[data-widget="loom"]').forEach(initLoom); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
