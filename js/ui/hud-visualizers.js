/**
 * AETHER — Zero-Layout-Thrash HiDPI HUD Visualizers
 * Drives:
 *  - Oscilloscope (#scope-canvas) with zero-crossing rising-edge trigger stabilization
 *  - 64-Band Logarithmic FFT Spectrum (#fft-canvas) with falling peak-hold caps
 *  - Circular 4-Ring Geometric Euclidean Polyrhythm visualizer (.euclid-canvas) with click/tap ring selection
 *  - FPS Sparkline (#fps-sparkline) + Telemetry readouts (#fps-readout, #engine-stat-readout, #gpu-badge)
 */

import { euclideanPattern } from '../audio/sequencer.js';

const TRACK_COLORS = ['#22d3ee', '#a855f7', '#34d399', '#f59e0b'];
const RING_RADII_FACTORS = [0.28, 0.46, 0.64, 0.82];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export class HudVisualizers {
  constructor({ onSelectTrack } = {}) {
    this.onSelectTrack = onSelectTrack;

    this.scopeCanvas = document.getElementById('scope-canvas');
    this.fftCanvas = document.getElementById('fft-canvas');
    this.fpsCanvas = document.getElementById('fps-sparkline');
    this.fpsReadout = document.getElementById('fps-readout');
    this.statReadout = document.getElementById('engine-stat-readout');
    this.gpuBadge = document.getElementById('gpu-badge');

    this.euclidCanvas = null;
    this.euclidCtx = null;
    this.selectedTrack = 0;

    this.scopeCtx = this.scopeCanvas ? this.scopeCanvas.getContext('2d') : null;
    this.fftCtx = this.fftCanvas ? this.fftCanvas.getContext('2d') : null;
    this.fpsCtx = this.fpsCanvas ? this.fpsCanvas.getContext('2d') : null;

    // Cached sizes to avoid layout reads every frame
    this._sizes = new WeakMap();
    this._ro = null;

    // FFT peak-hold state (64 bars)
    this._fftBars = new Float32Array(64);
    this._fftPeaks = new Float32Array(64);
    this._fftPeakVel = new Float32Array(64);

    // FPS sparkline ring buffer
    this._fpsHistory = new Float32Array(60);
    this._fpsHistory.fill(60);
    this._fpsIdx = 0;
    this._lastTelemetryDomUpdate = 0;
    this._lastGpuLabel = '';

    // Cached Euclidean patterns so we don't recompute Bjorklund every frame
    this._patternCache = ['', '', '', ''];
    this._patternData = [[], [], [], []];

    this._themeColors = this._readThemeColors();
    this._setupResizeObserver();
    this.resize();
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
      bg: isLight ? 'rgba(226, 232, 242, 0.85)' : 'rgba(5, 8, 15, 0.72)',
      grid: isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(148, 184, 255, 0.14)',
    };
  }

  refreshThemeColors() {
    this._themeColors = this._readThemeColors();
  }

  _setupResizeObserver() {
    if (typeof ResizeObserver === 'undefined') return;
    this._ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target;
        if (el instanceof HTMLCanvasElement) {
          this._syncCanvasBacking(el, entry.contentRect.width, entry.contentRect.height);
        }
      }
    });
    if (this.scopeCanvas) this._ro.observe(this.scopeCanvas);
    if (this.fftCanvas) this._ro.observe(this.fftCanvas);
    if (this.fpsCanvas) this._ro.observe(this.fpsCanvas);
  }

  _syncCanvasBacking(canvas, cssW, cssH) {
    if (!canvas) return null;
    const w = Math.max(1, Math.round(cssW || canvas.clientWidth || canvas.width || 120));
    const h = Math.max(1, Math.round(cssH || canvas.clientHeight || canvas.height || 56));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const info = { w, h, dpr };
    this._sizes.set(canvas, info);
    return info;
  }

  _getCanvasMetrics(canvas, fallbackW, fallbackH) {
    let info = this._sizes.get(canvas);
    if (!info) {
      const cw = canvas.clientWidth || fallbackW;
      const ch = canvas.clientHeight || fallbackH;
      info = this._syncCanvasBacking(canvas, cw, ch);
    }
    return info;
  }

  resize() {
    if (this.scopeCanvas) {
      this._syncCanvasBacking(
        this.scopeCanvas,
        this.scopeCanvas.clientWidth || 140,
        this.scopeCanvas.clientHeight || 54
      );
    }
    if (this.fftCanvas) {
      this._syncCanvasBacking(
        this.fftCanvas,
        this.fftCanvas.clientWidth || 140,
        this.fftCanvas.clientHeight || 54
      );
    }
    if (this.fpsCanvas) {
      this._syncCanvasBacking(
        this.fpsCanvas,
        this.fpsCanvas.clientWidth || 76,
        this.fpsCanvas.clientHeight || 22
      );
    }
    if (this.euclidCanvas) {
      const w = this.euclidCanvas.clientWidth || this.euclidCanvas.parentElement?.clientWidth || 240;
      const h = this.euclidCanvas.clientHeight || Math.min(230, w);
      this._syncCanvasBacking(this.euclidCanvas, w, h);
    }
  }

  /**
   * Mounts (or creates) the circular 4-ring Euclidean Polyrhythm canvas inside container.
   */
  mountEuclideanCanvas(container) {
    if (!container) return null;
    let canvas = container.querySelector('canvas.euclid-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'euclid-canvas';
      canvas.width = 240;
      canvas.height = 240;
      canvas.setAttribute('aria-label', 'Circular Euclidean Polyrhythm Visualizer');
      container.appendChild(canvas);
    }

    this.euclidCanvas = canvas;
    this.euclidCtx = canvas.getContext('2d');
    if (this._ro) this._ro.observe(canvas);
    this._syncCanvasBacking(canvas, canvas.clientWidth || 220, canvas.clientHeight || 220);

    // Clicking or tapping a concentric ring selects that track for editing
    if (!canvas.dataset.euclidBound) {
      canvas.dataset.euclidBound = '1';
      canvas.style.cursor = 'pointer';
      canvas.addEventListener('pointerdown', (e) => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const cx = rect.width * 0.5;
        const cy = rect.height * 0.5;
        const dx = e.clientX - rect.left - cx;
        const dy = e.clientY - rect.top - cy;
        const dist = Math.hypot(dx, dy);
        const maxR = Math.min(cx, cy) - 10;
        if (maxR <= 0) return;

        const normDist = dist / maxR;
        if (normDist < 0.14 || normDist > 1.05) return;

        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i < RING_RADII_FACTORS.length; i++) {
          const diff = Math.abs(normDist - RING_RADII_FACTORS[i]);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
          }
        }
        this.selectedTrack = bestIdx;
        if (typeof this.onSelectTrack === 'function') {
          this.onSelectTrack(bestIdx);
        }
      });
    }

    return canvas;
  }

  setSelectedTrack(idx) {
    this.selectedTrack = clamp(Number(idx) || 0, 0, 3);
  }

  render({ dt = 0.016, time = 0, state, synth, sequencer, renderStats, selectedTrack } = {}) {
    if (selectedTrack !== undefined) {
      this.selectedTrack = clamp(selectedTrack, 0, 3);
    }

    // 1. Oscilloscope & FFT (only render when visible on screen)
    if (this.scopeCanvas && this.scopeCtx && this.scopeCanvas.offsetParent !== null) {
      const wave = synth?.getWaveformData?.();
      this._renderScope(wave, time);
    }

    if (this.fftCanvas && this.fftCtx && this.fftCanvas.offsetParent !== null) {
      const freq = synth?.getFrequencyData?.();
      this._renderFFT(freq, dt);
    }

    // 2. Circular 4-Ring Euclidean Polyrhythm Canvas
    if (this.euclidCanvas && this.euclidCtx && this.euclidCanvas.offsetParent !== null) {
      const tracks = state?.audio?.tracks || [];
      const playhead = sequencer?.getPlayheadState?.() || {
        playing: false,
        currentSteps: [0, 0, 0, 0],
        pulses: [0, 0, 0, 0],
        barProgress: 0,
      };
      this._renderEuclidean(tracks, playhead, state?.audio?.bpm || 118, time);
    }

    // 3. Telemetry FPS sparkline + text readouts
    if (renderStats) {
      const fps = Number.isFinite(renderStats.fps) ? clamp(renderStats.fps, 0, 144) : 60;
      this._fpsHistory[this._fpsIdx] = fps;
      this._fpsIdx = (this._fpsIdx + 1) % this._fpsHistory.length;

      if (this.fpsCanvas && this.fpsCtx && this.fpsCanvas.offsetParent !== null) {
        this._renderFpsSparkline();
      }

      const now = performance.now();
      if (now - this._lastTelemetryDomUpdate > 220) {
        this._lastTelemetryDomUpdate = now;
        if (this.fpsReadout) {
          this.fpsReadout.textContent = `${Math.round(fps)} FPS`;
        }
        if (this.statReadout && renderStats.engineStats) {
          const { label, resolution } = renderStats.engineStats;
          this.statReadout.textContent = resolution ? `${label} · ${resolution}` : label || '';
        }
        if (this.gpuBadge) {
          const badge = `${renderStats.backend || 'WebGL2'} · ${(renderStats.tier || 'high').toUpperCase()}`;
          if (badge !== this._lastGpuLabel) {
            this._lastGpuLabel = badge;
            this.gpuBadge.textContent = badge;
          }
        }
      }
    }
  }

  _renderScope(waveformData, time) {
    const { w, h, dpr } = this._getCanvasMetrics(this.scopeCanvas, 140, 54);
    const ctx = this.scopeCtx;
    const tc = this._themeColors;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Subtle backdrop & oscilloscope graticule
    ctx.fillStyle = tc.bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = tc.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.moveTo(w * 0.25, 0);
    ctx.lineTo(w * 0.25, h);
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.moveTo(w * 0.75, 0);
    ctx.lineTo(w * 0.75, h);
    ctx.stroke();

    const hasSignal = waveformData && waveformData.length > 4;
    let peakDev = 0;
    let triggerIdx = 0;

    if (hasSignal) {
      const half = Math.floor(waveformData.length * 0.5);
      for (let i = 1; i < half; i++) {
        const d = Math.abs(waveformData[i] - 128);
        if (d > peakDev) peakDev = d;
        if (triggerIdx === 0 && waveformData[i - 1] < 128 && waveformData[i] >= 128) {
          triggerIdx = i;
        }
      }
    }

    const drawWavePath = () => {
      ctx.beginPath();
      if (hasSignal && peakDev > 1) {
        const drawSamples = Math.min(waveformData.length - triggerIdx, Math.floor(waveformData.length * 0.5));
        const denom = Math.max(1, drawSamples - 1);
        for (let i = 0; i < drawSamples; i++) {
          const sample = (waveformData[triggerIdx + i] - 128) / 128;
          const x = (i / denom) * w;
          const y = h * 0.5 - sample * (h * 0.44);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else {
        // Gentle idle standby trace
        const pts = 48;
        for (let i = 0; i <= pts; i++) {
          const u = i / pts;
          const x = u * w;
          const env = Math.sin(u * Math.PI);
          const y = h * 0.5 + Math.sin(u * Math.PI * 4 + time * 2.2) * 2.2 * env;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
    };

    // Outer phosphor glow
    drawWavePath();
    ctx.strokeStyle = tc.accent;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Crisp bright trace
    drawWavePath();
    ctx.strokeStyle = tc.accent;
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.restore();
  }

  _renderFFT(freqData, dt) {
    const { w, h, dpr } = this._getCanvasMetrics(this.fftCanvas, 140, 54);
    const ctx = this.fftCtx;
    const tc = this._themeColors;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = tc.bg;
    ctx.fillRect(0, 0, w, h);

    const bands = 64;
    const binCount = freqData ? freqData.length : 0;
    const barSlot = w / bands;
    const barW = Math.max(1, barSlot - 0.8);

    const grad = ctx.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, tc.accent);
    grad.addColorStop(0.65, tc.accent2);
    grad.addColorStop(1, '#ffffff');

    const decay = Math.min(1, dt * 11);

    for (let i = 0; i < bands; i++) {
      let target = 0;
      if (binCount > 0) {
        // Logarithmic mapping across spectrum bins
        const t0 = Math.pow(i / bands, 1.55);
        const t1 = Math.pow((i + 1) / bands, 1.55);
        const b0 = Math.min(binCount - 1, Math.floor(t0 * binCount));
        const b1 = Math.max(b0 + 1, Math.min(binCount, Math.ceil(t1 * binCount)));
        let sum = 0;
        for (let b = b0; b < b1; b++) sum += freqData[b];
        target = sum / ((b1 - b0) * 255);
      }

      // Smooth bar level
      const cur = this._fftBars[i];
      const next = target > cur ? cur + (target - cur) * 0.6 : cur * (1 - decay);
      this._fftBars[i] = next;

      // Gravity peak-hold cap
      if (next >= this._fftPeaks[i]) {
        this._fftPeaks[i] = next;
        this._fftPeakVel[i] = 0;
      } else {
        this._fftPeakVel[i] += dt * 1.45;
        this._fftPeaks[i] = Math.max(0, this._fftPeaks[i] - this._fftPeakVel[i] * dt);
      }

      const x = i * barSlot;
      const barH = Math.max(1.2, next * (h - 4));
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.88;
      ctx.fillRect(x, h - barH, barW, barH);

      if (this._fftPeaks[i] > 0.03) {
        const py = h - this._fftPeaks[i] * (h - 4) - 1.5;
        ctx.fillStyle = tc.isLight ? tc.accent2 : '#ffffff';
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x, Math.max(1, py), barW, 1.5);
      }
    }

    ctx.restore();
  }

  _getCachedPattern(index, track) {
    const steps = clamp(Math.round(track?.steps || 16), 3, 16);
    const hits = clamp(Math.round(track?.hits ?? 4), 0, steps);
    const rot = ((Math.round(track?.rotation || 0) % steps) + steps) % steps;
    const key = `${steps}:${hits}:${rot}`;
    if (this._patternCache[index] !== key) {
      this._patternCache[index] = key;
      this._patternData[index] = euclideanPattern(steps, hits, rot);
    }
    return this._patternData[index];
  }

  _renderEuclidean(tracks, playhead, bpm, time) {
    const { w, h, dpr } = this._getCanvasMetrics(this.euclidCanvas, 220, 220);
    const ctx = this.euclidCtx;
    const tc = this._themeColors;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.min(cx, cy) - 10;
    if (maxR < 20) {
      ctx.restore();
      return;
    }

    // Subtle radial dial backdrop
    const dialBg = ctx.createRadialGradient(cx, cy, maxR * 0.1, cx, cy, maxR * 1.02);
    dialBg.addColorStop(0, tc.isLight ? 'rgba(226, 232, 240, 0.5)' : 'rgba(15, 23, 42, 0.72)');
    dialBg.addColorStop(1, tc.isLight ? 'rgba(241, 245, 249, 0.2)' : 'rgba(5, 8, 18, 0.45)');
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 4, 0, Math.PI * 2);
    ctx.fillStyle = dialBg;
    ctx.fill();

    // Subtle cardinal crosshairs
    ctx.strokeStyle = tc.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy);
    ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR);
    ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    // Rotating radar sweep when playing
    if (playhead.playing) {
      const sweepAngle = -Math.PI * 0.5 + (playhead.barProgress || 0) * Math.PI * 2;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, sweepAngle - 0.32, sweepAngle);
      ctx.closePath();
      ctx.fillStyle = tc.accent;
      ctx.globalAlpha = 0.12;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweepAngle) * maxR, cy + Math.sin(sweepAngle) * maxR);
      ctx.strokeStyle = tc.accent;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    const currentSteps = playhead.currentSteps || [0, 0, 0, 0];
    const pulses = playhead.pulses || [0, 0, 0, 0];

    for (let t = 0; t < Math.min(4, tracks.length); t++) {
      const track = tracks[t];
      const r = maxR * RING_RADII_FACTORS[t];
      const color = TRACK_COLORS[t % TRACK_COLORS.length];
      const isSelected = t === this.selectedTrack;
      const isMuted = Boolean(track.muted);
      const pulse = clamp(pulses[t] || 0, 0, 1);
      const pattern = this._getCachedPattern(t, track);
      const steps = pattern.length || 1;
      const activeStep = ((currentSteps[t] || 0) % steps + steps) % steps;

      ctx.save();
      const baseAlpha = isMuted ? 0.25 : 1;

      // Concentric track ring
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = isSelected ? color : tc.grid;
      ctx.globalAlpha = isSelected ? 0.65 * baseAlpha : 0.7 * baseAlpha;
      ctx.lineWidth = isSelected ? 1.8 : 1;
      ctx.stroke();

      // Beat-flash expanding ring pulse
      if (pulse > 0.02 && !isMuted) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + (1 - pulse) * 7, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.globalAlpha = pulse * 0.6;
        ctx.lineWidth = 2.2 * pulse;
        ctx.stroke();
      }

      // Compute hit coordinates around ring
      const hitPoints = [];
      for (let s = 0; s < steps; s++) {
        const angle = -Math.PI * 0.5 + (s / steps) * Math.PI * 2;
        const px = cx + Math.cos(angle) * r;
        const py = cy + Math.sin(angle) * r;
        if (pattern[s]) hitPoints.push({ x: px, y: py, step: s });
      }

      // Inscribed Euclidean polygon connecting active hits
      if (hitPoints.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(hitPoints[0].x, hitPoints[0].y);
        for (let k = 1; k < hitPoints.length; k++) {
          ctx.lineTo(hitPoints[k].x, hitPoints[k].y);
        }
        if (hitPoints.length >= 3) ctx.closePath();

        if (hitPoints.length >= 3) {
          ctx.fillStyle = color;
          ctx.globalAlpha = (isSelected ? 0.14 : 0.07) * baseAlpha + pulse * 0.12;
          ctx.fill();
        }
        ctx.strokeStyle = color;
        ctx.globalAlpha = (isSelected ? 0.72 : 0.42) * baseAlpha + pulse * 0.28;
        ctx.lineWidth = isSelected ? 1.6 : 1.1;
        ctx.stroke();
      }

      // Individual step nodes on the ring
      for (let s = 0; s < steps; s++) {
        const angle = -Math.PI * 0.5 + (s / steps) * Math.PI * 2;
        const px = cx + Math.cos(angle) * r;
        const py = cy + Math.sin(angle) * r;
        const isHit = pattern[s];
        const isPlayhead = playhead.playing && s === activeStep;

        if (isPlayhead && isHit && !isMuted) {
          ctx.beginPath();
          ctx.arc(px, py, 7, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.35;
          ctx.fill();
        }

        ctx.beginPath();
        const dotR = isPlayhead ? (isHit ? 4.4 : 3.0) : isHit ? (isSelected ? 3.5 : 2.9) : 1.5;
        ctx.arc(px, py, dotR, 0, Math.PI * 2);
        ctx.fillStyle = isPlayhead ? '#ffffff' : isHit ? color : tc.muted;
        ctx.globalAlpha = isPlayhead ? 1 : isHit ? 0.92 * baseAlpha : 0.35 * baseAlpha;
        ctx.fill();
      }

      ctx.restore();
    }

    // Center hub displaying active track name + BPM
    const activeTrack = tracks[this.selectedTrack];
    const hubR = maxR * 0.2;
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
    ctx.fillStyle = tc.isLight ? 'rgba(255, 255, 255, 0.88)' : 'rgba(8, 12, 24, 0.88)';
    ctx.fill();
    ctx.strokeStyle = TRACK_COLORS[this.selectedTrack % TRACK_COLORS.length];
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = TRACK_COLORS[this.selectedTrack % TRACK_COLORS.length];
    ctx.fillText(activeTrack?.name || 'SUB', cx, cy - 5);

    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = tc.muted;
    ctx.fillText(`${Math.round(bpm)}`, cx, cy + 7);

    // Subtle breathing ring when idle
    if (!playhead.playing) {
      ctx.beginPath();
      ctx.arc(cx, cy, hubR + 3 + Math.sin(time * 2.2) * 1.2, 0, Math.PI * 2);
      ctx.strokeStyle = tc.accent;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
  }

  _renderFpsSparkline() {
    const { w, h, dpr } = this._getCanvasMetrics(this.fpsCanvas, 76, 22);
    const ctx = this.fpsCtx;
    const tc = this._themeColors;
    const len = this._fpsHistory.length;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // 60fps reference hairline
    const y60 = h - (60 / 75) * (h - 3) - 1.5;
    ctx.strokeStyle = tc.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y60);
    ctx.lineTo(w, y60);
    ctx.stroke();

    // Sparkline curve
    ctx.beginPath();
    for (let i = 0; i < len; i++) {
      const val = this._fpsHistory[(this._fpsIdx + i) % len];
      const x = (i / (len - 1)) * w;
      const y = h - clamp(val / 75, 0, 1) * (h - 3) - 1.5;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.strokeStyle = tc.accent;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Area gradient fill
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, tc.accent);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.restore();
  }

  dispose() {
    if (this._ro) this._ro.disconnect();
  }
}
