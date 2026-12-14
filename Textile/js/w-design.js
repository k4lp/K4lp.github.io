// Chapter 10 widgets: graph-paper distortion (EPI vs PPI) and the saree calculator.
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
  function stat(l, v, n) { return '<div class="stat"><div class="stat-label">' + l + '</div><div class="stat-value">' + v + '</div><div class="stat-note">' + n + "</div></div>"; }

  // =====================================================================
  // ASPECT (why a circle on graph paper becomes an oval on cloth)
  // =====================================================================
  function initAspect(root) {
    root.innerHTML =
      '<div class="controls">' +
      '<label class="ctl">Ends per inch (EPI): <span class="val" data-o="epi"></span><input type="range" min="60" max="240" step="5" value="120" data-k="epi"></label>' +
      '<label class="ctl">Picks per inch (PPI): <span class="val" data-o="ppi"></span><input type="range" min="60" max="240" step="5" value="80" data-k="ppi"></label>' +
      '<div class="ctl">Design drawn as<div class="seg" data-k="mode"><button type="button" data-v="naive" class="on">Circle on square paper</button><button type="button" data-v="fixed">Corrected for EPI/PPI</button></div></div>' +
      "</div>" +
      '<div class="split"><div><div class="panel-label"><span>Point paper (what the designer paints)</span></div><div class="canvas-frame"><canvas data-c="paper"></canvas></div></div>' +
      '<div><div class="panel-label"><span>Woven cloth (true size)</span></div><div class="canvas-frame"><canvas data-c="cloth"></canvas></div></div></div>' +
      '<div class="readout" data-o="txt" style="margin-top:12px"></div>';
    const st = { epi: 120, ppi: 80, mode: "naive" };
    root.querySelectorAll("input").forEach(function (i) { i.addEventListener("input", function () { st[i.getAttribute("data-k")] = +i.value; draw(); }); });
    root.querySelector('[data-k="mode"]').addEventListener("click", function (e) {
      const b = e.target.closest("button"); if (!b) return;
      st.mode = b.getAttribute("data-v");
      this.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); });
      draw();
    });
    const paper = root.querySelector('[data-c="paper"]'), cloth = root.querySelector('[data-c="cloth"]');

    function draw() {
      root.querySelector('[data-o="epi"]').textContent = st.epi;
      root.querySelector('[data-o="ppi"]').textContent = st.ppi;
      const cols = 24;
      const rows = st.mode === "naive" ? 24 : Math.max(6, Math.round((24 * st.ppi) / st.epi));
      // Paint a circle that fills the grid: in naive mode the grid is square; in fixed mode it is an ellipse on paper.
      const grid = [];
      for (let j = 0; j < rows; j++) {
        const row = [];
        for (let i = 0; i < cols; i++) {
          const u = (i + 0.5) / cols - 0.5, v = (j + 0.5) / rows - 0.5;
          const r = Math.sqrt(u * u + v * v);
          row.push(r < 0.46 && r > 0.3);
        }
        grid.push(row);
      }
      // Paper: square cells
      const pc = Math.min(13, Math.floor(320 / Math.max(cols, rows)));
      let ctx = setupCanvas(paper, cols * pc, rows * pc);
      ctx.fillStyle = cssVar("--surface"); ctx.fillRect(0, 0, cols * pc, rows * pc);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (grid[j][i]) { ctx.fillStyle = "#d6a531"; ctx.fillRect(i * pc, j * pc, pc, pc); }
      ctx.strokeStyle = cssVar("--line-2"); ctx.lineWidth = 1;
      for (let i = 0; i <= cols; i++) { ctx.beginPath(); ctx.moveTo(i * pc + .5, 0); ctx.lineTo(i * pc + .5, rows * pc); ctx.stroke(); }
      for (let j = 0; j <= rows; j++) { ctx.beginPath(); ctx.moveTo(0, j * pc + .5); ctx.lineTo(cols * pc, j * pc + .5); ctx.stroke(); }

      // Cloth: cell width = 1/EPI inch, cell height = 1/PPI inch
      const cw = 1 / st.epi, ch = 1 / st.ppi; // real cell size in inches
      const scaleFix = 300 / Math.max(cols * cw, rows * ch);
      const W = cols * cw * scaleFix, H = rows * ch * scaleFix;
      const cwp = cw * scaleFix, chp = ch * scaleFix;
      ctx = setupCanvas(cloth, Math.round(W), Math.round(H));
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        ctx.fillStyle = (i + j) % 2 ? "#7a1435" : "#931a42";
        ctx.fillRect(i * cwp, j * chp, cwp + 0.5, chp + 0.5);
        if (grid[j][i]) {
          const g = ctx.createLinearGradient(0, j * chp, 0, (j + 1) * chp);
          g.addColorStop(0, "#8a6414"); g.addColorStop(0.45, "#ffe08a"); g.addColorStop(1, "#8a6414");
          ctx.fillStyle = g; ctx.fillRect(i * cwp, j * chp + chp * 0.1, cwp + 0.5, chp * 0.8);
        }
      }
      const widthIn = cols / st.epi, heightIn = rows / st.ppi;
      const ratio = (widthIn / heightIn);
      let txt = "Design: <b>" + cols + " ends × " + rows + " picks</b>. On cloth that is <b>" + (widthIn * 2.54).toFixed(2) + " cm wide × " + (heightIn * 2.54).toFixed(2) + " cm tall</b>. ";
      if (st.mode === "naive") {
        if (Math.abs(st.epi - st.ppi) < 3) txt += "EPI = PPI, so every cell is a true square: the circle stays a circle.";
        else if (st.epi > st.ppi) txt += "EPI is higher than PPI, so each cell is <b>narrower than it is tall</b> — the circle is squeezed into a <b>tall oval</b> (width:height = " + ratio.toFixed(2) + "). Click <b>Corrected</b> to see the fix.";
        else txt += "PPI is higher than EPI, so each cell is <b>wider than it is tall</b> — the circle is squashed into a <b>flat oval</b> (width:height = " + ratio.toFixed(2) + "). Click <b>Corrected</b> to see the fix.";
      } else {
        txt += "The designer used <b>" + rows + " rows</b> instead of 24 (rows = 24 × PPI ÷ EPI). On paper it looks distorted, on cloth it's round. This is why design paper comes in ratios like <b>8×8, 8×10, 10×12</b> — the paper itself is ruled to match the cloth's EPI:PPI so the artist can draw naturally.";
      }
      root.querySelector('[data-o="txt"]').innerHTML = txt;
    }
    draw();
  }

  // =====================================================================
  // SAREE CALCULATOR
  // =====================================================================
  function initCalc(root) {
    const fields = [
      ["len", "Length incl. blouse (m)", 6.3, 4.5, 9.5, 0.1],
      ["width", "Width (inches)", 46, 40, 52, 1],
      ["epi", "EPI (ends per inch)", 120, 50, 260, 5],
      ["ppi", "PPI (picks per inch)", 100, 40, 260, 5],
      ["wden", "Warp: denier per strand", 21, 10, 60, 1],
      ["wply", "Warp: ply", 3, 1, 4, 1],
      ["fden", "Weft: denier per strand", 21, 10, 60, 1],
      ["fply", "Weft: ply", 3, 1, 6, 1],
      ["zcov", "Zari area (% of saree)", 30, 0, 100, 1],
      ["zden", "Zari thread denier (assumed)", 400, 80, 900, 10],
      ["speed", "Effective speed (picks/min, incl. stops)", 10, 2, 80, 1]
    ];
    let html = '<div class="widget-how">Change any number. Defaults are an <b>example heavy silk saree</b> (thick 3-ply warp and weft, zari border + pallu). All results are estimates for learning — real mills add their own allowances.</div><div class="controls">';
    fields.forEach(function (f) {
      html += '<label class="ctl">' + f[1] + '<input type="number" data-k="' + f[0] + '" value="' + f[2] + '" min="' + f[3] + '" max="' + f[4] + '" step="' + f[5] + '"></label>';
    });
    html += '<div class="ctl">Jacquard hooks<select data-k="hooks"><option>120</option><option selected>240</option><option>480</option><option>600</option><option>1200</option></select></div>';
    html += "</div><div class=\"readout-grid\" data-o=\"out\"></div><div class=\"readout\" data-o=\"txt\" style=\"margin-top:12px\"></div>";
    root.innerHTML = html;
    root.querySelectorAll("input,select").forEach(function (i) { i.addEventListener("input", calc); });

    function v(k) { return +root.querySelector('[data-k="' + k + '"]').value || 0; }
    function calc() {
      const len = v("len"), widthIn = v("width"), epi = v("epi"), ppi = v("ppi");
      const warpDen = v("wden") * v("wply"), weftDen = v("fden") * v("fply");
      const widthM = widthIn * 0.0254;
      const ends = Math.round(widthIn * epi);
      const picks = Math.round(len * 39.37 * ppi);
      const crimp = 1.08; // threads bend over/under each other, so they are ~8% longer than the cloth
      const warpKm = (ends * len * crimp) / 1000;
      const weftKm = (picks * widthM * crimp) / 1000;
      const warpG = (warpKm * 1000 * warpDen) / 9000;
      const weftG = (weftKm * 1000 * weftDen) / 9000;
      const zariPicks = picks * (v("zcov") / 100) * 0.5; // assume 1 zari pick per 2 ground picks inside zari areas
      const zariG = (zariPicks * widthM * v("zden")) / 9000;
      const total = warpG + weftG + zariG;
      const hours = (picks + zariPicks * 1.6) / Math.max(1, v("speed")) / 60;
      const days = hours / 7;
      const hooks = v("hooks");
      const designWidthIn = hooks / epi;
      root.querySelector('[data-o="out"]').innerHTML =
        stat("Warp ends", ends.toLocaleString(), widthIn + " in × " + epi + " EPI — each one threaded by hand") +
        stat("Picks (weft rows)", picks.toLocaleString(), (len * 39.37).toFixed(0) + " in × " + ppi + " PPI") +
        stat("Warp yarn", warpKm.toFixed(1) + " km", warpDen + " denier yarn, incl. ~8% crimp") +
        stat("Weft yarn", weftKm.toFixed(1) + " km", weftDen + " denier yarn, incl. ~8% crimp") +
        stat("Silk weight", Math.round(warpG + weftG) + " g", "warp " + Math.round(warpG) + " g + weft " + Math.round(weftG) + " g") +
        stat("Zari weight", Math.round(zariG) + " g", v("zcov") + "% area, assumed " + v("zden") + " den") +
        stat("Total weight", Math.round(total) + " g", total > 900 ? "very heavy, bridal" : total > 600 ? "heavy silk" : total > 400 ? "medium" : "light") +
        stat("Weaving time", Math.round(hours) + " h", "≈ " + days.toFixed(0) + " working days at 7 h/day") +
        stat("Unique design width", designWidthIn.toFixed(2) + " in", hooks + " hooks ÷ " + epi + " EPI (×2 if mirrored)");
      root.querySelector('[data-o="txt"]').innerHTML =
        "<b>How to read this:</b> denier is grams per 9 km, so weight = km × 1000 × denier ÷ 9000. " +
        "More EPI or PPI → more threads → heavier, denser, slower. Ply multiplies denier (3-ply 21 den = 63 den). " +
        "Zari is often the heaviest single ingredient on a rich saree. Weaving time counts every pick; zari picks are slower (×1.6 here) because the weaver handles extra shuttles or spools. " +
        "The <b>unique design width</b> is how wide a never-repeating motif can be with " + hooks + " hooks: anything wider must repeat (or be mirrored).";
    }
    calc();
  }

  function init() {
    document.querySelectorAll('[data-widget="aspect"]').forEach(initAspect);
    document.querySelectorAll('[data-widget="calc"]').forEach(initCalc);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
