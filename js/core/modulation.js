/**
 * AETHER — Real-Time Modular Signal Router & LFO Modulation Matrix
 * Zero-dependency ES Module.
 */

const TWO_PI = Math.PI * 2;

export const MOD_SOURCES = [
  { id: 'pointerX',     label: 'Pointer X',   color: '#00f0ff', group: 'input' },
  { id: 'pointerY',     label: 'Pointer Y',   color: '#38bdf8', group: 'input' },
  { id: 'pointerSpeed', label: 'Pointer Vel', color: '#60a5fa', group: 'input' },
  { id: 'simEnergy',    label: 'Sim Energy',  color: '#34d399', group: 'sim' },
  { id: 'fftBass',      label: 'FFT Bass',    color: '#f43f5e', group: 'audio' },
  { id: 'fftMid',       label: 'FFT Mid',     color: '#fb923c', group: 'audio' },
  { id: 'fftHigh',      label: 'FFT High',    color: '#facc15', group: 'audio' },
  { id: 'lfo1',         label: 'LFO 1',       color: '#a855f7', group: 'lfo' },
  { id: 'lfo2',         label: 'LFO 2',       color: '#ec4899', group: 'lfo' },
  { id: 'seqGate',      label: 'Seq Gate',    color: '#2dd4bf', group: 'seq' },
];

export const MOD_TARGETS = [
  { id: 'bloom',            label: 'Bloom',         path: 'sim.bloom',            min: 0,     max: 1.5,   color: '#38bdf8', group: 'post' },
  { id: 'chromatic',        label: 'Chromatic',     path: 'sim.chromatic',        min: 0,     max: 1.0,   color: '#818cf8', group: 'post' },
  { id: 'fluidCurl',        label: 'Fluid Curl',    path: 'sim.fluidCurl',        min: 0,     max: 80,    color: '#00f0ff', group: 'fluid' },
  { id: 'fluidDissipation', label: 'Fluid Decay',   path: 'sim.fluidDissipation', min: 0.90,  max: 0.999, color: '#22d3ee', group: 'fluid' },
  { id: 'rdFeed',           label: 'RD Feed',       path: 'sim.rdFeed',           min: 0.012, max: 0.082, color: '#34d399', group: 'rd' },
  { id: 'rdKill',           label: 'RD Kill',       path: 'sim.rdKill',           min: 0.042, max: 0.072, color: '#10b981', group: 'rd' },
  { id: 'particleGravity',  label: 'Gravity G',     path: 'sim.particleGravity',  min: 0.05,  max: 3.5,   color: '#f59e0b', group: 'particles' },
  { id: 'particleSwirl',    label: 'Swirl Force',   path: 'sim.particleSwirl',    min: -1.5,  max: 1.5,   color: '#fb923c', group: 'particles' },
  { id: 'rmMorph',          label: '3D Morph',      path: 'sim.rmMorph',          min: 0,     max: 1.0,   color: '#c084fc', group: 'raymarch' },
  { id: 'rmPower',          label: 'Fractal Pow',   path: 'sim.rmPower',          min: 2.0,   max: 14.0,  color: '#a855f7', group: 'raymarch' },
  { id: 'cutoff',           label: 'Filter Cutoff', path: 'audio.cutoff',         min: 80,    max: 14000, color: '#f43f5e', group: 'audio' },
  { id: 'resonance',        label: 'Resonance Q',   path: 'audio.resonance',      min: 0.5,   max: 18,    color: '#fb7185', group: 'audio' },
  { id: 'fmIndex',          label: 'FM Index',      path: 'audio.fmIndex',        min: 0,     max: 3.0,   color: '#ec4899', group: 'audio' },
  { id: 'delayFeedback',    label: 'Delay Fdbk',    path: 'audio.delayFeedback',  min: 0,     max: 0.88,  color: '#facc15', group: 'audio' },
  { id: 'reverbMix',        label: 'Reverb Mix',    path: 'audio.reverbMix',      min: 0,     max: 0.95,  color: '#2dd4bf', group: 'audio' },
];

const TARGET_BY_ID = new Map(MOD_TARGETS.map((t) => [t.id, t]));
const BIPOLAR_SOURCES = new Set(['lfo1', 'lfo2']);

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function readStatePath(state, path) {
  if (!state) return 0;
  const parts = path.split('.');
  let cur = state;
  for (let i = 0; i < parts.length; i++) {
    if (cur == null || typeof cur !== 'object') return 0;
    cur = cur[parts[i]];
  }
  return typeof cur === 'number' && Number.isFinite(cur) ? cur : 0;
}

function evalLfoShape(phase, shape, shValue) {
  const p = ((phase % 1) + 1) % 1;
  switch (shape) {
    case 'triangle':
      return 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5);
    case 'saw':
      return 2 * p - 1;
    case 'square':
      return p < 0.5 ? 1 : -1;
    case 'sh':
      return shValue;
    case 'sine':
    default:
      return Math.sin(p * TWO_PI);
  }
}

export class ModulationMatrix {
  constructor() {
    this._sources = {
      pointerX: 0.5,
      pointerY: 0.5,
      pointerSpeed: 0,
      simEnergy: 0,
      fftBass: 0,
      fftMid: 0,
      fftHigh: 0,
      lfo1: 0,
      lfo2: 0,
      seqGate: 0,
    };

    this._lfoPhases = [0, 0.25];
    this._lfoSH = [0, 0];
    this._rngState = 0x9e3779b9;
    this._cableActivity = new Map();
    this._modulated = {};
    for (const t of MOD_TARGETS) {
      this._modulated[t.id] = (t.min + t.max) * 0.5;
    }
  }

  _nextRandomBipolar() {
    let x = this._rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rngState = x;
    return ((x >>> 0) / 4294967295) * 2 - 1;
  }

  _slew(current, target, dt, attackRate, releaseRate) {
    const rate = target >= current ? attackRate : releaseRate;
    const alpha = 1 - Math.exp(-dt * rate);
    return current + (target - current) * alpha;
  }

  update(dt, time, state, rawInputs = {}) {
    const safeDt = clamp(typeof dt === 'number' && Number.isFinite(dt) ? dt : 0.016, 0.0001, 0.1);
    const inputs = rawInputs || {};
    const bands = inputs.bands || null;

    // 1. Slew raw control & analysis inputs
    const inPtrX = Number.isFinite(inputs.pointerX) ? clamp(inputs.pointerX, 0, 1) : this._sources.pointerX;
    const inPtrY = Number.isFinite(inputs.pointerY) ? clamp(inputs.pointerY, 0, 1) : this._sources.pointerY;
    const inPtrSpeed = Number.isFinite(inputs.pointerSpeed) ? clamp(inputs.pointerSpeed, 0, 1) : 0;
    const inEnergy = Number.isFinite(inputs.simEnergy) ? clamp(inputs.simEnergy, 0, 1) : 0;
    const inBass = Number.isFinite(inputs.fftBass)
      ? clamp(inputs.fftBass, 0, 1)
      : Number.isFinite(bands?.bass)
        ? clamp(bands.bass, 0, 1)
        : 0;
    const inMid = Number.isFinite(inputs.fftMid)
      ? clamp(inputs.fftMid, 0, 1)
      : Number.isFinite(bands?.mid)
        ? clamp(bands.mid, 0, 1)
        : 0;
    const inHigh = Number.isFinite(inputs.fftHigh)
      ? clamp(inputs.fftHigh, 0, 1)
      : Number.isFinite(bands?.high)
        ? clamp(bands.high, 0, 1)
        : 0;
    const inGate = Number.isFinite(inputs.seqGate) ? clamp(inputs.seqGate, 0, 1) : 0;

    this._sources.pointerX = this._slew(this._sources.pointerX, inPtrX, safeDt, 16, 16);
    this._sources.pointerY = this._slew(this._sources.pointerY, inPtrY, safeDt, 16, 16);
    this._sources.pointerSpeed = this._slew(this._sources.pointerSpeed, inPtrSpeed, safeDt, 22, 6.5);
    this._sources.simEnergy = this._slew(this._sources.simEnergy, inEnergy, safeDt, 12, 4.5);
    this._sources.fftBass = this._slew(this._sources.fftBass, inBass, safeDt, 28, 9.0);
    this._sources.fftMid = this._slew(this._sources.fftMid, inMid, safeDt, 26, 9.5);
    this._sources.fftHigh = this._slew(this._sources.fftHigh, inHigh, safeDt, 30, 11.0);
    this._sources.seqGate = this._slew(this._sources.seqGate, inGate, safeDt, 38, 8.5);

    // 2. Step LFO1 and LFO2
    const lfos = state?.lfos || [
      { rate: 0.25, shape: 'sine' },
      { rate: 0.62, shape: 'triangle' },
    ];
    for (let i = 0; i < 2; i++) {
      const cfg = lfos[i] || { rate: 0.25, shape: 'sine' };
      const rate = clamp(Number.isFinite(cfg.rate) ? cfg.rate : 0.25, 0.01, 16);
      const prevFloor = Math.floor(this._lfoPhases[i]);
      this._lfoPhases[i] += safeDt * rate;
      const nextFloor = Math.floor(this._lfoPhases[i]);
      if (nextFloor > prevFloor) {
        this._lfoSH[i] = this._nextRandomBipolar();
      }
      // Prevent float precision drift over long sessions
      if (this._lfoPhases[i] > 10000) {
        this._lfoPhases[i] -= 10000;
      }
      const rawVal = evalLfoShape(this._lfoPhases[i], cfg.shape, this._lfoSH[i]);
      const key = i === 0 ? 'lfo1' : 'lfo2';
      // Smooth S&H & square infinitesimally to avoid harsh audio filter zippering
      this._sources[key] =
        cfg.shape === 'sh' || cfg.shape === 'square'
          ? this._slew(this._sources[key], rawVal, safeDt, 28, 28)
          : rawVal;
    }

    // 3. Compute cable activities & all modulated target values
    const patches = Array.isArray(state?.patches) ? state.patches : [];
    const activeIds = new Set();
    const targetDeltas = Object.create(null);

    for (let i = 0; i < patches.length; i++) {
      const p = patches[i];
      if (!p || !p.source || !p.target) continue;
      const srcVal = this._sources[p.source];
      if (srcVal === undefined) continue;
      const depth = clamp(Number.isFinite(p.depth) ? p.depth : 0, -1, 1);
      const signal = clamp(srcVal * depth, -1, 1);

      if (p.id) {
        activeIds.add(p.id);
        const prevAct = this._cableActivity.get(p.id) ?? 0;
        const smoothedAct = this._slew(prevAct, signal, safeDt, 24, 10);
        this._cableActivity.set(p.id, clamp(smoothedAct, -1, 1));
      }

      const scaleFactor = BIPOLAR_SOURCES.has(p.source) ? 0.5 : 1.0;
      targetDeltas[p.target] = (targetDeltas[p.target] || 0) + srcVal * depth * scaleFactor;
    }

    // Prune stale cable activity entries
    for (const id of this._cableActivity.keys()) {
      if (!activeIds.has(id)) {
        this._cableActivity.delete(id);
      }
    }

    for (let i = 0; i < MOD_TARGETS.length; i++) {
      const t = MOD_TARGETS[i];
      const base = readStatePath(state, t.path);
      const normDelta = targetDeltas[t.id] || 0;
      const span = t.max - t.min;
      this._modulated[t.id] = clamp(base + normDelta * span, t.min, t.max);
    }

    return this._modulated;
  }

  getSourceValues() {
    return { ...this._sources };
  }

  getModulatedValue(targetId, baseValue, state) {
    const t = TARGET_BY_ID.get(targetId);
    const base = Number.isFinite(baseValue)
      ? baseValue
      : t
        ? readStatePath(state, t.path)
        : 0;
    if (!t) return base;

    const patches = Array.isArray(state?.patches) ? state.patches : [];
    let normDelta = 0;
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i];
      if (!p || p.target !== targetId) continue;
      const srcVal = this._sources[p.source];
      if (srcVal === undefined) continue;
      const depth = clamp(Number.isFinite(p.depth) ? p.depth : 0, -1, 1);
      const scaleFactor = BIPOLAR_SOURCES.has(p.source) ? 0.5 : 1.0;
      normDelta += srcVal * depth * scaleFactor;
    }
    const span = t.max - t.min;
    return clamp(base + normDelta * span, t.min, t.max);
  }

  getAllModulated(state) {
    const result = {};
    if (!state) {
      return { ...this._modulated };
    }
    for (let i = 0; i < MOD_TARGETS.length; i++) {
      const t = MOD_TARGETS[i];
      const base = readStatePath(state, t.path);
      result[t.id] = this.getModulatedValue(t.id, base, state);
    }
    return result;
  }

  getCableActivity(patchId) {
    return this._cableActivity.get(patchId) ?? 0;
  }
}
