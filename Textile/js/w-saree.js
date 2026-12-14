// Clickable saree anatomy map.
(function () {
  "use strict";

  const PARTS = {
    body: { name: "Body", aka: "Ground · Field · Jameen/Zameen · Udal (Tamil) · Angan",
      what: "The large central area between the two borders. Usually 4–5 m of the saree's length.",
      does: "Becomes the pleats in front and the wrap around the waist and hips — the part that touches and moves with the body.",
      affects: "Its weight and stiffness decide how the saree pleats and falls. A heavy all-over zari body looks rich but pleats bulkily.",
      look: "Even colour, no lines/bars across, butis evenly spaced and straight. On silk, hold to light to check density." },
    border: { name: "Border (two of them)", aka: "Kinara / Kinari (Hindi) · Karai (Tamil) · Anchu (Kannada) · Kaath (Marathi)",
      what: "The decorated bands along BOTH long edges. Width can be from 1 cm ('small border') to 20+ cm ('big border').",
      does: "Frames the body. The lower border shows along the hem and on every pleat edge; the upper border mostly goes into the waist tuck or shows along the pallu edge.",
      affects: "Contrast borders give a traditional, bold look; thin or self borders look modern and light. Big zari borders add a lot of weight at the hem.",
      look: "Straight, not wavy. On contrast borders, check the join line: korvai/kadiyal interlocking shows tiny loops where colours meet." },
    pallu: { name: "Pallu", aka: "Pallav · Aanchal (Bengali) · Mundhi (Tamil) · Seragu (Kannada) · Kongu (Telugu) · Padar (Marathi) · Palav (Gujarati)",
      what: "The decorated END piece, roughly 0.7–1.2 m long, framed by cross-bands.",
      does: "Goes over the shoulder and hangs down the back (or front in some drapes). It's the most-seen, most photographed part.",
      affects: "Most design budget goes here: big butas, zari stripes, scenes, peacocks. A 'rich pallu' can weigh as much as the rest of the saree.",
      look: "Motif sharpness, zari quality, the back side (floats? cut threads? clean = kadhua), and the joint to the body (petni zig-zag in contrast-pallu Kanjeevaram)." },
    skirt: { name: "Cross borders / pallu bands", aka: "Pallu frame bands · sometimes called 'skirt' lines",
      what: "Bands running ACROSS the width that mark where the pallu starts and ends.",
      does: "Separate the body from the pallu visually and give the pallu a frame.",
      affects: "Make the change from plain body to rich pallu look intentional rather than abrupt.",
      look: "Should run perfectly straight across, at right angles to the borders." },
    konia: { name: "Konia", aka: "Corner motif",
      what: "A motif (often a kairi/paisley or buta) placed in the corner where the border meets the pallu.",
      does: "Finishes the corner — the eye travels along the border and 'lands' on it.",
      affects: "A small detail that signals careful design; very typical of Banarasi layouts.",
      look: "Placed symmetrically at both corners (top and bottom)." },
    jhallar: { name: "Jhallar", aka: "Jhalar",
      what: "A row of small motifs hanging off the inner edge of the border into the body — like a fringe of designs.",
      does: "Softens the hard line between a heavy border and a plain body.",
      affects: "Makes the border look deeper and richer without widening it.",
      look: "Even spacing and consistent motif size all along." },
    butis: { name: "Butis on the body", aka: "Buti / Booti · Butidar (covered in butis)",
      what: "Small motifs scattered across the body, usually in a half-drop layout.",
      does: "Adds sparkle and interest to a large plain area without making it heavy.",
      affects: "Buti size and spacing decide how 'busy' or 'quiet' the saree looks. Zari butis add weight and cost.",
      look: "Even spacing; on the back, check for floats (fekuwa), cut ends (cutwork) or clean back (kadhua)." },
    blouse: { name: "Blouse piece", aka: "Running blouse · Contrast blouse · Unstitched blouse",
      what: "About 0.8–1 m woven at one end (location varies by weaver), meant to be cut off and stitched into the blouse.",
      does: "Gives a perfectly matching blouse fabric.",
      affects: "'Running blouse' = same as body. 'Contrast blouse' = different colour, often with border. 'Without blouse' sarees are shorter.",
      look: "Ask whether the listed length (e.g., 6.3 m) INCLUDES the blouse piece (usually 5.5 m saree + 0.8 m blouse)." },
    tassels: { name: "Tassels / fringe", aka: "Kuchu (South India) · Latkan · Fringe",
      what: "The loose warp ends left where the saree was cut from the loom, at the pallu end.",
      does: "Finish the pallu end. Knotted, twisted, beaded or crocheted into decorative tassels.",
      affects: "Pure decoration — but a natural warp fringe is a small clue the saree came off a handloom warp.",
      look: "Knots secure; no unravelling into the pallu." },
    selvedge: { name: "Selvedge", aka: "Selvage · the very edge",
      what: "The extreme long edges where the weft turns back around the last warp end.",
      does: "Stops the saree from fraying, without any stitching.",
      affects: "Its look tells how it was woven: continuous weft loops = shuttle loom (handloom or shuttle powerloom); cut weft tails = shuttleless powerloom.",
      look: "Straight, firm, no tight puckering. Often has a few extra-dense ends for strength." }
  };

  function svgSaree() {
    let s = '<svg viewBox="0 0 1000 320" style="width:100%;height:auto" role="img" aria-label="Saree laid flat with clickable parts">';
    s += "<defs>" +
      '<pattern id="sa-buti" width="44" height="44" patternUnits="userSpaceOnUse"><rect width="44" height="44" fill="#7a1435"/>' +
      '<circle cx="11" cy="11" r="4" fill="#e0b13e"/><circle cx="33" cy="33" r="4" fill="#e0b13e"/><circle cx="11" cy="11" r="1.6" fill="#7a1435"/><circle cx="33" cy="33" r="1.6" fill="#7a1435"/></pattern>' +
      '<pattern id="sa-pallu" width="34" height="60" patternUnits="userSpaceOnUse"><rect width="34" height="60" fill="#6a1030"/>' +
      '<path d="M17 6 C8 6 4 16 6 26 C8 36 17 40 22 34 C26 28 22 22 18 24 C22 18 28 10 17 6 Z" fill="#e0b13e"/>' +
      '<rect x="0" y="48" width="34" height="3" fill="#e0b13e"/><rect x="0" y="54" width="34" height="1.5" fill="#f3d27a"/></pattern>' +
      '<pattern id="sa-border" width="24" height="34" patternUnits="userSpaceOnUse"><rect width="24" height="34" fill="#1f5f3a"/>' +
      '<rect y="3" width="24" height="2" fill="#e0b13e"/><rect y="29" width="24" height="2" fill="#e0b13e"/>' +
      '<path d="M0 17 Q6 9 12 17 T24 17" stroke="#e0b13e" stroke-width="2.2" fill="none"/><circle cx="6" cy="20" r="1.8" fill="#e0b13e"/><circle cx="18" cy="14" r="1.8" fill="#e0b13e"/></pattern>' +
      "</defs>";
    s += '<rect x="0" y="0" width="1000" height="320" fill="transparent"/>';

    // Blouse piece
    s += '<g class="hotspot" data-part="blouse"><rect x="20" y="40" width="96" height="240" fill="#7a1435"/><rect x="20" y="40" width="96" height="30" fill="url(#sa-border)"/><rect x="20" y="250" width="96" height="30" fill="url(#sa-border)"/>' +
      '<rect class="hs-outline" x="20" y="40" width="96" height="240"/></g>';
    s += '<line x1="118" y1="34" x2="118" y2="286" stroke="#555" stroke-width="1.6" stroke-dasharray="5 4"/><text x="118" y="28" text-anchor="middle" font-size="11" class="svg-muted">✂ cut here</text>';

    // Body
    s += '<g class="hotspot" data-part="body"><rect x="120" y="70" width="680" height="180" fill="#7a1435"/><rect class="hs-outline" x="120" y="70" width="680" height="180"/></g>';
    // Butis
    s += '<g class="hotspot" data-part="butis"><rect x="150" y="100" width="600" height="120" fill="url(#sa-buti)" opacity="1"/><rect class="hs-outline" x="150" y="100" width="600" height="120"/></g>';
    // Borders
    s += '<g class="hotspot" data-part="border"><rect x="120" y="40" width="680" height="30" fill="url(#sa-border)"/><rect x="120" y="250" width="680" height="30" fill="url(#sa-border)"/>' +
      '<rect class="hs-outline" x="120" y="40" width="680" height="30"/><rect class="hs-outline" x="120" y="250" width="680" height="30"/></g>';
    // Jhallar: drops along inner edges of both borders
    let jh = "";
    for (let x = 132; x < 792; x += 22) {
      jh += '<path d="M' + x + " 70 l5 0 l-2.5 9 z" + '" fill="#e0b13e"/>';
      jh += '<path d="M' + x + " 250 l5 0 l-2.5 -9 z" + '" fill="#e0b13e"/>';
    }
    s += '<g class="hotspot" data-part="jhallar">' + jh + '<rect x="120" y="70" width="680" height="11" fill="transparent"/><rect x="120" y="239" width="680" height="11" fill="transparent"/>' +
      '<rect class="hs-outline" x="120" y="70" width="680" height="11"/><rect class="hs-outline" x="120" y="239" width="680" height="11"/></g>';
    // Konia (corners near pallu)
    const kp = "c-6 0 -10 6 -8 12 c2 7 10 9 13 4 c3 -4 0 -8 -3 -6 c3 -4 6 -9 -2 -10 z";
    s += '<g class="hotspot" data-part="konia"><rect x="754" y="82" width="40" height="40" fill="transparent"/><rect x="754" y="198" width="40" height="40" fill="transparent"/>' +
      '<path transform="translate(762,88) scale(1.5)" d="M10 0 ' + kp + '" fill="#e0b13e"/>' +
      '<path transform="translate(762,232) scale(1.5,-1.5)" d="M10 0 ' + kp + '" fill="#e0b13e"/>' +
      '<rect class="hs-outline" x="754" y="82" width="40" height="40"/><rect class="hs-outline" x="754" y="198" width="40" height="40"/></g>';
    // Cross borders (skirt bands)
    s += '<g class="hotspot" data-part="skirt"><rect x="800" y="40" width="14" height="240" fill="#1f5f3a"/><rect x="803" y="40" width="3" height="240" fill="#e0b13e"/><rect x="809" y="40" width="2" height="240" fill="#e0b13e"/>' +
      '<rect x="946" y="40" width="14" height="240" fill="#1f5f3a"/><rect x="949" y="40" width="3" height="240" fill="#e0b13e"/><rect x="955" y="40" width="2" height="240" fill="#e0b13e"/>' +
      '<rect class="hs-outline" x="800" y="40" width="14" height="240"/><rect class="hs-outline" x="946" y="40" width="14" height="240"/></g>';
    // Pallu
    s += '<g class="hotspot" data-part="pallu"><rect x="814" y="40" width="132" height="240" fill="url(#sa-pallu)"/>' +
      '<path d="M880 110 C850 110 838 140 842 165 C846 195 875 210 890 195 C902 182 893 166 882 172 C894 156 912 128 880 110 Z" fill="#f3d27a" stroke="#8a6414" stroke-width="1.5"/>' +
      '<rect class="hs-outline" x="814" y="40" width="132" height="240"/></g>';
    // Tassels
    let ts = "";
    for (let y = 48; y < 280; y += 16) ts += '<line x1="960" y1="' + y + '" x2="984" y2="' + (y + 4) + '" stroke="#1f5f3a" stroke-width="2"/><circle cx="985" cy="' + (y + 4) + '" r="2.8" fill="#e0b13e"/>';
    s += '<g class="hotspot" data-part="tassels"><rect x="960" y="40" width="34" height="240" fill="transparent"/>' + ts + '<rect class="hs-outline" x="960" y="40" width="34" height="240"/></g>';
    // Selvedge
    s += '<g class="hotspot" data-part="selvedge"><rect x="20" y="36" width="940" height="5" fill="#0d3b25"/><rect x="20" y="279" width="940" height="5" fill="#0d3b25"/>' +
      '<rect x="20" y="30" width="940" height="10" fill="transparent"/><rect x="20" y="280" width="940" height="10" fill="transparent"/>' +
      '<rect class="hs-outline" x="20" y="34" width="940" height="8"/><rect class="hs-outline" x="20" y="278" width="940" height="8"/></g>';

    // Labels + dimensions
    s += '<text x="68" y="304" text-anchor="middle" font-size="12" font-weight="700" class="svg-ink2">Blouse piece</text>';
    s += '<text x="460" y="304" text-anchor="middle" font-size="12" font-weight="700" class="svg-ink2">Body (becomes pleats + wrap)</text>';
    s += '<text x="880" y="304" text-anchor="middle" font-size="12" font-weight="700" class="svg-ink2">Pallu</text>';
    s += '<line x1="20" y1="14" x2="960" y2="14" class="stroke-muted" stroke-width="1"/><text x="490" y="11" text-anchor="middle" font-size="11" class="svg-muted">≈ 5.5 m saree + ≈ 0.8 m blouse piece = ≈ 6.3 m total</text>';
    s += '<line x1="8" y1="40" x2="8" y2="280" class="stroke-muted" stroke-width="1"/><text x="6" y="165" font-size="11" class="svg-muted" transform="rotate(-90 6 165)" text-anchor="middle">≈ 1.1–1.2 m wide</text>';
    s += "</svg>";
    return s;
  }

  function initAnatomy(root) {
    let chips = '<div class="part-chips">';
    Object.keys(PARTS).forEach(function (k) { chips += '<button type="button" class="btn" data-part="' + k + '">' + PARTS[k].name + "</button>"; });
    chips += "</div>";
    root.innerHTML = '<div class="canvas-frame" style="padding:6px">' + svgSaree() + "</div>" + chips + '<div class="part-panel" data-o="panel"></div>';
    const panel = root.querySelector('[data-o="panel"]');

    function select(k) {
      const p = PARTS[k]; if (!p) return;
      root.querySelectorAll(".hotspot").forEach(function (h) { h.classList.toggle("on", h.getAttribute("data-part") === k); });
      root.querySelectorAll(".part-chips button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-part") === k); });
      panel.innerHTML = "<h4>" + p.name + '</h4><div class="aka">Also called: ' + p.aka + "</div><dl>" +
        "<dt>What</dt><dd>" + p.what + "</dd><dt>Does</dt><dd>" + p.does + "</dd><dt>Affects</dt><dd>" + p.affects + "</dd><dt>Look for</dt><dd>" + p.look + "</dd></dl>";
    }
    root.addEventListener("click", function (e) {
      const t = e.target.closest("[data-part]");
      if (t && root.contains(t)) select(t.getAttribute("data-part"));
    });
    select("pallu");
  }

  function init() { document.querySelectorAll('[data-widget="anatomy"]').forEach(initAnatomy); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
