/**
 * AETHER — Main Application Entrypoint
 * Bootstraps store, modulation router, modular synth, Euclidean sequencer,
 * WebGL2 MasterRenderer, HUD visualizers, Patchbay, PanelsController,
 * multi-touch canvas pointer manager, global keyboard shortcuts, and unified RAF loop.
 */

import { createStore } from './core/state.js';
import { ModulationMatrix } from './core/modulation.js';
import { SynthEngine } from './audio/synth-engine.js';
import { EuclideanSequencer } from './audio/sequencer.js';
import { MasterRenderer } from './gpu/renderer.js';
import { HudVisualizers } from './ui/hud-visualizers.js';
import { PatchbayUI } from './ui/patchbay.js';
import { PanelsController } from './ui/panels.js';
import { showToast } from './ui/controls.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function bootAether() {
  const canvas = document.getElementById('aether-canvas');
  if (!canvas) {
    console.error('[AETHER] Missing #aether-canvas element.');
    return;
  }

  // 1. Core State + URL Hash Hydration
  const store = createStore();
  try {
    store.loadFromHash();
  } catch (err) {
    console.warn('[AETHER] Failed to load URL hash state:', err);
  }

  // 2. Modulation, Audio Synth, WebGL2 MasterRenderer
  const modulation = new ModulationMatrix();
  const synth = new SynthEngine();
  const renderer = new MasterRenderer(canvas, store);

  // Real-time feedback signals into ModulationMatrix
  const inputSignals = {
    pointerX: 0.5,
    pointerY: 0.5,
    pointerSpeed: 0,
    simEnergy: 0,
    seqGate: 0,
  };

  // 3. Euclidean Polyrhythm Sequencer wired directly to GPU beat impulses + Modulation seqGate
  const sequencer = new EuclideanSequencer(synth, store, (beatInfo) => {
    const intensity = clamp(beatInfo?.intensity ?? 0.8, 0.1, 1.5);
    inputSignals.seqGate = Math.max(inputSignals.seqGate, Math.min(1, intensity));
    renderer.triggerBeatImpulse(beatInfo);
  });

  // 4. Visualizers, Patchbay & Panels Controller
  let panels = null;

  const visualizers = new HudVisualizers({
    onSelectTrack: (trackIdx) => {
      panels?.selectTrack(trackIdx);
    },
  });

  const patchbay = new PatchbayUI(store, modulation, {
    onToggle: () => {
      panels?.sync(store.getState());
    },
  });

  panels = new PanelsController({
    store,
    synth,
    sequencer,
    renderer,
    visualizers,
    patchbay,
  });

  // 5. Subscribe UI & Visualizers to Store changes
  let lastTheme = store.getState().theme;
  let lastEngine = store.getState().engine;

  store.subscribe((state) => {
    panels.sync(state);

    if (state.theme !== lastTheme) {
      lastTheme = state.theme;
      requestAnimationFrame(() => {
        visualizers.refreshThemeColors();
        patchbay.refreshThemeColors();
      });
    }

    if (state.engine !== lastEngine) {
      lastEngine = state.engine;
      // Keep audio sequencer / pointer state clean across engine transitions
    }
  });

  // 6. Multi-Touch Canvas Pointer Manager (up to 5 simultaneous fingers)
  const MAX_POINTERS = 5;
  const activePointers = new Map(); // pointerId -> { x, y, lastX, lastY, downTime }
  let prevPinchDist = null;
  let prevPinchMid = null;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let lastTouchNoteTime = 0;

  function clientToNorm(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || window.innerWidth || 1;
    const h = rect.height || window.innerHeight || 1;
    return {
      x: clamp((clientX - rect.left) / w, 0, 1),
      y: clamp((clientY - rect.top) / h, 0, 1),
    };
  }

  function maybeTriggerPointerNote(nx, ny, speedNorm) {
    const state = store.getState();
    if (!state.audio.enabled || !state.audio.touchPlay) return;
    const now = performance.now();
    const minInterval = clamp(150 - speedNorm * 85, 65, 160);
    if (now - lastTouchNoteTime < minInterval) return;
    if (speedNorm < 0.04) return;
    lastTouchNoteTime = now;
    const velocity = clamp(0.28 + speedNorm * 0.62, 0.25, 0.95);
    synth.triggerPointerNote(nx, ny, velocity, state.audio);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activePointers.size >= MAX_POINTERS) return;
    e.preventDefault();

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    const pos = clientToNorm(e.clientX, e.clientY);
    const now = performance.now();

    activePointers.set(e.pointerId, {
      x: pos.x,
      y: pos.y,
      lastX: pos.x,
      lastY: pos.y,
      startX: pos.x,
      startY: pos.y,
      downTime: now,
    });

    inputSignals.pointerX = pos.x;
    inputSignals.pointerY = pos.y;
    inputSignals.pointerSpeed = Math.min(1, inputSignals.pointerSpeed + 0.35);

    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      prevPinchMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
    }

    const state = store.getState();
    renderer.handlePointerInput(pos.x, pos.y, 0.004, -0.004, e.pointerId, true, {
      isStart: true,
      paintObstacles: Boolean(state.sim.fluidPaintObstacles),
    });

    if (state.audio.enabled && state.audio.touchPlay) {
      synth.triggerPointerNote(pos.x, pos.y, 0.62, state.audio);
      lastTouchNoteTime = now;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const pos = clientToNorm(e.clientX, e.clientY);
    const ptr = activePointers.get(e.pointerId);

    if (!ptr) {
      // Passive mouse hover gently updates pointer modulation source without splatting
      if (e.pointerType === 'mouse') {
        inputSignals.pointerX = pos.x;
        inputSignals.pointerY = pos.y;
      }
      return;
    }

    e.preventDefault();
    const dx = pos.x - ptr.x;
    const dy = pos.y - ptr.y;
    ptr.lastX = ptr.x;
    ptr.lastY = ptr.y;
    ptr.x = pos.x;
    ptr.y = pos.y;

    const moveDist = Math.hypot(dx, dy);
    const speedNorm = clamp(moveDist * 28, 0, 1);
    inputSignals.pointerX = pos.x;
    inputSignals.pointerY = pos.y;
    inputSignals.pointerSpeed = Math.min(1, inputSignals.pointerSpeed * 0.7 + speedNorm * 0.6);

    const state = store.getState();

    // Two-finger gesture handling
    if (activePointers.size === 2) {
      const entries = Array.from(activePointers.entries());
      const [idA, pA] = entries[0];
      const [idB, pB] = entries[1];
      const dist = Math.hypot(pB.x - pA.x, pB.y - pA.y);
      const mid = { x: (pA.x + pB.x) * 0.5, y: (pA.y + pB.y) * 0.5 };

      if (state.engine === 'raymarch') {
        if (prevPinchDist !== null) {
          const pinchDelta = (prevPinchDist - dist) * 5.5;
          if (Math.abs(pinchDelta) > 0.001) {
            renderer.handleZoom(pinchDelta);
          }
        }
        if (prevPinchMid !== null) {
          const mdx = mid.x - prevPinchMid.x;
          const mdy = mid.y - prevPinchMid.y;
          renderer.handlePointerInput(mid.x, mid.y, mdx, mdy, idA, true, {});
        }
      } else {
        // Dual counter-swirling emitters in 2D physics engines
        const rx = pB.x - pA.x;
        const ry = pB.y - pA.y;
        const swirlScale = 0.03;
        renderer.handlePointerInput(
          pA.x,
          pA.y,
          dx - ry * swirlScale,
          dy + rx * swirlScale,
          idA,
          true,
          { paintObstacles: Boolean(state.sim.fluidPaintObstacles) }
        );
        renderer.handlePointerInput(
          pB.x,
          pB.y,
          dx + ry * swirlScale,
          dy - rx * swirlScale,
          idB,
          true,
          { paintObstacles: Boolean(state.sim.fluidPaintObstacles) }
        );
      }

      prevPinchDist = dist;
      prevPinchMid = mid;
      maybeTriggerPointerNote(mid.x, mid.y, speedNorm);
      return;
    }

    // Single-pointer or 3..5-finger multi-touch emitter
    renderer.handlePointerInput(pos.x, pos.y, dx, dy, e.pointerId, true, {
      paintObstacles: Boolean(state.sim.fluidPaintObstacles),
    });
    maybeTriggerPointerNote(pos.x, pos.y, speedNorm);
  });

  function handlePointerRelease(e) {
    const ptr = activePointers.get(e.pointerId);
    if (!ptr) return;

    const pos = clientToNorm(e.clientX, e.clientY);
    const travel = Math.hypot(pos.x - ptr.startX, pos.y - ptr.startY);
    const elapsed = performance.now() - ptr.downTime;

    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) {
      prevPinchDist = null;
      prevPinchMid = null;
    }

    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    // Notify engine of release (clears live pointer attractor in ParticleEngine)
    renderer.handlePointerInput(pos.x, pos.y, 0, 0, e.pointerId, false, {});

    // Detect clean double-tap (works on both mouse and touch)
    if (travel < 0.035 && elapsed < 280) {
      const now = performance.now();
      const tapDist = Math.hypot(pos.x - lastTapX, pos.y - lastTapY);
      if (now - lastTapTime < 340 && tapDist < 0.07) {
        lastTapTime = 0;
        renderer.handleDoubleTap(pos.x, pos.y);
      } else {
        lastTapTime = now;
        lastTapX = pos.x;
        lastTapY = pos.y;
      }
    }
  }

  canvas.addEventListener('pointerup', handlePointerRelease);
  canvas.addEventListener('pointercancel', handlePointerRelease);

  // Mouse wheel: zoom in 3D Raymarch, adjust brush/gravity radius in 2D engines
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const state = store.getState();
      const sign = Math.sign(e.deltaY);
      if (state.engine === 'raymarch') {
        renderer.handleZoom(sign * 0.25);
      } else if (state.engine === 'fluid') {
        const next = clamp((state.sim.fluidSplatRadius ?? 0.28) - sign * 0.03, 0.06, 0.8);
        store.set('sim.fluidSplatRadius', Number(next.toFixed(2)), { recordHistory: false });
      } else if (state.engine === 'rd') {
        const next = clamp((state.sim.rdBrush ?? 0.045) - sign * 0.006, 0.01, 0.14);
        store.set('sim.rdBrush', Number(next.toFixed(3)), { recordHistory: false });
      } else if (state.engine === 'particles') {
        const next = clamp((state.sim.particleGravity ?? 1.15) - sign * 0.1, 0, 3.0);
        store.set('sim.particleGravity', Number(next.toFixed(2)), { recordHistory: false });
      }
    },
    { passive: false }
  );

  // 7. Global Keyboard Shortcuts + QWERTY Harmonic Synth Playing
  const ENGINE_KEYS = { '1': 'fluid', '2': 'rd', '3': 'particles', '4': 'raymarch' };

  window.addEventListener('keydown', (e) => {
    const key = e.key;

    // Escape always closes active overlays / Zen mode
    if (key === 'Escape') {
      if (panels.isPresetsOpen()) {
        panels.closePresets();
        e.preventDefault();
      } else if (patchbay.isOpen()) {
        patchbay.close();
        e.preventDefault();
      } else if (store.getState().zenMode) {
        store.set('zenMode', false, { recordHistory: false });
        e.preventDefault();
      } else if (panels.isMobileSheetOpen()) {
        panels.closeMobileSheet();
        e.preventDefault();
      }
      return;
    }

    if (isEditableElement(e.target)) return;

    // Undo / Redo
    if (e.ctrlKey || e.metaKey) {
      const lower = key.toLowerCase();
      if (lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          if (store.canRedo()) {
            store.redo();
            showToast('Redo', 'info', 1000);
          }
        } else if (store.canUndo()) {
          store.undo();
          showToast('Undo', 'info', 1000);
        }
      } else if (lower === 'y') {
        e.preventDefault();
        if (store.canRedo()) {
          store.redo();
          showToast('Redo', 'info', 1000);
        }
      }
      return;
    }

    if (e.altKey) return;

    // 1-4 Engine Switching
    if (ENGINE_KEYS[key]) {
      e.preventDefault();
      store.set('engine', ENGINE_KEYS[key], { recordHistory: true });
      return;
    }

    // Space: Toggle audio + sequencer playback
    if (key === ' ' || e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) panels.togglePlayback();
      return;
    }

    const lower = key.toLowerCase();

    // H: Toggle Zen Mode
    if (lower === 'h') {
      e.preventDefault();
      if (!e.repeat) {
        const zen = Boolean(store.getState().zenMode);
        store.set('zenMode', !zen, { recordHistory: false });
      }
      return;
    }

    // P: Toggle Patchbay
    if (lower === 'p') {
      e.preventDefault();
      if (!e.repeat) patchbay.toggle();
      return;
    }

    // C: Clear & Re-seed active engine
    if (lower === 'c') {
      e.preventDefault();
      if (!e.repeat) {
        renderer.clearActiveEngine();
        renderer.seedActiveEngine();
        showToast('Simulation re-seeded', 'info', 1400);
      }
      return;
    }

    // Forward remaining keys to QWERTY harmonic synth pads
    if (panels.handleKeyDown(e)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', (e) => {
    panels.handleKeyUp(e);
  });

  window.addEventListener('blur', () => {
    panels.releaseAllKeys();
    activePointers.clear();
  });

  // 8. Window Resize & Hash Navigation
  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      renderer.resize();
      visualizers.resize();
      if (patchbay.isOpen()) patchbay.resize();
    });
  });

  window.addEventListener('hashchange', () => {
    try {
      if (store.loadFromHash()) {
        renderer.seedActiveEngine();
        showToast('Loaded shared preset from URL', 'success', 1800);
      }
    } catch {
      // Ignore malformed hashes
    }
  });

  // 9. Unified Animation Loop
  let rafId = 0;
  let lastNow = performance.now();
  let elapsed = 0;

  function frame(now) {
    rafId = requestAnimationFrame(frame);

    const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
    lastNow = now;
    elapsed += dt;

    // Smooth decay of transient pointer speed & sequencer gate signals
    inputSignals.pointerSpeed *= Math.exp(-dt * 5.5);
    inputSignals.seqGate *= Math.exp(-dt * 7.5);

    // Step Euclidean ring beat-flash visuals
    sequencer.updateVisualPulses(dt);

    const state = store.getState();
    const bands = synth.getBands();

    // Update Modulation Matrix with live sensors + audio bands + LFOs
    modulation.update(dt, elapsed, state, {
      pointerX: inputSignals.pointerX,
      pointerY: inputSignals.pointerY,
      pointerSpeed: inputSignals.pointerSpeed,
      simEnergy: inputSignals.simEnergy,
      fftBass: bands.bass,
      fftMid: bands.mid,
      fftHigh: bands.high,
      seqGate: inputSignals.seqGate,
    });

    const modValues = modulation.getAllModulated(state);

    // Apply live modulated synth parameters
    synth.applyParams(state.audio, modValues);

    // Render GPU simulation + HDR post-processing pipeline
    const renderStats = renderer.renderFrame(dt, elapsed, state, modValues);
    if (renderStats && Number.isFinite(renderStats.simEnergy)) {
      inputSignals.simEnergy = renderStats.simEnergy;
    }

    // Render HUD Oscilloscope, 64-Band FFT, Circular Euclidean Sequencer, FPS Sparkline
    visualizers.render({
      dt,
      time: elapsed,
      state,
      synth,
      sequencer,
      renderStats,
      selectedTrack: panels.getSelectedTrack(),
    });

    // Render Modular Node-Graph Patchbay when open
    if (patchbay.isOpen()) {
      patchbay.render(state, modulation);
    }
  }

  rafId = requestAnimationFrame(frame);

  // 10. Expose clean runtime handle for inspection & verification
  window.__AETHER__ = {
    store,
    renderer,
    synth,
    sequencer,
    modulation,
    panels,
    patchbay,
    visualizers,
    stop() {
      cancelAnimationFrame(rafId);
    },
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootAether, { once: true });
} else {
  bootAether();
}
