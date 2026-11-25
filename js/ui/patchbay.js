/**
 * AETHER — Interactive Visual Modular Patchbay (Node-Graph & Animated Patch Cables)
 * HiDPI Canvas2D patch matrix supporting mouse drag-to-patch, mobile tap-to-patch,
 * live source meters, animated energy droplets along cubic Bezier cables,
 * and bipolar depth inspection/editing.
 */

import { MOD_SOURCES, MOD_TARGETS } from '../core/modulation.js';
import { showToast } from './controls.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function cubicPoint(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t) {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0x + 3 * uu * t * p1x + 3 * u * tt * p2x + ttt * p3x,
    y: uuu * p0y + 3 * uu * t * p1y + 3 * u * tt * p2y + ttt * p3y,
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export class PatchbayUI {
  constructor(store, modulation, opts = {}) {
    this.store = store;
    this.modulation = modulation;
    this.opts = opts;

    this.overlay = document.getElementById('patchbay-overlay');
    this.canvas = document.getElementById('patchbay-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.btnReset = document.getElementById('patchbay-reset');
    this.btnClear = document.getElementById('patchbay-clear');
    this.btnClose = document.getElementById('patchbay-close');
    this.hintEl = document.getElementById('patchbay-hint');
    this.inspectorEl = document.getElementById('patchbay-cable-inspector');

    this._open = false;
    this._width = 800;
    this._height = 520;
    this._dpr = 1;

    // Layout node geometry maps
    this._sourceRects = new Map();
    this._targetRects = new Map();
    this._cableGeoms = [];

    // Interactive state
    this._selectedPatchId = null;
    this._armedSourceId = null;
    this._armedTargetId = null;
    this._hoverNode = null; // { kind: 'source'|'target', id }
    this._hoverPatchId = null;
    this._drag = null; // { pointerId, fromKind, fromId, startX, startY, curX, curY, moved, snapId }

    // Animation phase per cable
    this._cablePhases = new Map();
    this._lastFrameTime = performance.now();

    // Theme cache
    this._themeColors = this._readThemeColors();

    // Inspector cached DOM refs
    this._inspectorBoundId = null;

    this._bindEvents();
    this._updateInspector();
    this._updateHint();
  }

  _readThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const get = (v, fb) => cs.getPropertyValue(v).trim() || fb;
    const isLight = document.documentElement.dataset.theme === 'daylight';
    return {
      isLight,
      accent: get('--accent-primary', '#22d3ee'),
      accent2: get('--accent-secondary', '#a855f7'),
      text: get('--text-primary', isLight ? '#0f172a' : '#eef4ff'),
      muted: get('--text-muted', isLight ? '#64748b' : '#6c7c98'),
      bg: isLight ? '#eef2f7' : get('--bg-canvas', '#05070d'),
      nodeBg: isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(16, 23, 38, 0.90)',
      nodeBorder: isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(148, 184, 255, 0.22)',
      gridDot: isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(148, 184, 255, 0.12)',
      negColor: get('--accent-danger', '#fb7185'),
    };
  }

  refreshThemeColors() {
    this._themeColors = this._readThemeColors();
  }

  _bindEvents() {
    if (this.btnReset) {
      this.btnReset.addEventListener('click', () => {
        this.store.resetPatches();
        this._selectedPatchId = null;
        this._armedSourceId = null;
        this._armedTargetId = null;
        this._updateInspector();
        this._updateHint();
        showToast('Default modulation patches restored', 'info');
      });
    }

    if (this.btnClear) {
      this.btnClear.addEventListener('click', () => {
        this.store.clearPatches();
        this._selectedPatchId = null;
        this._armedSourceId = null;
        this._armedTargetId = null;
        this._updateInspector();
        this._updateHint();
        showToast('All patch cables cleared', 'info');
      });
    }

    if (this.btnClose) {
      this.btnClose.addEventListener('click', () => this.close());
    }

    if (this.overlay) {
      this.overlay.addEventListener('click', (e) => {
        if (e.target === this.overlay) this.close();
      });
    }

    if (this.canvas) {
      this.canvas.style.touchAction = 'none';
      this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
      this.canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
      this.canvas.addEventListener('pointercancel', (e) => this._onPointerCancel(e));
      this.canvas.addEventListener('dblclick', (e) => this._onDoubleClick(e));
    }

    if (typeof ResizeObserver !== 'undefined' && this.canvas?.parentElement) {
      this._ro = new ResizeObserver(() => {
        if (this._open) this.resize();
      });
      this._ro.observe(this.canvas.parentElement);
    }
  }

  isOpen() {
    return this._open;
  }

  open() {
    if (!this.overlay) return;
    this._open = true;
    this.overlay.setAttribute('aria-hidden', 'false');
    this.overlay.classList.add('open', 'is-open');
    this.refreshThemeColors();
    if (this.store?.getState()?.patchbayOpen !== true) {
      this.store.set('patchbayOpen', true, { recordHistory: false });
    }
    this.resize();
    this._updateInspector();
    this._updateHint();
    this.render(this.store.getState(), this.modulation);
    if (typeof this.opts.onToggle === 'function') this.opts.onToggle(true);
  }

  close() {
    if (!this.overlay) return;
    this._open = false;
    this._drag = null;
    this._armedSourceId = null;
    this._armedTargetId = null;
    this.overlay.setAttribute('aria-hidden', 'true');
    this.overlay.classList.remove('open', 'is-open');
    if (this.store?.getState()?.patchbayOpen !== false) {
      this.store.set('patchbayOpen', false, { recordHistory: false });
    }
    if (typeof this.opts.onToggle === 'function') this.opts.onToggle(false);
  }

  toggle() {
    if (this._open) this.close();
    else this.open();
  }

  resize() {
    if (!this.canvas) return;
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width || window.innerWidth - 32));
    const h = Math.max(320, Math.floor(rect.height || window.innerHeight - 160));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this._width = w;
    this._height = h;
    this._dpr = dpr;

    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this._computeLayout();
  }

  _computeLayout() {
    const w = this._width;
    const h = this._height;
    const compact = w < 560;

    const padX = compact ? 10 : Math.min(34, Math.max(18, w * 0.04));
    const headerH = compact ? 24 : 30;
    const bottomPad = compact ? 14 : 18;
    const usableH = Math.max(220, h - headerH - bottomPad);

    const nodeW = compact
      ? clamp(Math.floor(w * 0.34), 98, 134)
      : clamp(Math.floor(w * 0.23), 146, 200);

    // Sources column (left)
    this._sourceRects.clear();
    const srcCount = MOD_SOURCES.length;
    const srcGap = compact ? 5 : 8;
    const srcH = clamp((usableH - srcGap * (srcCount - 1)) / srcCount, 18, 38);
    const srcTotalH = srcCount * srcH + (srcCount - 1) * srcGap;
    const srcStartY = headerH + (usableH - srcTotalH) * 0.5;

    for (let i = 0; i < srcCount; i++) {
      const src = MOD_SOURCES[i];
      const y = srcStartY + i * (srcH + srcGap);
      this._sourceRects.set(src.id, {
        id: src.id,
        item: src,
        x: padX,
        y,
        w: nodeW,
        h: srcH,
        portX: padX + nodeW,
        portY: y + srcH * 0.5,
      });
    }

    // Targets column (right)
    this._targetRects.clear();
    const tgtCount = MOD_TARGETS.length;
    const tgtGap = compact ? 3 : 5;
    const tgtH = clamp((usableH - tgtGap * (tgtCount - 1)) / tgtCount, 15, 28);
    const tgtTotalH = tgtCount * tgtH + (tgtCount - 1) * tgtGap;
    const tgtStartY = headerH + (usableH - tgtTotalH) * 0.5;
    const tgtX = w - padX - nodeW;

    for (let i = 0; i < tgtCount; i++) {
      const tgt = MOD_TARGETS[i];
      const y = tgtStartY + i * (tgtH + tgtGap);
      this._targetRects.set(tgt.id, {
        id: tgt.id,
        item: tgt,
        x: tgtX,
        y,
        w: nodeW,
        h: tgtH,
        portX: tgtX,
        portY: y + tgtH * 0.5,
      });
    }
  }

  _getCableBezier(srcNode, tgtNode) {
    const x0 = srcNode.portX;
    const y0 = srcNode.portY;
    const x3 = tgtNode.portX;
    const y3 = tgtNode.portY;
    const dx = Math.max(48, x3 - x0);
    const sag = Math.min(44, Math.hypot(x3 - x0, y3 - y0) * 0.1);
    const cpOffset = dx * 0.44;
    return {
      x0,
      y0,
      x1: x0 + cpOffset,
      y1: y0 + sag,
      x2: x3 - cpOffset,
      y2: y3 + sag,
      x3,
      y3,
    };
  }

  _clientToCanvas(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / (rect.width || 1)) * this._width,
      y: ((clientY - rect.top) / (rect.height || 1)) * this._height,
    };
  }

  _hitTestNode(x, y) {
    const pad = 8;
    for (const r of this._sourceRects.values()) {
      if (x >= r.x - pad && x <= r.x + r.w + pad + 8 && y >= r.y - 3 && y <= r.y + r.h + 3) {
        return { kind: 'source', id: r.id, node: r };
      }
    }
    for (const r of this._targetRects.values()) {
      if (x >= r.x - pad - 8 && x <= r.x + r.w + pad && y >= r.y - 3 && y <= r.y + r.h + 3) {
        return { kind: 'target', id: r.id, node: r };
      }
    }
    return null;
  }

  _hitTestCable(x, y) {
    let bestId = null;
    let bestDist = 18;
    const samples = 24;
    for (const cg of this._cableGeoms) {
      const { x0, y0, x1, y1, x2, y2, x3, y3 } = cg.bezier;
      for (let i = 1; i < samples; i++) {
        const pt = cubicPoint(x0, y0, x1, y1, x2, y2, x3, y3, i / samples);
        const d = Math.hypot(x - pt.x, y - pt.y);
        if (d < bestDist) {
          bestDist = d;
          bestId = cg.patch.id;
        }
      }
    }
    return bestId;
  }

  _findSnapNode(x, y, targetKind) {
    const map = targetKind === 'target' ? this._targetRects : this._sourceRects;
    let bestId = null;
    let bestDist = 36;
    for (const node of map.values()) {
      const d = Math.hypot(x - node.portX, y - node.portY);
      const inside =
        x >= node.x - 10 && x <= node.x + node.w + 10 && y >= node.y - 4 && y <= node.y + node.h + 4;
      if (inside) return node.id;
      if (d < bestDist) {
        bestDist = d;
        bestId = node.id;
      }
    }
    return bestId;
  }

  _connectPair(sourceId, targetId) {
    const existing = (this.store.getState().patches || []).find(
      (p) => p.source === sourceId && p.target === targetId
    );
    if (existing) {
      this._selectedPatchId = existing.id;
      this._updateInspector();
      showToast('Cable selected — adjust depth below', 'info', 1800);
      return;
    }

    this.store.addPatch(sourceId, targetId, 0.45);
    const created = (this.store.getState().patches || []).find(
      (p) => p.source === sourceId && p.target === targetId
    );
    if (created) {
      this._selectedPatchId = created.id;
    }
    const srcLabel = MOD_SOURCES.find((s) => s.id === sourceId)?.label || sourceId;
    const tgtLabel = MOD_TARGETS.find((t) => t.id === targetId)?.label || targetId;
    this._updateInspector();
    showToast(`Patched ${srcLabel} → ${tgtLabel}`, 'success', 2000);
  }

  _onPointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const { x, y } = this._clientToCanvas(e.clientX, e.clientY);
    const hitNode = this._hitTestNode(x, y);

    if (hitNode) {
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this._drag = {
        pointerId: e.pointerId,
        fromKind: hitNode.kind,
        fromId: hitNode.id,
        startX: x,
        startY: y,
        curX: x,
        curY: y,
        moved: false,
        snapId: null,
      };
      return;
    }

    const hitCableId = this._hitTestCable(x, y);
    if (hitCableId) {
      this._selectedPatchId = hitCableId;
      this._armedSourceId = null;
      this._armedTargetId = null;
      this._updateInspector();
      this._updateHint();
      return;
    }

    // Clicked empty background
    this._selectedPatchId = null;
    this._armedSourceId = null;
    this._armedTargetId = null;
    this._updateInspector();
    this._updateHint();
  }

  _onPointerMove(e) {
    const { x, y } = this._clientToCanvas(e.clientX, e.clientY);

    if (this._drag && this._drag.pointerId === e.pointerId) {
      e.preventDefault();
      this._drag.curX = x;
      this._drag.curY = y;
      if (Math.hypot(x - this._drag.startX, y - this._drag.startY) > 7) {
        this._drag.moved = true;
      }
      const opposite = this._drag.fromKind === 'source' ? 'target' : 'source';
      this._drag.snapId = this._findSnapNode(x, y, opposite);
      return;
    }

    const node = this._hitTestNode(x, y);
    this._hoverNode = node ? { kind: node.kind, id: node.id } : null;
    this._hoverPatchId = node ? null : this._hitTestCable(x, y);
    this.canvas.style.cursor = node || this._hoverPatchId ? 'pointer' : 'default';
  }

  _onPointerUp(e) {
    if (!this._drag || this._drag.pointerId !== e.pointerId) return;
    const drag = this._drag;
    this._drag = null;

    try {
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (drag.moved) {
      const opposite = drag.fromKind === 'source' ? 'target' : 'source';
      const snap = drag.snapId || this._findSnapNode(drag.curX, drag.curY, opposite);
      if (snap) {
        if (drag.fromKind === 'source') this._connectPair(drag.fromId, snap);
        else this._connectPair(snap, drag.fromId);
        this._armedSourceId = null;
        this._armedTargetId = null;
        this._updateHint();
      }
      return;
    }

    // Tap-to-patch workflow (effortless on mobile touch screens!)
    if (drag.fromKind === 'source') {
      if (this._armedTargetId) {
        this._connectPair(drag.fromId, this._armedTargetId);
        this._armedTargetId = null;
        this._armedSourceId = null;
      } else {
        this._armedSourceId = this._armedSourceId === drag.fromId ? null : drag.fromId;
        this._armedTargetId = null;
      }
    } else {
      if (this._armedSourceId) {
        this._connectPair(this._armedSourceId, drag.fromId);
        this._armedSourceId = null;
        this._armedTargetId = null;
      } else {
        this._armedTargetId = this._armedTargetId === drag.fromId ? null : drag.fromId;
        this._armedSourceId = null;
      }
    }
    this._updateHint();
  }

  _onPointerCancel(e) {
    if (this._drag && this._drag.pointerId === e.pointerId) {
      this._drag = null;
    }
  }

  _onDoubleClick(e) {
    const { x, y } = this._clientToCanvas(e.clientX, e.clientY);
    const hitCableId = this._hitTestCable(x, y);
    if (hitCableId) {
      this.store.removePatch(hitCableId);
      if (this._selectedPatchId === hitCableId) this._selectedPatchId = null;
      this._updateInspector();
      showToast('Patch cable removed', 'info', 1600);
    }
  }

  _updateHint() {
    if (!this.hintEl) return;
    if (this._armedSourceId) {
      const src = MOD_SOURCES.find((s) => s.id === this._armedSourceId);
      this.hintEl.textContent = `Armed: ${src?.label || this._armedSourceId} — tap any target on the right to connect`;
    } else if (this._armedTargetId) {
      const tgt = MOD_TARGETS.find((t) => t.id === this._armedTargetId);
      this.hintEl.textContent = `Armed: ${tgt?.label || this._armedTargetId} — tap any source on the left to connect`;
    } else {
      this.hintEl.textContent =
        'Drag or tap Source → Target to patch • Click a cable to tune depth or remove';
    }
  }

  _updateInspector() {
    if (!this.inspectorEl) return;
    const patches = this.store.getState().patches || [];
    const patch = patches.find((p) => p.id === this._selectedPatchId);

    if (!patch) {
      this._selectedPatchId = null;
      this._inspectorBoundId = null;
      this.inspectorEl.classList.remove('active', 'has-selection');
      this.inspectorEl.innerHTML =
        '<span class="inspector-empty">Select any patch cable to adjust bipolar depth (-100% to +100%) or delete</span>';
      return;
    }

    this.inspectorEl.classList.add('active', 'has-selection');

    const src = MOD_SOURCES.find((s) => s.id === patch.source);
    const tgt = MOD_TARGETS.find((t) => t.id === patch.target);

    if (this._inspectorBoundId === patch.id) {
      const slider = this.inspectorEl.querySelector('input[type="range"]');
      const readout = this.inspectorEl.querySelector('.inspector-depth-val');
      if (slider && document.activeElement !== slider) {
        slider.value = String(patch.depth);
      }
      if (readout) {
        readout.textContent = `${patch.depth >= 0 ? '+' : ''}${Math.round(patch.depth * 100)}%`;
      }
      return;
    }

    this._inspectorBoundId = patch.id;
    this.inspectorEl.innerHTML = '';

    const route = document.createElement('div');
    route.className = 'inspector-route';
    route.innerHTML = `<span class="route-dot" style="background:${src?.color || '#22d3ee'}"></span>
      <strong>${src?.label || patch.source}</strong>
      <span class="route-arrow">→</span>
      <span class="route-dot" style="background:${tgt?.color || '#a855f7'}"></span>
      <strong>${tgt?.label || patch.target}</strong>`;

    const controls = document.createElement('div');
    controls.className = 'inspector-controls';

    const depthLabel = document.createElement('span');
    depthLabel.className = 'inspector-depth-label';
    depthLabel.textContent = 'Depth';

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '-1';
    slider.max = '1';
    slider.step = '0.01';
    slider.value = String(patch.depth);
    slider.className = 'inspector-slider';
    slider.setAttribute('aria-label', 'Modulation cable depth');

    const readout = document.createElement('span');
    readout.className = 'inspector-depth-val';
    readout.textContent = `${patch.depth >= 0 ? '+' : ''}${Math.round(patch.depth * 100)}%`;

    slider.addEventListener('input', () => {
      const val = Number(slider.value);
      readout.textContent = `${val >= 0 ? '+' : ''}${Math.round(val * 100)}%`;
      this.store.updatePatch(patch.id, val, { recordHistory: false });
    });
    slider.addEventListener('change', () => {
      const val = Number(slider.value);
      this.store.updatePatch(patch.id, val, { recordHistory: true });
    });

    const invertBtn = document.createElement('button');
    invertBtn.type = 'button';
    invertBtn.className = 'pill-btn pill-btn-sm';
    invertBtn.textContent = 'Invert ±';
    invertBtn.addEventListener('click', () => {
      const cur = (this.store.getState().patches || []).find((p) => p.id === patch.id);
      if (!cur) return;
      const inverted = Number((-cur.depth).toFixed(2));
      this.store.updatePatch(patch.id, inverted, { recordHistory: true });
      slider.value = String(inverted);
      readout.textContent = `${inverted >= 0 ? '+' : ''}${Math.round(inverted * 100)}%`;
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'pill-btn pill-btn-sm pill-btn-danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => {
      this.store.removePatch(patch.id);
      this._selectedPatchId = null;
      this._updateInspector();
      showToast('Patch cable removed', 'info', 1600);
    });

    controls.appendChild(depthLabel);
    controls.appendChild(slider);
    controls.appendChild(readout);
    controls.appendChild(invertBtn);
    controls.appendChild(delBtn);

    this.inspectorEl.appendChild(route);
    this.inspectorEl.appendChild(controls);
  }

  render(state, modulation) {
    if (!this._open || !this.ctx || !this.canvas) return;

    const now = performance.now();
    const dt = clamp((now - this._lastFrameTime) / 1000, 0.001, 0.08);
    this._lastFrameTime = now;

    // Ensure layout matches current container if resized
    if (this._sourceRects.size === 0) this.resize();

    const ctx = this.ctx;
    const w = this._width;
    const h = this._height;
    const tc = this._themeColors;
    const compact = w < 560;

    const patches = state?.patches || [];
    const sourceValues = modulation?.getSourceValues?.() || {};

    // Keep inspector synced if selected patch vanished (e.g. preset switch / undo)
    if (this._selectedPatchId && !patches.some((p) => p.id === this._selectedPatchId)) {
      this._updateInspector();
    }

    // Count connections per source/target for active port rings
    const srcCounts = new Map();
    const tgtCounts = new Map();
    for (const p of patches) {
      srcCounts.set(p.source, (srcCounts.get(p.source) || 0) + 1);
      tgtCounts.set(p.target, (tgtCounts.get(p.target) || 0) + 1);
    }

    ctx.save();
    ctx.scale(this._dpr, this._dpr);

    // Clear & tech backdrop
    ctx.fillStyle = tc.bg;
    ctx.fillRect(0, 0, w, h);

    // Dot-matrix background grid
    ctx.fillStyle = tc.gridDot;
    const gridStep = compact ? 20 : 24;
    for (let gx = gridStep; gx < w; gx += gridStep) {
      for (let gy = gridStep; gy < h; gy += gridStep) {
        ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
      }
    }

    // Column headers
    ctx.font = `700 ${compact ? 9 : 10}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = tc.muted;
    ctx.textBaseline = 'middle';
    const firstSrc = this._sourceRects.values().next().value;
    const firstTgt = this._targetRects.values().next().value;
    if (firstSrc) {
      ctx.textAlign = 'left';
      ctx.fillText(`SOURCES (${MOD_SOURCES.length})`, firstSrc.x, 14);
    }
    if (firstTgt) {
      ctx.textAlign = 'right';
      ctx.fillText(`TARGETS (${MOD_TARGETS.length})`, firstTgt.x + firstTgt.w, 14);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = tc.muted;
    ctx.globalAlpha = 0.65;
    ctx.fillText(`${patches.length} ACTIVE CABLES`, w * 0.5, 14);
    ctx.globalAlpha = 1;

    // 1. Draw patch cables + animated energy droplets
    this._cableGeoms.length = 0;
    for (const patch of patches) {
      const srcNode = this._sourceRects.get(patch.source);
      const tgtNode = this._targetRects.get(patch.target);
      if (!srcNode || !tgtNode) continue;

      const bezier = this._getCableBezier(srcNode, tgtNode);
      this._cableGeoms.push({ patch, bezier });

      const activity = modulation?.getCableActivity?.(patch.id) ?? 0;
      const absAct = Math.abs(activity);
      const absDepth = Math.abs(patch.depth);
      const isSelected = patch.id === this._selectedPatchId;
      const isHovered = patch.id === this._hoverPatchId;
      const isNegative = patch.depth < 0;

      const srcColor = srcNode.item.color || tc.accent;
      const tgtColor = isNegative ? tc.negColor : tgtNode.item.color || tc.accent2;

      const grad = ctx.createLinearGradient(bezier.x0, bezier.y0, bezier.x3, bezier.y3);
      grad.addColorStop(0, srcColor);
      grad.addColorStop(1, tgtColor);

      // Outer luminous halo
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(bezier.x0, bezier.y0);
      ctx.bezierCurveTo(bezier.x1, bezier.y1, bezier.x2, bezier.y2, bezier.x3, bezier.y3);
      ctx.strokeStyle = grad;
      ctx.lineWidth = isSelected ? 10 : 5 + absAct * 5;
      ctx.globalAlpha = isSelected ? 0.34 : isHovered ? 0.28 : 0.14 + absAct * 0.24;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Core cable wire
      ctx.beginPath();
      ctx.moveTo(bezier.x0, bezier.y0);
      ctx.bezierCurveTo(bezier.x1, bezier.y1, bezier.x2, bezier.y2, bezier.x3, bezier.y3);
      ctx.strokeStyle = isSelected ? '#ffffff' : grad;
      ctx.lineWidth = isSelected ? 3.2 : 1.7 + absDepth * 1.4;
      ctx.globalAlpha = isSelected ? 0.98 : isHovered ? 0.95 : 0.68 + absAct * 0.3;
      if (isNegative) ctx.setLineDash([7, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Animated energy droplets flowing along cable
      const prevPhase = this._cablePhases.get(patch.id) || 0;
      const flowSpeed = 0.22 + absAct * 1.45;
      const nextPhase = (prevPhase + dt * flowSpeed * (activity < 0 ? -1 : 1) + 10) % 1;
      this._cablePhases.set(patch.id, nextPhase);

      const dropletCount = 3;
      for (let d = 0; d < dropletCount; d++) {
        const t = (nextPhase + d / dropletCount) % 1;
        const pt = cubicPoint(
          bezier.x0,
          bezier.y0,
          bezier.x1,
          bezier.y1,
          bezier.x2,
          bezier.y2,
          bezier.x3,
          bezier.y3,
          t
        );
        const dropRadius = 2.2 + absAct * 2.8 + (isSelected ? 0.8 : 0);

        const glow = ctx.createRadialGradient(pt.x, pt.y, 0.5, pt.x, pt.y, dropRadius * 2.8);
        glow.addColorStop(0, '#ffffff');
        glow.addColorStop(0.45, isNegative ? tc.negColor : srcColor);
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, dropRadius * 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Midpoint depth badge for selected or hovered cable
      if (isSelected || isHovered) {
        const mid = cubicPoint(
          bezier.x0,
          bezier.y0,
          bezier.x1,
          bezier.y1,
          bezier.x2,
          bezier.y2,
          bezier.x3,
          bezier.y3,
          0.5
        );
        const badgeText = `${patch.depth >= 0 ? '+' : ''}${Math.round(patch.depth * 100)}%`;
        ctx.save();
        drawRoundedRect(ctx, mid.x - 22, mid.y - 10, 44, 20, 10);
        ctx.fillStyle = tc.isLight ? 'rgba(15, 23, 42, 0.92)' : 'rgba(6, 10, 20, 0.94)';
        ctx.fill();
        ctx.strokeStyle = isNegative ? tc.negColor : tc.accent;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, mid.x, mid.y + 0.5);
        ctx.restore();
      }
    }

    // 2. Draw live rubber-band drag cable
    if (this._drag && this._drag.moved) {
      const fromMap = this._drag.fromKind === 'source' ? this._sourceRects : this._targetRects;
      const toMap = this._drag.fromKind === 'source' ? this._targetRects : this._sourceRects;
      const startNode = fromMap.get(this._drag.fromId);
      if (startNode) {
        const snapNode = this._drag.snapId ? toMap.get(this._drag.snapId) : null;
        const endX = snapNode ? snapNode.portX : this._drag.curX;
        const endY = snapNode ? snapNode.portY : this._drag.curY;
        const x0 = this._drag.fromKind === 'source' ? startNode.portX : endX;
        const y0 = this._drag.fromKind === 'source' ? startNode.portY : endY;
        const x3 = this._drag.fromKind === 'source' ? endX : startNode.portX;
        const y3 = this._drag.fromKind === 'source' ? endY : startNode.portY;
        const cp = Math.max(40, Math.abs(x3 - x0) * 0.45);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x0 + cp, y0, x3 - cp, y3, x3, y3);
        ctx.strokeStyle = snapNode ? '#ffffff' : tc.accent;
        ctx.lineWidth = snapNode ? 3 : 2.2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // 3. Draw Source Nodes (left column)
    const pulseWave = 0.5 + 0.5 * Math.sin(now * 0.008);
    for (const node of this._sourceRects.values()) {
      const rawVal = sourceValues[node.id] ?? 0;
      const normVal = clamp(Math.abs(rawVal), 0, 1);
      const isArmed = this._armedSourceId === node.id;
      const isHover = this._hoverNode?.kind === 'source' && this._hoverNode.id === node.id;
      const isSnap = this._drag?.fromKind === 'target' && this._drag.snapId === node.id;
      const connCount = srcCounts.get(node.id) || 0;
      const col = node.item.color || tc.accent;

      ctx.save();
      drawRoundedRect(ctx, node.x, node.y, node.w, node.h, 7);
      ctx.fillStyle = tc.nodeBg;
      ctx.fill();
      ctx.lineWidth = isArmed || isSnap ? 2 : isHover ? 1.5 : 1;
      ctx.strokeStyle = isArmed || isSnap ? col : isHover ? col : tc.nodeBorder;
      ctx.stroke();

      // Left accent bar
      drawRoundedRect(ctx, node.x, node.y, 4, node.h, 3);
      ctx.fillStyle = col;
      ctx.fill();

      // Live pulsing level meter fill bar along bottom of node
      const meterW = (node.w - 18) * normVal;
      if (meterW > 0.5) {
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.22 + normVal * 0.35;
        ctx.fillRect(node.x + 7, node.y + node.h - 4.5, meterW, 2.5);
        ctx.globalAlpha = 1;
      }

      // Label
      ctx.font = `600 ${compact ? 10 : 11}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = tc.text;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const maxTextW = node.w - 22;
      ctx.fillText(node.item.label, node.x + 10, node.y + node.h * 0.48, maxTextW);

      // Output jack port on right edge
      const jackR = compact ? 5 : 5.5;
      if (isArmed || isSnap) {
        ctx.beginPath();
        ctx.arc(node.portX, node.portY, jackR + 3 + pulseWave * 3, 0, Math.PI * 2);
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.beginPath();
      ctx.arc(node.portX, node.portY, jackR, 0, Math.PI * 2);
      ctx.fillStyle = connCount > 0 || isArmed ? col : tc.bg;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = col;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Draw Target Nodes (right column)
    for (const node of this._targetRects.values()) {
      const isArmed = this._armedTargetId === node.id;
      const isHover = this._hoverNode?.kind === 'target' && this._hoverNode.id === node.id;
      const isSnap = this._drag?.fromKind === 'source' && this._drag.snapId === node.id;
      const connCount = tgtCounts.get(node.id) || 0;
      const col = node.item.color || tc.accent2;

      ctx.save();
      drawRoundedRect(ctx, node.x, node.y, node.w, node.h, 6);
      ctx.fillStyle = tc.nodeBg;
      ctx.fill();
      ctx.lineWidth = isArmed || isSnap ? 2 : isHover || connCount > 0 ? 1.4 : 1;
      ctx.strokeStyle = isArmed || isSnap || isHover ? col : connCount > 0 ? col : tc.nodeBorder;
      ctx.stroke();

      // Right accent strip
      drawRoundedRect(ctx, node.x + node.w - 4, node.y, 4, node.h, 3);
      ctx.fillStyle = col;
      ctx.globalAlpha = connCount > 0 ? 0.95 : 0.45;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Label
      ctx.font = `600 ${compact ? 9.5 : 10.5}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = tc.text;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(node.item.label, node.x + 12, node.y + node.h * 0.5, node.w - 22);

      // Input jack port on left edge with active connection ring
      const jackR = compact ? 4.5 : 5;
      if (connCount > 0 || isArmed || isSnap) {
        ctx.beginPath();
        ctx.arc(
          node.portX,
          node.portY,
          jackR + (isArmed || isSnap ? 3 + pulseWave * 3 : 3),
          0,
          Math.PI * 2
        );
        ctx.strokeStyle = col;
        ctx.globalAlpha = isArmed || isSnap ? 0.85 : 0.45;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.beginPath();
      ctx.arc(node.portX, node.portY, jackR, 0, Math.PI * 2);
      ctx.fillStyle = connCount > 0 || isArmed ? col : tc.bg;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = col;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  dispose() {
    if (this._ro) this._ro.disconnect();
  }
}
