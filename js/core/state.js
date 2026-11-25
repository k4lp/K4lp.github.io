/**
 * AETHER — Core Reactive State Store, Curated Presets, History & Persistence
 * Zero-dependency ES Module.
 */

const STORAGE_KEY_USER_PRESETS = 'aether_user_presets_v1';
const MAX_HISTORY = 50;

const VALID_ENGINES = new Set(['fluid', 'rd', 'particles', 'raymarch']);
const VALID_THEMES = new Set(['obsidian', 'amber', 'ultraviolet', 'daylight']);
const VALID_PALETTES = new Set(['bioluminescent', 'solar', 'cyber', 'obsidianGold', 'aurora', 'infrared']);
const VALID_DEBUG_PASSES = new Set(['beauty', 'field', 'normals', 'raw']);
const VALID_ATTRACTOR_MODES = new Set(['attract', 'repel', 'orbit']);
const VALID_RM_SCENES = new Set(['mandelbulb', 'gyroid', 'metaballs', 'apollonian']);
const VALID_WAVEFORMS = new Set(['sine', 'triangle', 'sawtooth', 'square']);
const VALID_LFO_SHAPES = new Set(['sine', 'triangle', 'saw', 'square', 'sh']);
const VALID_SCALES = new Set([
  'minorPentatonic',
  'dorian',
  'lydian',
  'phrygian',
  'hirajoshi',
  'wholeTone',
  'chromatic',
]);

const EPHEMERAL_PATHS = new Set([
  'zenMode',
  'paused',
  'patchbayOpen',
  'audio.enabled',
  'audio.playing',
]);

function deepClone(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(deepClone);
  const out = {};
  for (const key of Object.keys(value)) {
    out[key] = deepClone(value[key]);
  }
  return out;
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function deepMerge(target, source) {
  if (!isPlainObject(source)) return target;
  for (const key of Object.keys(source)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const srcVal = source[key];
    if (srcVal === undefined) continue;
    if (Array.isArray(srcVal)) {
      target[key] = deepClone(srcVal);
    } else if (isPlainObject(srcVal) && isPlainObject(target[key])) {
      deepMerge(target[key], srcVal);
    } else {
      target[key] = deepClone(srcVal);
    }
  }
  return target;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function finiteOr(val, fallback) {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function getByPath(obj, path) {
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (cur == null || typeof cur !== 'object') return undefined;
    const part = parts[i];
    cur = Array.isArray(cur) ? cur[Number(part)] : cur[part];
  }
  return cur;
}

function setByPath(obj, path, value) {
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') return false;
    const key = Array.isArray(cur) ? Number(part) : part;
    if (cur[key] == null || typeof cur[key] !== 'object') {
      const nextIsIndex = /^\d+$/.test(parts[i + 1]);
      cur[key] = nextIsIndex ? [] : {};
    }
    cur = cur[key];
  }
  const last = parts[parts.length - 1];
  if (last === '__proto__' || last === 'constructor' || last === 'prototype') return false;
  const lastKey = Array.isArray(cur) ? Number(last) : last;
  cur[lastKey] = deepClone(value);
  return true;
}

export const DEFAULT_STATE = {
  engine: 'fluid',
  theme: 'obsidian',
  palette: 'bioluminescent',
  debugPass: 'beauty',
  zenMode: false,
  paused: false,
  patchbayOpen: false,
  sim: {
    bloom: 0.65,
    exposure: 1.15,
    chromatic: 0.22,
    grain: 0.12,
    fluidDissipation: 0.985,
    fluidVelocityDissipation: 0.982,
    fluidCurl: 32,
    fluidSplatRadius: 0.28,
    fluidPressureIters: 20,
    fluidSpecular: 0.72,
    fluidPaintObstacles: false,
    rdFeed: 0.037,
    rdKill: 0.060,
    rdSpeed: 10,
    rdScale: 1.0,
    rdBrush: 0.045,
    rdRelief: 0.85,
    particleGravity: 1.15,
    particleDamping: 0.992,
    particleSwirl: 0.45,
    particleTrail: 0.92,
    particleTurbulence: 0.35,
    particleAttractorMode: 'attract',
    rmScene: 'mandelbulb',
    rmPower: 8.0,
    rmMorph: 0.5,
    rmSpeed: 0.45,
    rmGlow: 0.75,
    rmRefract: 0.55,
  },
  audio: {
    enabled: false,
    playing: false,
    masterVolume: 0.72,
    bpm: 118,
    swing: 0.12,
    scale: 'minorPentatonic',
    rootNote: 48,
    waveform: 'sawtooth',
    detune: 14,
    fmIndex: 0.35,
    fmRatio: 2.0,
    subLevel: 0.45,
    cutoff: 2400,
    resonance: 3.5,
    attack: 0.015,
    release: 0.55,
    delayTime: 0.375,
    delayFeedback: 0.42,
    delayMix: 0.30,
    reverbMix: 0.38,
    touchPlay: true,
    tracks: [
      { id: 'kick', name: 'SUB', steps: 16, hits: 4, rotation: 0, muted: false, octave: -1, impulse: 1.0 },
      { id: 'perc', name: 'PLUCK', steps: 16, hits: 7, rotation: 2, muted: false, octave: 1, impulse: 0.7 },
      { id: 'arp', name: 'ARP', steps: 12, hits: 5, rotation: 1, muted: false, octave: 2, impulse: 0.6 },
      { id: 'pad', name: 'CHORD', steps: 16, hits: 3, rotation: 4, muted: false, octave: 0, impulse: 0.85 },
    ],
  },
  patches: [
    { id: 'patch_bass_bloom', source: 'fftBass', target: 'bloom', depth: 0.42 },
    { id: 'patch_high_chroma', source: 'fftHigh', target: 'chromatic', depth: 0.48 },
    { id: 'patch_bass_curl', source: 'fftBass', target: 'fluidCurl', depth: 0.36 },
    { id: 'patch_lfo1_cutoff', source: 'lfo1', target: 'cutoff', depth: 0.32 },
    { id: 'patch_energy_reverb', source: 'simEnergy', target: 'reverbMix', depth: 0.28 },
    { id: 'patch_vel_fm', source: 'pointerSpeed', target: 'fmIndex', depth: 0.40 },
  ],
  lfos: [
    { rate: 0.25, shape: 'sine' },
    { rate: 0.62, shape: 'triangle' },
  ],
};

function makePreset(spec) {
  return {
    id: spec.id,
    name: spec.name,
    subtitle: spec.subtitle,
    accent: spec.accent,
    engine: spec.engine,
    theme: spec.theme,
    palette: spec.palette,
    sim: { ...DEFAULT_STATE.sim, ...spec.sim },
    audio: {
      ...DEFAULT_STATE.audio,
      ...spec.audio,
      tracks: spec.audio?.tracks
        ? deepClone(spec.audio.tracks)
        : deepClone(DEFAULT_STATE.audio.tracks),
    },
    patches: deepClone(spec.patches),
    lfos: deepClone(spec.lfos),
  };
}

export const PRESETS = [
  makePreset({
    id: 'abyss',
    name: 'Abyssal Biolume',
    subtitle: 'Navier-Stokes deep pelagic currents & lush pentatonic drift',
    accent: '#00f0ff',
    engine: 'fluid',
    theme: 'obsidian',
    palette: 'bioluminescent',
    sim: {
      bloom: 0.72,
      exposure: 1.18,
      chromatic: 0.20,
      grain: 0.10,
      fluidDissipation: 0.988,
      fluidVelocityDissipation: 0.984,
      fluidCurl: 34,
      fluidSplatRadius: 0.30,
      fluidPressureIters: 20,
      fluidSpecular: 0.80,
      fluidPaintObstacles: false,
    },
    audio: {
      masterVolume: 0.74,
      bpm: 114,
      swing: 0.14,
      scale: 'minorPentatonic',
      rootNote: 48,
      waveform: 'sawtooth',
      detune: 16,
      fmIndex: 0.35,
      fmRatio: 2.0,
      subLevel: 0.52,
      cutoff: 2200,
      resonance: 3.8,
      attack: 0.018,
      release: 0.65,
      delayTime: 0.394,
      delayFeedback: 0.44,
      delayMix: 0.32,
      reverbMix: 0.44,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 4, rotation: 0, muted: false, octave: -1, impulse: 1.0 },
        { id: 'perc', name: 'PLUCK', steps: 16, hits: 7, rotation: 2, muted: false, octave: 1, impulse: 0.72 },
        { id: 'arp', name: 'ARP', steps: 12, hits: 5, rotation: 1, muted: false, octave: 2, impulse: 0.62 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 3, rotation: 4, muted: false, octave: 0, impulse: 0.85 },
      ],
    },
    patches: [
      { id: 'abyss_1', source: 'fftBass', target: 'bloom', depth: 0.44 },
      { id: 'abyss_2', source: 'fftHigh', target: 'chromatic', depth: 0.42 },
      { id: 'abyss_3', source: 'fftBass', target: 'fluidCurl', depth: 0.38 },
      { id: 'abyss_4', source: 'lfo1', target: 'cutoff', depth: 0.34 },
      { id: 'abyss_5', source: 'simEnergy', target: 'reverbMix', depth: 0.28 },
      { id: 'abyss_6', source: 'pointerSpeed', target: 'fmIndex', depth: 0.40 },
    ],
    lfos: [
      { rate: 0.22, shape: 'sine' },
      { rate: 0.58, shape: 'triangle' },
    ],
  }),

  makePreset({
    id: 'singularity',
    name: 'Event Horizon',
    subtitle: 'Gravitational N-body accretion disk & Phrygian sub-harmonic pulse',
    accent: '#ff9a2e',
    engine: 'particles',
    theme: 'amber',
    palette: 'solar',
    sim: {
      bloom: 0.82,
      exposure: 1.24,
      chromatic: 0.28,
      grain: 0.14,
      particleGravity: 1.85,
      particleDamping: 0.994,
      particleSwirl: 0.78,
      particleTrail: 0.94,
      particleTurbulence: 0.28,
      particleAttractorMode: 'orbit',
    },
    audio: {
      masterVolume: 0.75,
      bpm: 124,
      swing: 0.08,
      scale: 'phrygian',
      rootNote: 45,
      waveform: 'sawtooth',
      detune: 20,
      fmIndex: 0.68,
      fmRatio: 1.5,
      subLevel: 0.62,
      cutoff: 1850,
      resonance: 5.8,
      attack: 0.010,
      release: 0.48,
      delayTime: 0.362,
      delayFeedback: 0.48,
      delayMix: 0.34,
      reverbMix: 0.40,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 5, rotation: 0, muted: false, octave: -1, impulse: 1.0 },
        { id: 'perc', name: 'PLUCK', steps: 14, hits: 6, rotation: 3, muted: false, octave: 1, impulse: 0.75 },
        { id: 'arp', name: 'ARP', steps: 16, hits: 9, rotation: 1, muted: false, octave: 2, impulse: 0.65 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 2, rotation: 0, muted: false, octave: 0, impulse: 0.90 },
      ],
    },
    patches: [
      { id: 'sing_1', source: 'fftBass', target: 'particleGravity', depth: 0.52 },
      { id: 'sing_2', source: 'fftMid', target: 'particleSwirl', depth: 0.45 },
      { id: 'sing_3', source: 'seqGate', target: 'bloom', depth: 0.38 },
      { id: 'sing_4', source: 'lfo1', target: 'cutoff', depth: 0.42 },
      { id: 'sing_5', source: 'lfo2', target: 'fmIndex', depth: 0.35 },
      { id: 'sing_6', source: 'simEnergy', target: 'delayFeedback', depth: 0.30 },
    ],
    lfos: [
      { rate: 0.34, shape: 'triangle' },
      { rate: 0.85, shape: 'sine' },
    ],
  }),

  makePreset({
    id: 'coral',
    name: 'Living Coral',
    subtitle: 'Gray-Scott reef morphogenesis with shimmering Lydian plucks',
    accent: '#39ffbe',
    engine: 'rd',
    theme: 'obsidian',
    palette: 'aurora',
    sim: {
      bloom: 0.56,
      exposure: 1.12,
      chromatic: 0.14,
      grain: 0.08,
      rdFeed: 0.037,
      rdKill: 0.060,
      rdSpeed: 11,
      rdScale: 1.0,
      rdBrush: 0.048,
      rdRelief: 0.92,
    },
    audio: {
      masterVolume: 0.70,
      bpm: 104,
      swing: 0.18,
      scale: 'lydian',
      rootNote: 50,
      waveform: 'triangle',
      detune: 12,
      fmIndex: 0.42,
      fmRatio: 3.0,
      subLevel: 0.36,
      cutoff: 3200,
      resonance: 2.8,
      attack: 0.022,
      release: 0.78,
      delayTime: 0.432,
      delayFeedback: 0.50,
      delayMix: 0.38,
      reverbMix: 0.52,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 3, rotation: 0, muted: false, octave: -1, impulse: 0.85 },
        { id: 'perc', name: 'PLUCK', steps: 12, hits: 5, rotation: 2, muted: false, octave: 1, impulse: 0.70 },
        { id: 'arp', name: 'ARP', steps: 15, hits: 7, rotation: 4, muted: false, octave: 2, impulse: 0.60 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 4, rotation: 2, muted: false, octave: 0, impulse: 0.80 },
      ],
    },
    patches: [
      { id: 'coral_1', source: 'lfo1', target: 'rdFeed', depth: 0.14 },
      { id: 'coral_2', source: 'fftBass', target: 'rdKill', depth: -0.10 },
      { id: 'coral_3', source: 'fftHigh', target: 'bloom', depth: 0.35 },
      { id: 'coral_4', source: 'lfo2', target: 'cutoff', depth: 0.30 },
      { id: 'coral_5', source: 'pointerY', target: 'reverbMix', depth: 0.35 },
      { id: 'coral_6', source: 'simEnergy', target: 'fmIndex', depth: 0.25 },
    ],
    lfos: [
      { rate: 0.14, shape: 'sine' },
      { rate: 0.42, shape: 'triangle' },
    ],
  }),

  makePreset({
    id: 'cathedral',
    name: 'Fractal Cathedral',
    subtitle: '3D volumetric Mandelbulb architecture & spacious Dorian reverberation',
    accent: '#c084fc',
    engine: 'raymarch',
    theme: 'ultraviolet',
    palette: 'obsidianGold',
    sim: {
      bloom: 0.74,
      exposure: 1.20,
      chromatic: 0.24,
      grain: 0.11,
      rmScene: 'mandelbulb',
      rmPower: 8.0,
      rmMorph: 0.48,
      rmSpeed: 0.38,
      rmGlow: 0.84,
      rmRefract: 0.68,
    },
    audio: {
      masterVolume: 0.72,
      bpm: 96,
      swing: 0.10,
      scale: 'dorian',
      rootNote: 46,
      waveform: 'sawtooth',
      detune: 22,
      fmIndex: 0.28,
      fmRatio: 2.0,
      subLevel: 0.55,
      cutoff: 1950,
      resonance: 3.2,
      attack: 0.045,
      release: 1.05,
      delayTime: 0.468,
      delayFeedback: 0.52,
      delayMix: 0.36,
      reverbMix: 0.66,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 3, rotation: 0, muted: false, octave: -1, impulse: 0.90 },
        { id: 'perc', name: 'PLUCK', steps: 16, hits: 5, rotation: 6, muted: false, octave: 1, impulse: 0.55 },
        { id: 'arp', name: 'ARP', steps: 12, hits: 7, rotation: 3, muted: false, octave: 2, impulse: 0.58 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 2, rotation: 0, muted: false, octave: 0, impulse: 0.95 },
      ],
    },
    patches: [
      { id: 'cath_1', source: 'lfo1', target: 'rmMorph', depth: 0.48 },
      { id: 'cath_2', source: 'fftBass', target: 'rmPower', depth: 0.26 },
      { id: 'cath_3', source: 'fftHigh', target: 'bloom', depth: 0.42 },
      { id: 'cath_4', source: 'lfo2', target: 'cutoff', depth: 0.38 },
      { id: 'cath_5', source: 'seqGate', target: 'chromatic', depth: 0.32 },
      { id: 'cath_6', source: 'pointerX', target: 'resonance', depth: 0.30 },
    ],
    lfos: [
      { rate: 0.12, shape: 'sine' },
      { rate: 0.28, shape: 'triangle' },
    ],
  }),

  makePreset({
    id: 'vorticity',
    name: 'Cyber Vorticity',
    subtitle: 'High-curl neon turbulence & driving 132 BPM polyrhythmic acid',
    accent: '#ff2e93',
    engine: 'fluid',
    theme: 'ultraviolet',
    palette: 'cyber',
    sim: {
      bloom: 0.78,
      exposure: 1.22,
      chromatic: 0.36,
      grain: 0.15,
      fluidDissipation: 0.976,
      fluidVelocityDissipation: 0.986,
      fluidCurl: 52,
      fluidSplatRadius: 0.24,
      fluidPressureIters: 22,
      fluidSpecular: 0.88,
      fluidPaintObstacles: false,
    },
    audio: {
      masterVolume: 0.76,
      bpm: 132,
      swing: 0.06,
      scale: 'minorPentatonic',
      rootNote: 43,
      waveform: 'sawtooth',
      detune: 11,
      fmIndex: 0.82,
      fmRatio: 2.0,
      subLevel: 0.58,
      cutoff: 2900,
      resonance: 7.4,
      attack: 0.006,
      release: 0.32,
      delayTime: 0.227,
      delayFeedback: 0.46,
      delayMix: 0.28,
      reverbMix: 0.30,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 4, rotation: 0, muted: false, octave: -1, impulse: 1.0 },
        { id: 'perc', name: 'PLUCK', steps: 16, hits: 9, rotation: 1, muted: false, octave: 1, impulse: 0.85 },
        { id: 'arp', name: 'ARP', steps: 10, hits: 6, rotation: 2, muted: false, octave: 2, impulse: 0.75 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 3, rotation: 6, muted: false, octave: 0, impulse: 0.70 },
      ],
    },
    patches: [
      { id: 'vort_1', source: 'fftBass', target: 'fluidCurl', depth: 0.62 },
      { id: 'vort_2', source: 'seqGate', target: 'chromatic', depth: 0.54 },
      { id: 'vort_3', source: 'fftHigh', target: 'bloom', depth: 0.45 },
      { id: 'vort_4', source: 'lfo1', target: 'resonance', depth: 0.40 },
      { id: 'vort_5', source: 'lfo2', target: 'cutoff', depth: 0.44 },
      { id: 'vort_6', source: 'pointerSpeed', target: 'fmIndex', depth: 0.55 },
    ],
    lfos: [
      { rate: 0.55, shape: 'saw' },
      { rate: 1.10, shape: 'triangle' },
    ],
  }),

  makePreset({
    id: 'quantum',
    name: 'Quantum Lattice',
    subtitle: 'Minimalist 3D Gyroid manifold & glassy Hirajoshi FM harmonics',
    accent: '#2b6cff',
    engine: 'raymarch',
    theme: 'daylight',
    palette: 'cyber',
    sim: {
      bloom: 0.48,
      exposure: 1.10,
      chromatic: 0.16,
      grain: 0.06,
      rmScene: 'gyroid',
      rmPower: 6.5,
      rmMorph: 0.64,
      rmSpeed: 0.52,
      rmGlow: 0.62,
      rmRefract: 0.82,
    },
    audio: {
      masterVolume: 0.70,
      bpm: 120,
      swing: 0.15,
      scale: 'hirajoshi',
      rootNote: 52,
      waveform: 'triangle',
      detune: 8,
      fmIndex: 0.95,
      fmRatio: 3.0,
      subLevel: 0.30,
      cutoff: 4200,
      resonance: 2.6,
      attack: 0.008,
      release: 0.58,
      delayTime: 0.375,
      delayFeedback: 0.54,
      delayMix: 0.38,
      reverbMix: 0.46,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 4, rotation: 0, muted: false, octave: -1, impulse: 0.85 },
        { id: 'perc', name: 'PLUCK', steps: 11, hits: 5, rotation: 2, muted: false, octave: 1, impulse: 0.72 },
        { id: 'arp', name: 'ARP', steps: 14, hits: 7, rotation: 3, muted: false, octave: 2, impulse: 0.68 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 3, rotation: 5, muted: false, octave: 0, impulse: 0.75 },
      ],
    },
    patches: [
      { id: 'quan_1', source: 'lfo1', target: 'rmMorph', depth: 0.55 },
      { id: 'quan_2', source: 'fftMid', target: 'rmPower', depth: 0.30 },
      { id: 'quan_3', source: 'lfo2', target: 'fmIndex', depth: 0.44 },
      { id: 'quan_4', source: 'fftHigh', target: 'delayFeedback', depth: 0.34 },
      { id: 'quan_5', source: 'pointerX', target: 'cutoff', depth: 0.38 },
      { id: 'quan_6', source: 'seqGate', target: 'bloom', depth: 0.32 },
    ],
    lfos: [
      { rate: 0.30, shape: 'sine' },
      { rate: 0.75, shape: 'sh' },
    ],
  }),

  makePreset({
    id: 'reactor',
    name: 'Fusion Reactor',
    subtitle: 'High-energy thermal particle swarm & industrial square polyrhythms',
    accent: '#ff4d2e',
    engine: 'particles',
    theme: 'amber',
    palette: 'infrared',
    sim: {
      bloom: 0.88,
      exposure: 1.28,
      chromatic: 0.38,
      grain: 0.18,
      particleGravity: 2.35,
      particleDamping: 0.988,
      particleSwirl: -0.62,
      particleTrail: 0.89,
      particleTurbulence: 0.72,
      particleAttractorMode: 'attract',
    },
    audio: {
      masterVolume: 0.76,
      bpm: 136,
      swing: 0.04,
      scale: 'phrygian',
      rootNote: 41,
      waveform: 'square',
      detune: 18,
      fmIndex: 1.15,
      fmRatio: 1.5,
      subLevel: 0.70,
      cutoff: 2100,
      resonance: 6.5,
      attack: 0.005,
      release: 0.30,
      delayTime: 0.220,
      delayFeedback: 0.40,
      delayMix: 0.26,
      reverbMix: 0.28,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 6, rotation: 0, muted: false, octave: -1, impulse: 1.0 },
        { id: 'perc', name: 'PLUCK', steps: 16, hits: 11, rotation: 3, muted: false, octave: 1, impulse: 0.90 },
        { id: 'arp', name: 'ARP', steps: 9, hits: 5, rotation: 1, muted: false, octave: 2, impulse: 0.78 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 4, rotation: 2, muted: false, octave: 0, impulse: 0.82 },
      ],
    },
    patches: [
      { id: 'reac_1', source: 'fftBass', target: 'particleGravity', depth: 0.65 },
      { id: 'reac_2', source: 'fftMid', target: 'particleSwirl', depth: -0.58 },
      { id: 'reac_3', source: 'seqGate', target: 'chromatic', depth: 0.60 },
      { id: 'reac_4', source: 'fftBass', target: 'bloom', depth: 0.50 },
      { id: 'reac_5', source: 'lfo1', target: 'fmIndex', depth: 0.48 },
      { id: 'reac_6', source: 'lfo2', target: 'cutoff', depth: 0.45 },
    ],
    lfos: [
      { rate: 0.92, shape: 'square' },
      { rate: 0.46, shape: 'saw' },
    ],
  }),

  makePreset({
    id: 'zen',
    name: 'Mitosis Garden',
    subtitle: 'Meditative cellular division & warm ambient sine harmonics',
    accent: '#00b894',
    engine: 'rd',
    theme: 'daylight',
    palette: 'bioluminescent',
    sim: {
      bloom: 0.46,
      exposure: 1.08,
      chromatic: 0.08,
      grain: 0.06,
      rdFeed: 0.028,
      rdKill: 0.062,
      rdSpeed: 8,
      rdScale: 1.0,
      rdBrush: 0.042,
      rdRelief: 0.78,
    },
    audio: {
      masterVolume: 0.68,
      bpm: 84,
      swing: 0.22,
      scale: 'hirajoshi',
      rootNote: 53,
      waveform: 'sine',
      detune: 9,
      fmIndex: 0.18,
      fmRatio: 2.0,
      subLevel: 0.32,
      cutoff: 2600,
      resonance: 1.8,
      attack: 0.085,
      release: 1.35,
      delayTime: 0.535,
      delayFeedback: 0.56,
      delayMix: 0.42,
      reverbMix: 0.72,
      tracks: [
        { id: 'kick', name: 'SUB', steps: 16, hits: 2, rotation: 0, muted: false, octave: -1, impulse: 0.65 },
        { id: 'perc', name: 'PLUCK', steps: 16, hits: 3, rotation: 5, muted: false, octave: 1, impulse: 0.52 },
        { id: 'arp', name: 'ARP', steps: 13, hits: 4, rotation: 2, muted: false, octave: 2, impulse: 0.48 },
        { id: 'pad', name: 'CHORD', steps: 16, hits: 2, rotation: 8, muted: false, octave: 0, impulse: 0.75 },
      ],
    },
    patches: [
      { id: 'zen_1', source: 'lfo1', target: 'rdFeed', depth: 0.09 },
      { id: 'zen_2', source: 'lfo2', target: 'cutoff', depth: 0.24 },
      { id: 'zen_3', source: 'simEnergy', target: 'reverbMix', depth: 0.26 },
      { id: 'zen_4', source: 'fftMid', target: 'bloom', depth: 0.24 },
      { id: 'zen_5', source: 'pointerY', target: 'delayFeedback', depth: 0.25 },
      { id: 'zen_6', source: 'lfo1', target: 'fmIndex', depth: 0.16 },
    ],
    lfos: [
      { rate: 0.09, shape: 'sine' },
      { rate: 0.19, shape: 'sine' },
    ],
  }),
];

function sanitizeState(candidate) {
  const base = deepClone(DEFAULT_STATE);
  if (!isPlainObject(candidate)) return base;

  if (VALID_ENGINES.has(candidate.engine)) base.engine = candidate.engine;
  if (VALID_THEMES.has(candidate.theme)) base.theme = candidate.theme;
  if (VALID_PALETTES.has(candidate.palette)) base.palette = candidate.palette;
  if (VALID_DEBUG_PASSES.has(candidate.debugPass)) base.debugPass = candidate.debugPass;

  if (isPlainObject(candidate.sim)) {
    const s = candidate.sim;
    base.sim.bloom = clamp(finiteOr(s.bloom, base.sim.bloom), 0, 2);
    base.sim.exposure = clamp(finiteOr(s.exposure, base.sim.exposure), 0.3, 3.0);
    base.sim.chromatic = clamp(finiteOr(s.chromatic, base.sim.chromatic), 0, 1.5);
    base.sim.grain = clamp(finiteOr(s.grain, base.sim.grain), 0, 0.6);
    base.sim.fluidDissipation = clamp(finiteOr(s.fluidDissipation, base.sim.fluidDissipation), 0.85, 0.9995);
    base.sim.fluidVelocityDissipation = clamp(finiteOr(s.fluidVelocityDissipation, base.sim.fluidVelocityDissipation), 0.85, 0.9995);
    base.sim.fluidCurl = clamp(finiteOr(s.fluidCurl, base.sim.fluidCurl), 0, 100);
    base.sim.fluidSplatRadius = clamp(finiteOr(s.fluidSplatRadius, base.sim.fluidSplatRadius), 0.05, 1.0);
    base.sim.fluidPressureIters = Math.round(clamp(finiteOr(s.fluidPressureIters, base.sim.fluidPressureIters), 4, 48));
    base.sim.fluidSpecular = clamp(finiteOr(s.fluidSpecular, base.sim.fluidSpecular), 0, 1.5);
    if (typeof s.fluidPaintObstacles === 'boolean') base.sim.fluidPaintObstacles = s.fluidPaintObstacles;

    base.sim.rdFeed = clamp(finiteOr(s.rdFeed, base.sim.rdFeed), 0.01, 0.09);
    base.sim.rdKill = clamp(finiteOr(s.rdKill, base.sim.rdKill), 0.04, 0.075);
    base.sim.rdSpeed = Math.round(clamp(finiteOr(s.rdSpeed, base.sim.rdSpeed), 1, 24));
    base.sim.rdScale = clamp(finiteOr(s.rdScale, base.sim.rdScale), 0.25, 4.0);
    base.sim.rdBrush = clamp(finiteOr(s.rdBrush, base.sim.rdBrush), 0.01, 0.25);
    base.sim.rdRelief = clamp(finiteOr(s.rdRelief, base.sim.rdRelief), 0, 1.5);

    base.sim.particleGravity = clamp(finiteOr(s.particleGravity, base.sim.particleGravity), 0, 5.0);
    base.sim.particleDamping = clamp(finiteOr(s.particleDamping, base.sim.particleDamping), 0.90, 0.999);
    base.sim.particleSwirl = clamp(finiteOr(s.particleSwirl, base.sim.particleSwirl), -2.0, 2.0);
    base.sim.particleTrail = clamp(finiteOr(s.particleTrail, base.sim.particleTrail), 0.5, 0.99);
    base.sim.particleTurbulence = clamp(finiteOr(s.particleTurbulence, base.sim.particleTurbulence), 0, 2.0);
    if (VALID_ATTRACTOR_MODES.has(s.particleAttractorMode)) {
      base.sim.particleAttractorMode = s.particleAttractorMode;
    }

    if (VALID_RM_SCENES.has(s.rmScene)) base.sim.rmScene = s.rmScene;
    base.sim.rmPower = clamp(finiteOr(s.rmPower, base.sim.rmPower), 2.0, 16.0);
    base.sim.rmMorph = clamp(finiteOr(s.rmMorph, base.sim.rmMorph), 0, 1.0);
    base.sim.rmSpeed = clamp(finiteOr(s.rmSpeed, base.sim.rmSpeed), 0, 2.0);
    base.sim.rmGlow = clamp(finiteOr(s.rmGlow, base.sim.rmGlow), 0, 1.5);
    base.sim.rmRefract = clamp(finiteOr(s.rmRefract, base.sim.rmRefract), 0, 1.5);
  }

  if (isPlainObject(candidate.audio)) {
    const a = candidate.audio;
    base.audio.masterVolume = clamp(finiteOr(a.masterVolume, base.audio.masterVolume), 0, 1);
    base.audio.bpm = Math.round(clamp(finiteOr(a.bpm, base.audio.bpm), 40, 220));
    base.audio.swing = clamp(finiteOr(a.swing, base.audio.swing), 0, 0.65);
    if (VALID_SCALES.has(a.scale)) base.audio.scale = a.scale;
    base.audio.rootNote = Math.round(clamp(finiteOr(a.rootNote, base.audio.rootNote), 24, 72));
    if (VALID_WAVEFORMS.has(a.waveform)) base.audio.waveform = a.waveform;
    base.audio.detune = clamp(finiteOr(a.detune, base.audio.detune), 0, 60);
    base.audio.fmIndex = clamp(finiteOr(a.fmIndex, base.audio.fmIndex), 0, 4.0);
    base.audio.fmRatio = clamp(finiteOr(a.fmRatio, base.audio.fmRatio), 0.25, 8.0);
    base.audio.subLevel = clamp(finiteOr(a.subLevel, base.audio.subLevel), 0, 1.0);
    base.audio.cutoff = clamp(finiteOr(a.cutoff, base.audio.cutoff), 60, 16000);
    base.audio.resonance = clamp(finiteOr(a.resonance, base.audio.resonance), 0.5, 20);
    base.audio.attack = clamp(finiteOr(a.attack, base.audio.attack), 0.002, 2.0);
    base.audio.release = clamp(finiteOr(a.release, base.audio.release), 0.03, 4.0);
    base.audio.delayTime = clamp(finiteOr(a.delayTime, base.audio.delayTime), 0.04, 1.5);
    base.audio.delayFeedback = clamp(finiteOr(a.delayFeedback, base.audio.delayFeedback), 0, 0.88);
    base.audio.delayMix = clamp(finiteOr(a.delayMix, base.audio.delayMix), 0, 1.0);
    base.audio.reverbMix = clamp(finiteOr(a.reverbMix, base.audio.reverbMix), 0, 1.0);
    if (typeof a.touchPlay === 'boolean') base.audio.touchPlay = a.touchPlay;

    if (Array.isArray(a.tracks) && a.tracks.length === 4) {
      base.audio.tracks = base.audio.tracks.map((defTrack, idx) => {
        const t = a.tracks[idx];
        if (!isPlainObject(t)) return defTrack;
        const steps = Math.round(clamp(finiteOr(t.steps, defTrack.steps), 3, 16));
        const hits = Math.round(clamp(finiteOr(t.hits, defTrack.hits), 0, steps));
        const rotation = Math.round(clamp(finiteOr(t.rotation, defTrack.rotation), 0, Math.max(0, steps - 1)));
        return {
          id: defTrack.id,
          name: defTrack.name,
          steps,
          hits,
          rotation,
          muted: typeof t.muted === 'boolean' ? t.muted : defTrack.muted,
          octave: Math.round(clamp(finiteOr(t.octave, defTrack.octave), -2, 3)),
          impulse: clamp(finiteOr(t.impulse, defTrack.impulse), 0, 1),
        };
      });
    }
  }

  if (Array.isArray(candidate.patches)) {
    base.patches = candidate.patches
      .filter((p) => isPlainObject(p) && typeof p.source === 'string' && typeof p.target === 'string')
      .slice(0, 32)
      .map((p, idx) => ({
        id: typeof p.id === 'string' && p.id.length > 0 ? p.id : `p_${idx}_${p.source}_${p.target}`,
        source: p.source,
        target: p.target,
        depth: clamp(finiteOr(p.depth, 0.4), -1, 1),
      }));
  }

  if (Array.isArray(candidate.lfos) && candidate.lfos.length >= 2) {
    base.lfos = [0, 1].map((i) => {
      const l = candidate.lfos[i];
      const def = base.lfos[i];
      if (!isPlainObject(l)) return def;
      return {
        rate: clamp(finiteOr(l.rate, def.rate), 0.02, 12.0),
        shape: VALID_LFO_SHAPES.has(l.shape) ? l.shape : def.shape,
      };
    });
  }

  return base;
}

// Safe localStorage wrapper with in-memory fallback
const memoryStorage = new Map();

function safeStorageGet(key) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      return globalThis.localStorage.getItem(key);
    }
  } catch {
    // Fallback to memory storage
  }
  return memoryStorage.has(key) ? memoryStorage.get(key) : null;
}

function safeStorageSet(key, value) {
  memoryStorage.set(key, value);
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore quota / security errors gracefully
  }
}

// UTF-8 safe base64url encode/decode (works in both browsers and Node.js)
function encodeBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof globalThis.btoa === 'function'
    ? globalThis.btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(b64url) {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  let bytes;
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(padded);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else {
    bytes = new Uint8Array(Buffer.from(padded, 'base64'));
  }
  return new TextDecoder().decode(bytes);
}

function buildCompactPayload(state) {
  const payload = {};
  if (state.engine !== DEFAULT_STATE.engine) payload.engine = state.engine;
  if (state.theme !== DEFAULT_STATE.theme) payload.theme = state.theme;
  if (state.palette !== DEFAULT_STATE.palette) payload.palette = state.palette;
  if (state.debugPass !== DEFAULT_STATE.debugPass) payload.debugPass = state.debugPass;

  const simDiff = {};
  for (const k of Object.keys(DEFAULT_STATE.sim)) {
    if (state.sim[k] !== DEFAULT_STATE.sim[k]) {
      simDiff[k] = typeof state.sim[k] === 'number'
        ? Number(state.sim[k].toFixed(4))
        : state.sim[k];
    }
  }
  if (Object.keys(simDiff).length > 0) payload.sim = simDiff;

  const audioDiff = {};
  for (const k of Object.keys(DEFAULT_STATE.audio)) {
    if (k === 'enabled' || k === 'playing') continue;
    if (k === 'tracks') {
      if (JSON.stringify(state.audio.tracks) !== JSON.stringify(DEFAULT_STATE.audio.tracks)) {
        audioDiff.tracks = state.audio.tracks;
      }
    } else if (state.audio[k] !== DEFAULT_STATE.audio[k]) {
      audioDiff[k] = typeof state.audio[k] === 'number'
        ? Number(state.audio[k].toFixed(4))
        : state.audio[k];
    }
  }
  if (Object.keys(audioDiff).length > 0) payload.audio = audioDiff;

  if (JSON.stringify(state.patches) !== JSON.stringify(DEFAULT_STATE.patches)) {
    payload.patches = state.patches.map((p) => ({
      id: p.id,
      source: p.source,
      target: p.target,
      depth: Number(p.depth.toFixed(3)),
    }));
  }

  if (JSON.stringify(state.lfos) !== JSON.stringify(DEFAULT_STATE.lfos)) {
    payload.lfos = state.lfos.map((l) => ({
      rate: Number(l.rate.toFixed(3)),
      shape: l.shape,
    }));
  }

  return payload;
}

export function createStore(initialState = null) {
  let state = initialState ? sanitizeState(initialState) : deepClone(DEFAULT_STATE);
  const listeners = new Set();
  const undoStack = [];
  const redoStack = [];
  let pendingHistorySnapshot = null;
  let patchCounter = 1;

  function loadUserPresetsRaw() {
    const raw = safeStorageGet(STORAGE_KEY_USER_PRESETS);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveUserPresetsRaw(list) {
    safeStorageSet(STORAGE_KEY_USER_PRESETS, JSON.stringify(list));
  }

  function pushUndoSnapshot(snapshot) {
    undoStack.push(snapshot);
    if (undoStack.length > MAX_HISTORY) {
      undoStack.shift();
    }
    redoStack.length = 0;
  }

  function notify(meta = {}) {
    for (const fn of listeners) {
      try {
        fn(state, meta);
      } catch (err) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[AETHER store] subscriber error:', err);
        }
      }
    }
  }

  function preserveLiveFlags(targetState) {
    targetState.audio.enabled = state.audio.enabled;
    targetState.audio.playing = state.audio.playing;
    targetState.zenMode = state.zenMode;
    targetState.patchbayOpen = state.patchbayOpen;
  }

  function getState() {
    return state;
  }

  function set(path, value, opts = {}) {
    const recordHistory = opts.recordHistory !== false && !EPHEMERAL_PATHS.has(path);
    const current = getByPath(state, path);
    const unchanged = Object.is(current, value);

    // Handle commit of a continuous knob drag (onCommit passes final value with recordHistory: true)
    if (recordHistory && pendingHistorySnapshot !== null) {
      if (!unchanged) {
        setByPath(state, path, value);
      }
      if (JSON.stringify(pendingHistorySnapshot) !== JSON.stringify(state)) {
        pushUndoSnapshot(pendingHistorySnapshot);
      }
      pendingHistorySnapshot = null;
      notify({ type: 'set', path, value });
      return true;
    }

    if (unchanged && !opts.force) {
      return false;
    }

    if (!recordHistory && !EPHEMERAL_PATHS.has(path) && pendingHistorySnapshot === null) {
      pendingHistorySnapshot = deepClone(state);
    } else if (recordHistory) {
      pushUndoSnapshot(deepClone(state));
    }

    setByPath(state, path, value);

    // Keep track hits & rotation valid if track steps shrunk
    const trackStepMatch = /^audio\.tracks\.(\d+)\.steps$/.exec(path);
    if (trackStepMatch) {
      const idx = Number(trackStepMatch[1]);
      const track = state.audio.tracks[idx];
      if (track) {
        track.steps = Math.round(clamp(track.steps, 3, 16));
        track.hits = Math.round(clamp(track.hits, 0, track.steps));
        track.rotation = Math.round(clamp(track.rotation, 0, Math.max(0, track.steps - 1)));
      }
    }

    notify({ type: 'set', path, value });
    return true;
  }

  function patch(partial, opts = {}) {
    if (!isPlainObject(partial)) return false;
    const recordHistory = opts.recordHistory !== false;

    if (recordHistory) {
      const baseSnap = pendingHistorySnapshot ?? deepClone(state);
      pendingHistorySnapshot = null;
      pushUndoSnapshot(baseSnap);
    } else if (pendingHistorySnapshot === null) {
      pendingHistorySnapshot = deepClone(state);
    }

    deepMerge(state, partial);
    notify({ type: 'patch', partial });
    return true;
  }

  function applyPreset(presetId) {
    const preset =
      PRESETS.find((p) => p.id === presetId) ||
      loadUserPresetsRaw().find((p) => p.id === presetId);
    if (!preset) return false;

    const baseSnap = pendingHistorySnapshot ?? deepClone(state);
    pendingHistorySnapshot = null;
    pushUndoSnapshot(baseSnap);

    const next = sanitizeState({
      engine: preset.engine,
      theme: preset.theme,
      palette: preset.palette,
      debugPass: 'beauty',
      sim: preset.sim,
      audio: preset.audio,
      patches: preset.patches,
      lfos: preset.lfos,
    });
    preserveLiveFlags(next);
    state = next;
    notify({ type: 'preset', presetId });
    return true;
  }

  function undo() {
    if (pendingHistorySnapshot !== null) {
      const prev = pendingHistorySnapshot;
      pendingHistorySnapshot = null;
      redoStack.push(deepClone(state));
      preserveLiveFlags(prev);
      state = prev;
      notify({ type: 'undo' });
      return true;
    }
    if (undoStack.length === 0) return false;
    redoStack.push(deepClone(state));
    const prev = undoStack.pop();
    preserveLiveFlags(prev);
    state = prev;
    notify({ type: 'undo' });
    return true;
  }

  function redo() {
    if (redoStack.length === 0) return false;
    pendingHistorySnapshot = null;
    undoStack.push(deepClone(state));
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    const next = redoStack.pop();
    preserveLiveFlags(next);
    state = next;
    notify({ type: 'redo' });
    return true;
  }

  function canUndo() {
    return undoStack.length > 0 || pendingHistorySnapshot !== null;
  }

  function canRedo() {
    return redoStack.length > 0;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function saveUserPreset(name) {
    const cleanName = String(name || '').trim().slice(0, 40) || `Custom ${state.engine.toUpperCase()}`;
    const list = loadUserPresetsRaw();
    const id = `user_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const accentByTheme = {
      obsidian: '#00f0ff',
      amber: '#ff9a2e',
      ultraviolet: '#c084fc',
      daylight: '#2b6cff',
    };
    const audioCopy = deepClone(state.audio);
    audioCopy.enabled = false;
    audioCopy.playing = false;

    const entry = {
      id,
      name: cleanName,
      subtitle: `${state.engine} · ${state.palette} · ${state.audio.bpm} BPM`,
      accent: accentByTheme[state.theme] || '#00f0ff',
      isUserPreset: true,
      createdAt: Date.now(),
      engine: state.engine,
      theme: state.theme,
      palette: state.palette,
      sim: deepClone(state.sim),
      audio: audioCopy,
      patches: deepClone(state.patches),
      lfos: deepClone(state.lfos),
    };
    list.unshift(entry);
    saveUserPresetsRaw(list.slice(0, 32));
    notify({ type: 'userPresetsChanged' });
    return deepClone(entry);
  }

  function getUserPresets() {
    return deepClone(loadUserPresetsRaw());
  }

  function deleteUserPreset(id) {
    const list = loadUserPresetsRaw();
    const next = list.filter((p) => p.id !== id);
    if (next.length === list.length) return false;
    saveUserPresetsRaw(next);
    notify({ type: 'userPresetsChanged' });
    return true;
  }

  function addPatch(source, target, depth = 0.45) {
    if (!source || !target) return null;
    const clampedDepth = clamp(finiteOr(depth, 0.45), -1, 1);
    const existing = state.patches.find((p) => p.source === source && p.target === target);

    const baseSnap = pendingHistorySnapshot ?? deepClone(state);
    pendingHistorySnapshot = null;
    pushUndoSnapshot(baseSnap);

    if (existing) {
      existing.depth = clampedDepth;
      notify({ type: 'patchUpdate', id: existing.id });
      return deepClone(existing);
    }

    const newPatch = {
      id: `p_${Date.now().toString(36)}_${patchCounter++}`,
      source,
      target,
      depth: clampedDepth,
    };
    state.patches.push(newPatch);
    notify({ type: 'patchAdd', patch: newPatch });
    return deepClone(newPatch);
  }

  function updatePatch(id, depth, opts = {}) {
    const idx = state.patches.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    const clampedDepth = clamp(finiteOr(depth, 0), -1, 1);
    const recordHistory = opts.recordHistory !== false;

    if (recordHistory && pendingHistorySnapshot !== null) {
      state.patches[idx].depth = clampedDepth;
      if (JSON.stringify(pendingHistorySnapshot) !== JSON.stringify(state)) {
        pushUndoSnapshot(pendingHistorySnapshot);
      }
      pendingHistorySnapshot = null;
      notify({ type: 'patchUpdate', id });
      return true;
    }

    if (Object.is(state.patches[idx].depth, clampedDepth)) return false;

    if (!recordHistory && pendingHistorySnapshot === null) {
      pendingHistorySnapshot = deepClone(state);
    } else if (recordHistory) {
      pushUndoSnapshot(deepClone(state));
    }

    state.patches[idx].depth = clampedDepth;
    notify({ type: 'patchUpdate', id });
    return true;
  }

  function removePatch(id) {
    const idx = state.patches.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    const baseSnap = pendingHistorySnapshot ?? deepClone(state);
    pendingHistorySnapshot = null;
    pushUndoSnapshot(baseSnap);

    state.patches.splice(idx, 1);
    notify({ type: 'patchRemove', id });
    return true;
  }

  function clearPatches() {
    if (state.patches.length === 0) return false;
    const baseSnap = pendingHistorySnapshot ?? deepClone(state);
    pendingHistorySnapshot = null;
    pushUndoSnapshot(baseSnap);

    state.patches = [];
    notify({ type: 'patchesClear' });
    return true;
  }

  function resetPatches() {
    const baseSnap = pendingHistorySnapshot ?? deepClone(state);
    pendingHistorySnapshot = null;
    pushUndoSnapshot(baseSnap);

    state.patches = deepClone(DEFAULT_STATE.patches);
    notify({ type: 'patchesReset' });
    return true;
  }

  function encodeToHash() {
    const payload = buildCompactPayload(state);
    const encoded = encodeBase64Url(JSON.stringify(payload));
    const hash = `#s=${encoded}`;
    try {
      if (typeof globalThis.window !== 'undefined' && globalThis.window.history?.replaceState) {
        globalThis.window.history.replaceState(null, '', hash);
      }
    } catch {
      // Safe fallback in restricted origins / file:// / Node
    }
    return hash;
  }

  function loadFromHash(customHash) {
    const rawHash =
      typeof customHash === 'string'
        ? customHash
        : typeof globalThis.window !== 'undefined'
          ? globalThis.window.location?.hash || ''
          : '';
    if (!rawHash) return false;
    const match = /(?:^#|&)s=([A-Za-z0-9\-_]+)/.exec(rawHash.startsWith('#') ? rawHash : `#${rawHash}`);
    if (!match || !match[1]) return false;

    try {
      const json = decodeBase64Url(match[1]);
      const parsed = JSON.parse(json);
      if (!isPlainObject(parsed)) return false;

      const merged = deepClone(DEFAULT_STATE);
      deepMerge(merged, parsed);
      const next = sanitizeState(merged);
      preserveLiveFlags(next);
      state = next;
      pendingHistorySnapshot = null;
      notify({ type: 'loadHash' });
      return true;
    } catch {
      return false;
    }
  }

  function reset() {
    const baseSnap = pendingHistorySnapshot ?? deepClone(state);
    pendingHistorySnapshot = null;
    pushUndoSnapshot(baseSnap);

    const next = deepClone(DEFAULT_STATE);
    preserveLiveFlags(next);
    state = next;
    notify({ type: 'reset' });
    return true;
  }

  return {
    getState,
    set,
    patch,
    applyPreset,
    undo,
    redo,
    canUndo,
    canRedo,
    subscribe,
    saveUserPreset,
    getUserPresets,
    deleteUserPreset,
    addPatch,
    updatePatch,
    removePatch,
    clearPatches,
    resetPatches,
    encodeToHash,
    loadFromHash,
    reset,
  };
}
