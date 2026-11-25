/**
 * AETHER — Precision Interactive UI Controls
 * Zero-dependency vanilla ES module providing:
 *  - createKnob: SVG-arc rotary encoder with pointer capture, fine drag, wheel, double-tap reset, keyboard a11y
 *  - createXYPad: 2D phase-space explorer (Feed x Kill) with live crosshair & preset pins
 *  - createHarmonicKeyboard: 14-pad scale-quantized multi-touch glide + QWERTY keyboard
 *  - showToast: sleek auto-dismissing notifications
 *  - createSegmentedControl / createToggleRow / createSelectRow helpers
 */

import { SCALES } from '../audio/synth-engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

// 14 QWERTY keys avoiding global shortcuts (1-4, Space, H, P, C, Escape, Ctrl+Z/Y) and Firefox quick-find (')
const QWERTY_PAD_KEYS = ['a', 's', 'd', 'f', 'g', 'j', 'k', 'l', ';', 'q', 'w', 'e', 'r', 't'];
const QWERTY_PAD_LABELS = ['A', 'S', 'D', 'F', 'G', 'J', 'K', 'L', ';', 'Q', 'W', 'E', 'R', 'T'];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function quantizeStep(v, min, max, step) {
  const clamped = clamp(v, min, max);
  if (!step || step <= 0) return clamped;
  const snapped = Math.round((clamped - min) / step) * step + min;
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step))));
  return clamp(Number(snapped.toFixed(decimals)), min, max);
}

function defaultFormatValue(value, step, unit) {
  let str;
  if (step >= 1) {
    str = String(Math.round(value));
  } else if (step >= 0.1) {
    str = value.toFixed(1);
  } else if (step >= 0.01) {
    str = value.toFixed(2);
  } else {
    str = value.toFixed(3);
  }
  return unit ? `${str}${unit}` : str;
}

export function midiToNoteName(midi) {
  const m = Math.round(midi);
  const name = NOTE_NAMES[((m % 12) + 12) % 12];
  const octave = Math.floor(m / 12) - 1;
  return `${name}${octave}`;
}

function getScaleIntervals(scaleName) {
  const entry = SCALES?.[scaleName] ?? SCALES?.minorPentatonic;
  if (Array.isArray(entry) && entry.length > 0) return entry;
  if (entry && Array.isArray(entry.intervals) && entry.intervals.length > 0) return entry.intervals;
  return [0, 3, 5, 7, 10];
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Precision 270-degree SVG-arc rotary encoder.
 */
export function createKnob({
  label = '',
  value = 0,
  min = 0,
  max = 1,
  step = 0.01,
  defaultValue,
  unit = '',
  format,
  color,
  onChange,
  onCommit,
} = {}) {
  let currentMin = min;
  let currentMax = max;
  let currentStep = step;
  const resetValue = defaultValue !== undefined ? defaultValue : value;
  let currentValue = quantizeStep(value, currentMin, currentMax, currentStep);

  const wrap = document.createElement('div');
  wrap.className = 'knob-wrap';
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'slider');
  wrap.setAttribute('aria-label', label || 'Parameter');
  wrap.style.touchAction = 'none';
  if (color) {
    wrap.style.setProperty('--knob-color', color);
  }

  // 270° arc geometry centered at (32, 32), radius 24: from 135° (bottom-left) clockwise to 45° (bottom-right)
  const CX = 32;
  const CY = 32;
  const R = 24;
  const ARC_LEN = 0.75 * 2 * Math.PI * R; // 113.0973355
  const arcStartX = CX + R * Math.cos((135 * Math.PI) / 180);
  const arcStartY = CY + R * Math.sin((135 * Math.PI) / 180);
  const arcEndX = CX + R * Math.cos((45 * Math.PI) / 180);
  const arcEndY = CY + R * Math.sin((45 * Math.PI) / 180);
  const arcPath = `M ${arcStartX.toFixed(2)} ${arcStartY.toFixed(2)} A ${R} ${R} 0 1 1 ${arcEndX.toFixed(2)} ${arcEndY.toFixed(2)}`;

  const dialStage = document.createElement('div');
  dialStage.className = 'knob-dial-stage';

  const svg = svgEl('svg', {
    class: 'knob-svg',
    viewBox: '0 0 64 64',
    width: '54',
    height: '54',
    'aria-hidden': 'true',
  });

  // Subtle dial plate
  const plate = svgEl('circle', {
    cx: CX,
    cy: CY,
    r: '18.5',
    fill: 'rgba(128, 140, 160, 0.06)',
    stroke: 'rgba(148, 163, 184, 0.16)',
    'stroke-width': '1',
  });

  // Background 270° track
  const track = svgEl('path', {
    class: 'knob-track',
    d: arcPath,
    fill: 'none',
    'stroke-width': '4.2',
    'stroke-linecap': 'round',
  });

  // Active glowing arc
  const arc = svgEl('path', {
    class: 'knob-arc',
    d: arcPath,
    fill: 'none',
    'stroke-width': '4.2',
    'stroke-linecap': 'round',
    'stroke-dasharray': `${ARC_LEN.toFixed(3)} ${ARC_LEN.toFixed(3)}`,
    'stroke-dashoffset': ARC_LEN.toFixed(3),
  });
  if (color) {
    arc.style.stroke = color;
  }

  // Precision glowing indicator pip riding cleanly on the outer arc rim (keeps center value completely clear)
  const pointerGroup = svgEl('g', {
    transform: `rotate(-135 ${CX} ${CY})`,
  });
  const pip = svgEl('circle', {
    cx: CX,
    cy: CY - R,
    r: '2.7',
    fill: '#ffffff',
    stroke: color || 'var(--accent-primary, #22d3ee)',
    'stroke-width': '1.4',
  });
  pointerGroup.appendChild(pip);

  // Center numeric readout inside SVG ring
  const valEl = svgEl('text', {
    class: 'knob-value',
    x: CX,
    y: CY + 1,
  });

  svg.appendChild(plate);
  svg.appendChild(track);
  svg.appendChild(arc);
  svg.appendChild(pointerGroup);
  svg.appendChild(valEl);
  dialStage.appendChild(svg);

  const labelEl = document.createElement('div');
  labelEl.className = 'knob-label';
  labelEl.textContent = label;

  wrap.appendChild(dialStage);
  wrap.appendChild(labelEl);

  function formatDisplay(v) {
    if (typeof format === 'function') return format(v);
    return defaultFormatValue(v, currentStep, unit);
  }

  function renderVisual() {
    const span = currentMax - currentMin;
    const norm = span > 0 ? clamp((currentValue - currentMin) / span, 0, 1) : 0;
    const offset = ARC_LEN * (1 - norm);
    arc.setAttribute('stroke-dashoffset', offset.toFixed(3));
    const deg = -135 + norm * 270;
    pointerGroup.setAttribute('transform', `rotate(${deg.toFixed(1)} ${CX} ${CY})`);

    const formatted = formatDisplay(currentValue);
    valEl.textContent = formatted;
    wrap.setAttribute('aria-valuemin', String(currentMin));
    wrap.setAttribute('aria-valuemax', String(currentMax));
    wrap.setAttribute('aria-valuenow', String(currentValue));
    wrap.setAttribute('aria-valuetext', formatted);
  }

  function emitChange(nextVal, commit = false) {
    const q = quantizeStep(nextVal, currentMin, currentMax, currentStep);
    const changed = q !== currentValue;
    currentValue = q;
    renderVisual();
    if (changed && typeof onChange === 'function') {
      onChange(currentValue);
    }
    if (commit && typeof onCommit === 'function') {
      onCommit(currentValue);
    }
  }

  function resetToDefault() {
    const q = quantizeStep(resetValue, currentMin, currentMax, currentStep);
    currentValue = q;
    renderVisual();
    if (typeof onChange === 'function') onChange(currentValue);
    if (typeof onCommit === 'function') onCommit(currentValue);
  }

  // Pointer drag + double-tap reset
  let dragging = false;
  let activePointerId = null;
  let startY = 0;
  let startX = 0;
  let startVal = 0;
  let movedDist = 0;
  let lastTapTime = 0;

  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    wrap.focus({ preventScroll: true });
    dragging = true;
    activePointerId = e.pointerId;
    startY = e.clientY;
    startX = e.clientX;
    startVal = currentValue;
    movedDist = 0;
    wrap.classList.add('dragging', 'is-dragging');
    try {
      wrap.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active capture target
    }
  });

  wrap.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    e.preventDefault();
    const dy = startY - e.clientY;
    const dx = e.clientX - startX;
    movedDist = Math.max(movedDist, Math.hypot(dx, dy));
    const span = currentMax - currentMin;
    if (span <= 0) return;
    const pixelsForFullRange = e.shiftKey ? 520 : 140;
    const deltaNorm = (dy + dx * 0.25) / pixelsForFullRange;
    const nextVal = startVal + deltaNorm * span;
    emitChange(nextVal, false);
  });

  function finishDrag(e) {
    if (!dragging || e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = null;
    wrap.classList.remove('dragging', 'is-dragging');
    try {
      if (wrap.hasPointerCapture(e.pointerId)) {
        wrap.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (movedDist < 5) {
      const now = performance.now();
      if (now - lastTapTime < 320) {
        lastTapTime = 0;
        resetToDefault();
        return;
      }
      lastTapTime = now;
    } else if (typeof onCommit === 'function') {
      onCommit(currentValue);
    }
  }

  wrap.addEventListener('pointerup', finishDrag);
  wrap.addEventListener('pointercancel', finishDrag);
  wrap.addEventListener('dblclick', (e) => {
    e.preventDefault();
    resetToDefault();
  });

  // Mouse wheel support
  let wheelCommitTimer = null;
  wrap.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const span = currentMax - currentMin;
      if (span <= 0) return;
      const baseInc = currentStep && currentStep > 0
        ? Math.max(currentStep, span / 50)
        : span / 50;
      const inc = e.shiftKey ? Math.max(currentStep || span / 200, baseInc * 0.25) : baseInc;
      const dir = e.deltaY < 0 ? 1 : -1;
      emitChange(currentValue + dir * inc, false);
      clearTimeout(wheelCommitTimer);
      wheelCommitTimer = setTimeout(() => {
        if (typeof onCommit === 'function') onCommit(currentValue);
      }, 220);
    },
    { passive: false }
  );

  // Full keyboard accessibility
  wrap.addEventListener('keydown', (e) => {
    const span = currentMax - currentMin;
    if (span <= 0) return;
    const baseStep = currentStep > 0 ? currentStep : span / 40;
    const fineStep = e.shiftKey ? baseStep * 0.25 : baseStep;
    let handled = true;

    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        emitChange(currentValue + fineStep, true);
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        emitChange(currentValue - fineStep, true);
        break;
      case 'PageUp':
        emitChange(currentValue + baseStep * 10, true);
        break;
      case 'PageDown':
        emitChange(currentValue - baseStep * 10, true);
        break;
      case 'Home':
        emitChange(currentMin, true);
        break;
      case 'End':
        emitChange(currentMax, true);
        break;
      case 'Enter':
      case 'Backspace':
      case 'Delete':
        resetToDefault();
        break;
      default:
        handled = false;
    }

    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  });

  renderVisual();

  return {
    element: wrap,
    setValue(v) {
      if (dragging) return;
      const q = quantizeStep(v, currentMin, currentMax, currentStep);
      if (q !== currentValue) {
        currentValue = q;
        renderVisual();
      }
    },
    getValue() {
      return currentValue;
    },
    setRange(nextMin, nextMax, nextStep = currentStep) {
      currentMin = nextMin;
      currentMax = nextMax;
      currentStep = nextStep;
      currentValue = quantizeStep(currentValue, currentMin, currentMax, currentStep);
      renderVisual();
    },
  };
}

/**
 * Interactive 2D phase-space XY pad (used for Reaction-Diffusion Feed x Kill explorer).
 */
export function createXYPad({
  labelX = 'Feed',
  labelY = 'Kill',
  x = 0.037,
  y = 0.06,
  minX = 0.012,
  maxX = 0.075,
  minY = 0.042,
  maxY = 0.07,
  presets = {},
  onChange,
  onCommit,
} = {}) {
  let curX = clamp(x, minX, maxX);
  let curY = clamp(y, minY, maxY);

  const presetList = Array.isArray(presets)
    ? presets
    : Object.entries(presets || {}).map(([id, p]) => ({
        id,
        name: p.name || id,
        x: p.f ?? p.x ?? 0.037,
        y: p.k ?? p.y ?? 0.06,
      }));

  const root = document.createElement('div');
  root.className = 'xy-pad';

  const pad = document.createElement('div');
  pad.className = 'xy-pad-stage';
  pad.style.touchAction = 'none';
  pad.tabIndex = 0;
  pad.setAttribute('role', 'application');
  pad.setAttribute('aria-label', `${labelX} and ${labelY} phase-space pad`);

  const canvas = document.createElement('canvas');
  canvas.className = 'xy-pad-canvas';
  canvas.width = 260;
  canvas.height = 154;

  const cursor = document.createElement('div');
  cursor.className = 'xy-pad-cursor';

  const readout = document.createElement('div');
  readout.className = 'xy-pad-readout';
  readout.style.cssText =
    'position:absolute;top:6px;left:8px;font-size:10px;font-family:var(--font-mono,monospace);pointer-events:none;color:var(--text-primary,#eef4ff);opacity:0.88;letter-spacing:0.04em;text-shadow:0 1px 3px rgba(0,0,0,0.65);';

  pad.appendChild(canvas);
  pad.appendChild(cursor);
  pad.appendChild(readout);

  const presetsRow = document.createElement('div');
  presetsRow.className = 'xy-pad-presets';

  const presetButtons = new Map();
  for (const preset of presetList) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = preset.name;
    btn.dataset.rdPreset = preset.id;
    btn.addEventListener('click', () => {
      curX = clamp(preset.x, minX, maxX);
      curY = clamp(preset.y, minY, maxY);
      draw();
      if (typeof onChange === 'function') onChange(curX, curY);
      if (typeof onCommit === 'function') onCommit(curX, curY);
    });
    presetsRow.appendChild(btn);
    presetButtons.set(preset.id, btn);
  }

  root.appendChild(pad);
  if (presetList.length > 0) {
    root.appendChild(presetsRow);
  }

  const ctx = canvas.getContext('2d');

  function valToNorm(vx, vy) {
    const nx = clamp((vx - minX) / (maxX - minX), 0, 1);
    const ny = clamp(1 - (vy - minY) / (maxY - minY), 0, 1); // higher Y near top
    return { nx, ny };
  }

  function syncCanvasSize() {
    const rect = pad.getBoundingClientRect();
    const w = Math.max(160, Math.round(rect.width || 256));
    const h = Math.max(110, Math.round(rect.height || 154));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return { w, h, dpr };
  }

  function draw() {
    if (!ctx) return;
    const { w, h, dpr } = syncCanvasSize();
    ctx.save();
    ctx.scale(dpr, dpr);

    const style = getComputedStyle(document.documentElement);
    const accent = style.getPropertyValue('--accent-primary').trim() || '#22d3ee';
    const accent2 = style.getPropertyValue('--accent-secondary').trim() || '#a855f7';

    // Deep subtle gradient backdrop
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, 'rgba(12, 18, 32, 0.92)');
    bg.addColorStop(1, 'rgba(18, 12, 30, 0.92)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle organic stability band diagonal
    const band = ctx.createLinearGradient(0, h, w, 0);
    band.addColorStop(0, 'rgba(34, 211, 238, 0.04)');
    band.addColorStop(0.5, 'rgba(168, 85, 247, 0.14)');
    band.addColorStop(1, 'rgba(34, 211, 238, 0.05)');
    ctx.fillStyle = band;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.85);
    ctx.bezierCurveTo(w * 0.35, h * 0.55, w * 0.65, h * 0.25, w, h * 0.15);
    ctx.lineTo(w, h * 0.55);
    ctx.bezierCurveTo(w * 0.62, h * 0.65, w * 0.35, h * 0.9, 0, h);
    ctx.closePath();
    ctx.fill();

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const gx = (w / 6) * i;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let j = 1; j < 4; j++) {
      const gy = (h / 4) * j;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Preset pins with collision-free staggered label placement
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';

    const pinCoords = presetList.map((p) => {
      const pos = valToNorm(p.x, p.y);
      return {
        p,
        px: pos.nx * w,
        py: pos.ny * h,
        isNear: Math.abs(curX - p.x) < 0.0018 && Math.abs(curY - p.y) < 0.0012,
      };
    });

    // Draw pin dots first so labels always render crisply on top
    for (const item of pinCoords) {
      ctx.beginPath();
      ctx.arc(item.px, item.py, item.isNear ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fillStyle = item.isNear ? accent : 'rgba(226, 232, 240, 0.6)';
      ctx.fill();

      const btn = presetButtons.get(item.p.id);
      if (btn) btn.classList.toggle('active', item.isNear);
    }

    // Reserve HUD readout, axis legend, and pin dots with weighted collision penalties
    const placedBoxes = [
      { x0: 0, y0: 0, x1: 142, y1: 20, weight: 800 }, // Top-left F/K readout
      { x0: 0, y0: h - 16, x1: w, y1: h, weight: 800 }, // Bottom axis legend
    ];
    for (const item of pinCoords) {
      placedBoxes.push({
        x0: item.px - 3.5,
        y0: item.py - 3.5,
        x1: item.px + 3.5,
        y1: item.py + 3.5,
        weight: 120,
      });
    }

    const boxesOverlap = (a, b) =>
      !(a.x1 + 3 <= b.x0 || a.x0 >= b.x1 + 3 || a.y1 + 2 <= b.y0 || a.y0 >= b.y1 + 2);

    for (const item of pinCoords) {
      const { p, px, py, isNear } = item;
      const tw = ctx.measureText(p.name).width;
      const th = 10;

      // Detect if a neighbor pin sits immediately to the right (e.g. Mitosis left of Solitons)
      const hasCloseRightNeighbor = pinCoords.some(
        (other) => other !== item && other.px > px && other.px - px < 42 && Math.abs(other.py - py) < 12
      );

      // All horizontal offsets >= 9px and vertical >= 13px to clear pin dots (3.5 + 3 margin = 6.5px)
      const candidates = hasCloseRightNeighbor
        ? [
            { x: px - 9 - tw, y: py },       // Left
            { x: px - 9 - tw, y: py - 10 },  // Top-left
            { x: px - 9 - tw, y: py + 12 },  // Bottom-left
            { x: px - tw * 0.5, y: py - 14 },// Above
            { x: px - tw * 0.5, y: py + 14 },// Below
          ]
        : [
            { x: px + 9, y: py },            // Right
            { x: px + 9, y: py - 10 },       // Top-right
            { x: px + 9, y: py + 13 },       // Bottom-right
            { x: px - 9 - tw, y: py },       // Left
            { x: px - 9 - tw, y: py - 10 },  // Top-left
            { x: px - 9 - tw, y: py + 13 },  // Bottom-left
            { x: px - tw * 0.5, y: py - 14 },// Above
            { x: px - tw * 0.5, y: py + 14 },// Below
          ];

      let chosen = null;
      let bestScore = Infinity;

      for (const cand of candidates) {
        const bx0 = clamp(cand.x, 4, Math.max(4, w - tw - 4));
        const by = clamp(cand.y, 18, h - 18);
        const box = { x0: bx0, y0: by - th * 0.5, x1: bx0 + tw, y1: by + th * 0.5, weight: 600 };
        let penalty = 0;
        for (const existing of placedBoxes) {
          if (boxesOverlap(box, existing)) penalty += existing.weight;
        }
        // Mild preference for staying close to the candidate without clamping shift
        penalty += Math.abs(bx0 - cand.x) * 2 + Math.abs(by - cand.y) * 2;
        if (penalty < bestScore) {
          bestScore = penalty;
          chosen = { x: bx0, y: by, box };
          if (penalty === 0) break;
        }
      }

      placedBoxes.push(chosen.box);
      ctx.fillStyle = isNear ? '#ffffff' : 'rgba(203, 213, 225, 0.8)';
      ctx.textAlign = 'left';
      ctx.fillText(p.name, chosen.x, chosen.y);
    }

    // Current crosshair
    const { nx, ny } = valToNorm(curX, curY);
    const cx = nx * w;
    const cy = ny * h;

    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Crosshair outer glow ring
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.strokeStyle = accent2;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();

    // Axis corner hints
    ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${labelX} →`, w - 42, h - 8);
    ctx.fillText(`↑ ${labelY}`, 6, h - 8);

    ctx.restore();

    cursor.style.left = `${(nx * 100).toFixed(2)}%`;
    cursor.style.top = `${(ny * 100).toFixed(2)}%`;
    readout.textContent = `${labelX[0]} ${curX.toFixed(3)} · ${labelY[0]} ${curY.toFixed(3)}`;
  }

  let dragging = false;
  let pointerId = null;

  function updateFromClient(clientX, clientY, commit = false) {
    const rect = pad.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((clientY - rect.top) / rect.height, 0, 1);
    curX = Number((minX + nx * (maxX - minX)).toFixed(4));
    curY = Number((minY + (1 - ny) * (maxY - minY)).toFixed(4));
    draw();
    if (typeof onChange === 'function') onChange(curX, curY);
    if (commit && typeof onCommit === 'function') onCommit(curX, curY);
  }

  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    pointerId = e.pointerId;
    try {
      pad.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    updateFromClient(e.clientX, e.clientY, false);
  });

  pad.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    e.preventDefault();
    updateFromClient(e.clientX, e.clientY, false);
  });

  function endDrag(e) {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false;
    pointerId = null;
    try {
      if (pad.hasPointerCapture(e.pointerId)) pad.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    if (typeof onCommit === 'function') onCommit(curX, curY);
  }

  pad.addEventListener('pointerup', endDrag);
  pad.addEventListener('pointercancel', endDrag);

  requestAnimationFrame(draw);

  return {
    element: root,
    setValues(nx, ny) {
      if (dragging) return;
      const clampedX = clamp(nx, minX, maxX);
      const clampedY = clamp(ny, minY, maxY);
      if (Math.abs(clampedX - curX) > 1e-5 || Math.abs(clampedY - curY) > 1e-5) {
        curX = clampedX;
        curY = clampedY;
        draw();
      }
    },
    resize: draw,
  };
}

/**
 * 14-pad scale-quantized Harmonic Keyboard with multi-touch gliding and QWERTY support.
 */
export function createHarmonicKeyboard(container, { onNoteOn, onNoteOff, getScaleInfo } = {}) {
  if (!container) {
    return {
      updateScale() {},
      handleKeyDown() { return false; },
      handleKeyUp() { return false; },
      releaseAll() {},
      destroy() {},
    };
  }

  const PAD_COUNT = 14;
  const pads = [];
  let padMidis = new Array(PAD_COUNT).fill(48);

  // pointerId -> { index, voiceId }
  const activePointers = new Map();
  // key string -> { index, voiceId }
  const activeKeys = new Map();
  // padIndex -> active reference count
  const padRefCounts = new Int32Array(PAD_COUNT);

  container.innerHTML = '';
  container.style.touchAction = 'none';

  for (let i = 0; i < PAD_COUNT; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'key-pad';
    btn.dataset.padIndex = String(i);
    btn.setAttribute('aria-label', `Harmonic key ${i + 1}`);

    const noteSpan = document.createElement('span');
    noteSpan.className = 'key-note';
    const keySpan = document.createElement('span');
    keySpan.className = 'key-hint';
    keySpan.textContent = QWERTY_PAD_LABELS[i] || '';

    btn.appendChild(noteSpan);
    btn.appendChild(keySpan);
    container.appendChild(btn);
    pads.push({ el: btn, noteSpan, keySpan });
  }

  function updateScale() {
    const info = typeof getScaleInfo === 'function'
      ? getScaleInfo()
      : { scale: 'minorPentatonic', rootNote: 48 };
    const intervals = getScaleIntervals(info.scale);
    const root = Number.isFinite(info.rootNote) ? info.rootNote : 48;

    for (let i = 0; i < PAD_COUNT; i++) {
      const octOffset = Math.floor(i / intervals.length);
      const deg = i % intervals.length;
      const midi = clamp(root + octOffset * 12 + intervals[deg], 24, 108);
      padMidis[i] = midi;
      const noteName = midiToNoteName(midi);
      pads[i].noteSpan.textContent = noteName;
      pads[i].el.dataset.midi = String(midi);
      pads[i].el.classList.toggle('is-root', deg === 0);
      pads[i].el.setAttribute('aria-label', `Play ${noteName}`);
    }
  }

  function incPadVisual(index) {
    if (index < 0 || index >= PAD_COUNT) return;
    padRefCounts[index]++;
    pads[index].el.classList.add('active');
  }

  function decPadVisual(index) {
    if (index < 0 || index >= PAD_COUNT) return;
    padRefCounts[index] = Math.max(0, padRefCounts[index] - 1);
    if (padRefCounts[index] === 0) {
      pads[index].el.classList.remove('active');
    }
  }

  function hitTestPad(clientX, clientY) {
    // Fast bounding-rect check works reliably even under pointer capture on touch & headless Chrome
    for (let i = 0; i < PAD_COUNT; i++) {
      const r = pads[i].el.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return i;
      }
    }
    const target = document.elementFromPoint(clientX, clientY)?.closest?.('.key-pad');
    if (target && container.contains(target)) {
      const idx = Number(target.dataset.padIndex);
      if (Number.isInteger(idx) && idx >= 0 && idx < PAD_COUNT) return idx;
    }
    return -1;
  }

  function triggerPointerDown(e) {
    const idx = hitTestPad(e.clientX, e.clientY);
    if (idx < 0) return;
    e.preventDefault();
    try {
      container.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    const rect = pads[idx].el.getBoundingClientRect();
    const relY = rect.height > 0 ? clamp((e.clientY - rect.top) / rect.height, 0, 1) : 0.5;
    const velocity = clamp(0.55 + relY * 0.4, 0.35, 1.0);
    const voiceId = `pad-p-${e.pointerId}`;
    activePointers.set(e.pointerId, { index: idx, voiceId });
    incPadVisual(idx);
    if (typeof onNoteOn === 'function') {
      onNoteOn(voiceId, padMidis[idx], velocity, idx);
    }
  }

  function triggerPointerMove(e) {
    const active = activePointers.get(e.pointerId);
    if (!active) return;
    e.preventDefault();
    const nextIdx = hitTestPad(e.clientX, e.clientY);
    if (nextIdx === active.index) return;

    // Release previous pad smoothly during glide
    decPadVisual(active.index);
    if (typeof onNoteOff === 'function') {
      onNoteOff(active.voiceId);
    }

    if (nextIdx >= 0) {
      const voiceId = `pad-p-${e.pointerId}-${nextIdx}`;
      activePointers.set(e.pointerId, { index: nextIdx, voiceId });
      incPadVisual(nextIdx);
      if (typeof onNoteOn === 'function') {
        onNoteOn(voiceId, padMidis[nextIdx], 0.78, nextIdx);
      }
    } else {
      activePointers.delete(e.pointerId);
    }
  }

  function triggerPointerUp(e) {
    const active = activePointers.get(e.pointerId);
    if (!active) return;
    activePointers.delete(e.pointerId);
    decPadVisual(active.index);
    if (typeof onNoteOff === 'function') {
      onNoteOff(active.voiceId);
    }
    try {
      if (container.hasPointerCapture(e.pointerId)) {
        container.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  }

  container.addEventListener('pointerdown', triggerPointerDown);
  container.addEventListener('pointermove', triggerPointerMove);
  container.addEventListener('pointerup', triggerPointerUp);
  container.addEventListener('pointercancel', triggerPointerUp);

  function handleKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
    const k = e.key.toLowerCase();
    const idx = QWERTY_PAD_KEYS.indexOf(k);
    if (idx < 0 || activeKeys.has(k)) return false;

    const voiceId = `pad-k-${k}`;
    activeKeys.set(k, { index: idx, voiceId });
    incPadVisual(idx);
    if (typeof onNoteOn === 'function') {
      onNoteOn(voiceId, padMidis[idx], 0.82, idx);
    }
    return true;
  }

  function handleKeyUp(e) {
    const k = e.key.toLowerCase();
    const active = activeKeys.get(k);
    if (!active) return false;
    activeKeys.delete(k);
    decPadVisual(active.index);
    if (typeof onNoteOff === 'function') {
      onNoteOff(active.voiceId);
    }
    return true;
  }

  function releaseAll() {
    for (const active of activePointers.values()) {
      decPadVisual(active.index);
      if (typeof onNoteOff === 'function') onNoteOff(active.voiceId);
    }
    activePointers.clear();

    for (const active of activeKeys.values()) {
      decPadVisual(active.index);
      if (typeof onNoteOff === 'function') onNoteOff(active.voiceId);
    }
    activeKeys.clear();
  }

  updateScale();

  return {
    updateScale,
    handleKeyDown,
    handleKeyUp,
    releaseAll,
    destroy() {
      releaseAll();
      container.removeEventListener('pointerdown', triggerPointerDown);
      container.removeEventListener('pointermove', triggerPointerMove);
      container.removeEventListener('pointerup', triggerPointerUp);
      container.removeEventListener('pointercancel', triggerPointerUp);
    },
  };
}

/**
 * Sleek segmented control helper.
 */
export function createSegmentedControl({ options = [], value, onChange, ariaLabel = '' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'segmented-control';
  if (ariaLabel) wrap.setAttribute('aria-label', ariaLabel);

  const buttons = new Map();
  let current = value;

  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn';
    btn.textContent = opt.label;
    btn.dataset.value = opt.value;
    if (opt.value === current) btn.classList.add('active');
    btn.addEventListener('click', () => {
      if (opt.value === current) return;
      current = opt.value;
      for (const [k, b] of buttons) b.classList.toggle('active', k === current);
      if (typeof onChange === 'function') onChange(current);
    });
    wrap.appendChild(btn);
    buttons.set(opt.value, btn);
  }

  return {
    element: wrap,
    setValue(v) {
      current = v;
      for (const [k, b] of buttons) b.classList.toggle('active', k === current);
    },
  };
}

/**
 * Clean boolean toggle row helper (styled natively via .toggle-row input[type="checkbox"]).
 */
export function createToggleRow({ label = '', checked = false, onChange } = {}) {
  const row = document.createElement('label');
  row.className = 'toggle-row';

  const text = document.createElement('span');
  text.className = 'toggle-label';
  text.textContent = label;

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = Boolean(checked);

  input.addEventListener('change', () => {
    if (typeof onChange === 'function') onChange(input.checked);
  });

  row.appendChild(text);
  row.appendChild(input);

  return {
    element: row,
    setValue(v) {
      input.checked = Boolean(v);
    },
  };
}

/**
 * Compact dropdown select row helper (styled via .field-row / .field-label / .select-input).
 */
export function createSelectRow({ label = '', options = [], value, onChange } = {}) {
  const row = document.createElement('label');
  row.className = 'field-row';

  const span = document.createElement('span');
  span.className = 'field-label';
  span.textContent = label;

  const select = document.createElement('select');
  select.className = 'select-input';
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = String(opt.value);
    o.textContent = opt.label;
    select.appendChild(o);
  }
  select.value = String(value);

  select.addEventListener('change', () => {
    if (typeof onChange === 'function') onChange(select.value);
  });

  row.appendChild(span);
  row.appendChild(select);

  return {
    element: row,
    setValue(v) {
      const s = String(v);
      if (select.value !== s) select.value = s;
    },
  };
}

/**
 * Sleek auto-dismissing toast notification in #toast-container.
 */
export function showToast(message, type = 'info', duration = 2600) {
  const container = document.getElementById('toast-container');
  if (!container || !message) return;

  // Limit simultaneous stacked toasts
  while (container.children.length >= 4) {
    container.firstElementChild?.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.dataset.type = type;
  toast.setAttribute('role', 'status');
  toast.textContent = message;

  container.appendChild(toast);

  const dismiss = () => {
    toast.classList.add('toast-exit', 'leaving');
    setTimeout(() => toast.remove(), 200);
  };

  const timer = setTimeout(dismiss, duration);
  toast.addEventListener('click', () => {
    clearTimeout(timer);
    dismiss();
  });
}
