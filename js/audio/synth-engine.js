/**
 * AETHER — Polyphonic Web Audio Modular Synthesizer Engine
 * Dual detuned oscillators + FM + Sub + Noise transient -> Resonant Filter ->
 * Stereo Ping-Pong Delay + Procedural Convolution Reverb -> Soft-Clipper/Limiter -> Dual Analysers.
 * Zero-dependency ES Module.
 */

function defineScale(name, intervals) {
  const arr = [...intervals];
  Object.defineProperties(arr, {
    name: { value: name, enumerable: false },
    label: { value: name, enumerable: false },
    intervals: { value: arr, enumerable: false },
  });
  return arr;
}

export const SCALES = {
  minorPentatonic: defineScale('Minor Pentatonic', [0, 3, 5, 7, 10]),
  dorian:          defineScale('Dorian',           [0, 2, 3, 5, 7, 9, 10]),
  lydian:          defineScale('Lydian',           [0, 2, 4, 6, 7, 9, 11]),
  phrygian:        defineScale('Phrygian',         [0, 1, 3, 5, 7, 8, 10]),
  hirajoshi:       defineScale('Hirajoshi',        [0, 2, 3, 7, 8]),
  wholeTone:       defineScale('Whole Tone',       [0, 2, 4, 6, 8, 10]),
  chromatic:       defineScale('Chromatic',        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
};

const VALID_OSC_TYPES = new Set(['sine', 'triangle', 'sawtooth', 'square']);
const MAX_VOICES = 8;

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function finiteOr(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function midiToFreq(midi) {
  const m = finiteOr(midi, 60);
  return 440 * Math.pow(2, (m - 69) / 12);
}

export function quantizeToScale(norm01, scaleName = 'minorPentatonic', rootNote = 48, octaves = 2) {
  const scale = SCALES[scaleName] || SCALES.minorPentatonic;
  const intervals = Array.isArray(scale) ? scale : scale.intervals;
  const clamped = clamp(finiteOr(norm01, 0), 0, 1);
  const octCount = Math.max(1, Math.round(finiteOr(octaves, 2)));
  const totalNotes = intervals.length * octCount;
  const index = Math.min(totalNotes, Math.floor(clamped * (totalNotes + 0.9999)));
  const octOffset = Math.floor(index / intervals.length);
  const degree = index % intervals.length;
  const root = Math.round(finiteOr(rootNote, 48));
  return clamp(root + octOffset * 12 + intervals[degree], 12, 115);
}

// Deterministic Mulberry32 PRNG for reproducible stereo reverb IR & noise buffer
function createMulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSoftClipCurve(samples = 1024) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Smooth warm tanh saturation preserving unity gain around 0
    curve[i] = Math.tanh(x * 1.45) / Math.tanh(1.45);
  }
  return curve;
}

function createStereoReverbIR(ctx, durationSec = 2.6, decay = 2.8) {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const rng = createMulberry32(0xa374e501);

  // Early reflections (deterministic stereo studio hall taps in first 65ms)
  const earlyTaps = [
    { ms: 9,  gainL: 0.45, gainR: 0.20 },
    { ms: 15, gainL: 0.18, gainR: 0.42 },
    { ms: 23, gainL: 0.34, gainR: 0.28 },
    { ms: 31, gainL: 0.22, gainR: 0.36 },
    { ms: 42, gainL: 0.26, gainR: 0.19 },
    { ms: 54, gainL: 0.16, gainR: 0.24 },
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lpState = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Smooth onset fade-in (12ms) + exponential tail decay
      const onset = Math.min(1, i / (sampleRate * 0.012));
      const env = onset * Math.pow(1 - t, decay);
      const white = rng() * 2 - 1;
      // Progressive high-frequency air absorption damping
      const dampCoeff = 0.22 + 0.62 * t;
      lpState = lpState * dampCoeff + white * (1 - dampCoeff);
      data[i] = lpState * env * 0.48;
    }

    for (const tap of earlyTaps) {
      const idx = Math.floor((tap.ms / 1000) * sampleRate);
      if (idx >= 0 && idx < length) {
        data[idx] += (ch === 0 ? tap.gainL : tap.gainR) * 0.35;
      }
    }
  }
  return buffer;
}

function createNoiseBuffer(ctx, durationSec = 1.0) {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const rng = createMulberry32(0x51a7c90d);
  for (let i = 0; i < length; i++) {
    data[i] = rng() * 2 - 1;
  }
  return buffer;
}

function defaultAudioParams() {
  return {
    masterVolume: 0.72,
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
  };
}

export class SynthEngine {
  constructor() {
    this.ctx = null;
    this._initialized = false;
    this._muted = false;
    this._lastAudioState = defaultAudioParams();
    this._lastModValues = {};

    // Active voice pool (capped at MAX_VOICES)
    this._voices = [];
    this._heldVoices = new Map();

    // Pointer trigger rate-limiter
    this._lastPointerNote = { midi: -1, time: 0 };

    // Pre-allocated silent buffers so visualizers never allocate or crash
    this._waveData = new Uint8Array(256);
    this._waveData.fill(128);
    this._freqData = new Uint8Array(128);
    this._bands = { bass: 0, mid: 0, high: 0, rms: 0 };

    // Audio nodes (populated on init)
    this._voiceBus = null;
    this._dryGain = null;
    this._delaySend = null;
    this._delayL = null;
    this._delayR = null;
    this._fbL = null;
    this._fbR = null;
    this._reverbSend = null;
    this._masterGain = null;
    this._muteGain = null;
    this._waveAnalyser = null;
    this._fftAnalyser = null;
    this._noiseBuffer = null;
  }

  init() {
    if (this._initialized && this.ctx) return true;
    const AudioCtx =
      typeof globalThis.window !== 'undefined'
        ? globalThis.window.AudioContext || globalThis.window.webkitAudioContext
        : null;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // 1. Voice summation bus
      const voiceBus = ctx.createGain();
      voiceBus.gain.value = 0.85;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.85;

      const masterMix = ctx.createGain();
      masterMix.gain.value = 1.0;

      voiceBus.connect(dryGain);
      dryGain.connect(masterMix);

      // 2. Stereo Ping-Pong Delay
      const delaySend = ctx.createGain();
      delaySend.gain.value = this._lastAudioState.delayMix;

      const delayPreHp = ctx.createBiquadFilter();
      delayPreHp.type = 'highpass';
      delayPreHp.frequency.value = 180;

      const delayPreLp = ctx.createBiquadFilter();
      delayPreLp.type = 'lowpass';
      delayPreLp.frequency.value = 4600;

      const delayL = ctx.createDelay(2.0);
      const delayR = ctx.createDelay(2.0);
      delayL.delayTime.value = clamp(this._lastAudioState.delayTime, 0.04, 1.5);
      delayR.delayTime.value = clamp(this._lastAudioState.delayTime, 0.04, 1.5);

      const fbL = ctx.createGain();
      const fbR = ctx.createGain();
      const initFb = clamp(this._lastAudioState.delayFeedback, 0, 0.86);
      fbL.gain.value = initFb;
      fbR.gain.value = initFb;

      const delayReturn = ctx.createGain();
      delayReturn.gain.value = 0.85;

      voiceBus.connect(delaySend);
      delaySend.connect(delayPreHp);
      delayPreHp.connect(delayPreLp);
      delayPreLp.connect(delayL);
      delayL.connect(fbL);
      fbL.connect(delayR);
      delayR.connect(fbR);
      fbR.connect(delayL);

      if (typeof ctx.createStereoPanner === 'function') {
        const panL = ctx.createStereoPanner();
        const panR = ctx.createStereoPanner();
        panL.pan.value = -0.68;
        panR.pan.value = 0.68;
        delayL.connect(panL);
        delayR.connect(panR);
        panL.connect(delayReturn);
        panR.connect(delayReturn);
      } else {
        const merger = ctx.createChannelMerger(2);
        delayL.connect(merger, 0, 0);
        delayR.connect(merger, 0, 1);
        merger.connect(delayReturn);
      }
      delayReturn.connect(masterMix);

      // 3. Procedural Stereo Algorithmic Convolution Reverb
      const reverbSend = ctx.createGain();
      reverbSend.gain.value = this._lastAudioState.reverbMix;

      const reverbHp = ctx.createBiquadFilter();
      reverbHp.type = 'highpass';
      reverbHp.frequency.value = 150;

      const convolver = ctx.createConvolver();
      convolver.normalize = true;
      convolver.buffer = createStereoReverbIR(ctx, 2.6, 2.8);

      const reverbReturn = ctx.createGain();
      reverbReturn.gain.value = 0.92;

      voiceBus.connect(reverbSend);
      reverbSend.connect(reverbHp);
      reverbHp.connect(convolver);
      convolver.connect(reverbReturn);
      reverbReturn.connect(masterMix);

      // 4. Warm Soft-Clipper -> DynamicsCompressor Limiter -> Master Gain -> Mute -> Destination
      const softClipper = ctx.createWaveShaper();
      softClipper.curve = createSoftClipCurve(1024);
      softClipper.oversample = '2x';

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 14;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.16;

      const masterGain = ctx.createGain();
      masterGain.gain.value = clamp(this._lastAudioState.masterVolume, 0, 1);

      const muteGain = ctx.createGain();
      muteGain.gain.value = this._muted ? 0 : 1;

      masterMix.connect(softClipper);
      softClipper.connect(limiter);
      limiter.connect(masterGain);
      masterGain.connect(muteGain);
      muteGain.connect(ctx.destination);

      // 5. Dual AnalyserNodes (time-domain waveform + 128-bin FFT)
      const waveAnalyser = ctx.createAnalyser();
      waveAnalyser.fftSize = 512;
      waveAnalyser.smoothingTimeConstant = 0.65;

      const fftAnalyser = ctx.createAnalyser();
      fftAnalyser.fftSize = 256; // frequencyBinCount === 128
      fftAnalyser.smoothingTimeConstant = 0.78;

      masterGain.connect(waveAnalyser);
      masterGain.connect(fftAnalyser);

      this._waveData = new Uint8Array(waveAnalyser.frequencyBinCount);
      this._waveData.fill(128);
      this._freqData = new Uint8Array(fftAnalyser.frequencyBinCount);

      this._noiseBuffer = createNoiseBuffer(ctx, 1.0);

      this._voiceBus = voiceBus;
      this._dryGain = dryGain;
      this._delaySend = delaySend;
      this._delayL = delayL;
      this._delayR = delayR;
      this._fbL = fbL;
      this._fbR = fbR;
      this._reverbSend = reverbSend;
      this._masterGain = masterGain;
      this._muteGain = muteGain;
      this._waveAnalyser = waveAnalyser;
      this._fftAnalyser = fftAnalyser;

      this._initialized = true;
      return true;
    } catch {
      this.ctx = null;
      this._initialized = false;
      return false;
    }
  }

  async resume() {
    if (!this._initialized) {
      this.init();
    }
    if (!this.ctx) return false;
    try {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  isReady() {
    return Boolean(this._initialized && this.ctx);
  }

  isRunning() {
    return Boolean(this._initialized && this.ctx && this.ctx.state === 'running');
  }

  setMasterMuted(muted) {
    this._muted = Boolean(muted);
    if (!this.ctx || !this._muteGain) return;
    try {
      const now = this.ctx.currentTime;
      this._muteGain.gain.setTargetAtTime(this._muted ? 0 : 1, now, 0.015);
    } catch {
      // Ignore if context closed
    }
  }

  applyParams(audioState, modValues = {}) {
    if (audioState && typeof audioState === 'object') {
      this._lastAudioState = { ...this._lastAudioState, ...audioState };
    }
    if (modValues && typeof modValues === 'object') {
      this._lastModValues = modValues;
    }

    if (!this._initialized || !this.ctx) return;

    try {
      const now = this.ctx.currentTime;
      const a = this._lastAudioState;
      const m = this._lastModValues;

      const vol = clamp(finiteOr(a.masterVolume, 0.72), 0, 1);
      const delayTime = clamp(finiteOr(a.delayTime, 0.375), 0.04, 1.5);
      const delayFb = clamp(finiteOr(m.delayFeedback, finiteOr(a.delayFeedback, 0.42)), 0, 0.88);
      const delayMix = clamp(finiteOr(a.delayMix, 0.30), 0, 1);
      const reverbMix = clamp(finiteOr(m.reverbMix, finiteOr(a.reverbMix, 0.38)), 0, 0.95);
      const cutoff = clamp(finiteOr(m.cutoff, finiteOr(a.cutoff, 2400)), 80, 15000);
      const resonance = clamp(finiteOr(m.resonance, finiteOr(a.resonance, 3.5)), 0.5, 18);
      const fmIndex = clamp(finiteOr(m.fmIndex, finiteOr(a.fmIndex, 0.35)), 0, 3.5);

      this._masterGain.gain.setTargetAtTime(vol, now, 0.025);
      this._delayL.delayTime.setTargetAtTime(delayTime, now, 0.04);
      this._delayR.delayTime.setTargetAtTime(delayTime, now, 0.04);
      this._fbL.gain.setTargetAtTime(delayFb, now, 0.03);
      this._fbR.gain.setTargetAtTime(delayFb, now, 0.03);
      this._delaySend.gain.setTargetAtTime(delayMix, now, 0.025);
      this._reverbSend.gain.setTargetAtTime(reverbMix, now, 0.025);

      // Modulate live sustained voices smoothly
      for (let i = 0; i < this._voices.length; i++) {
        const v = this._voices[i];
        if (v.filter) {
          v.filter.frequency.setTargetAtTime(cutoff, now, 0.03);
          v.filter.Q.setTargetAtTime(resonance, now, 0.03);
        }
        if (v.fmGain && v.baseFreq) {
          v.fmGain.gain.setTargetAtTime(v.baseFreq * fmIndex * v.fmDepthScale, now, 0.03);
        }
      }
    } catch {
      // Safe guard for suspended/closed contexts
    }
  }

  _pruneEndedVoices(now) {
    for (let i = this._voices.length - 1; i >= 0; i--) {
      const v = this._voices[i];
      if (!v.sustained && v.endTime > 0 && now >= v.endTime + 0.05) {
        this._voices.splice(i, 1);
      }
    }
  }

  _stealVoiceIfNeeded(now) {
    this._pruneEndedVoices(now);
    while (this._voices.length >= MAX_VOICES) {
      // Prefer stealing oldest non-sustained voice, else oldest voice
      let victimIdx = this._voices.findIndex((v) => !v.sustained);
      if (victimIdx === -1) victimIdx = 0;
      const [victim] = this._voices.splice(victimIdx, 1);
      if (victim) {
        if (victim.holdId !== null) {
          this._heldVoices.delete(victim.holdId);
        }
        victim.quickStop(now);
      }
    }
  }

  _getResolvedParams(audioState) {
    const a = audioState ? { ...this._lastAudioState, ...audioState } : this._lastAudioState;
    const m = this._lastModValues || {};
    return {
      waveform: VALID_OSC_TYPES.has(a.waveform) ? a.waveform : 'sawtooth',
      detune: clamp(finiteOr(a.detune, 14), 0, 60),
      fmIndex: clamp(finiteOr(m.fmIndex, finiteOr(a.fmIndex, 0.35)), 0, 3.5),
      fmRatio: clamp(finiteOr(a.fmRatio, 2.0), 0.25, 8.0),
      subLevel: clamp(finiteOr(a.subLevel, 0.45), 0, 1),
      cutoff: clamp(finiteOr(m.cutoff, finiteOr(a.cutoff, 2400)), 80, 15000),
      resonance: clamp(finiteOr(m.resonance, finiteOr(a.resonance, 3.5)), 0.5, 18),
      attack: clamp(finiteOr(a.attack, 0.015), 0.003, 2.0),
      release: clamp(finiteOr(a.release, 0.55), 0.03, 4.0),
      scale: a.scale || 'minorPentatonic',
      rootNote: finiteOr(a.rootNote, 48),
    };
  }

  _createPanWrapper(ctx, panValue) {
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(panValue, -0.85, 0.85);
      panner.connect(this._voiceBus);
      return panner;
    }
    return this._voiceBus;
  }

  _spawnVoice({
    midi,
    velocity = 0.7,
    duration = 0.4,
    voiceType = 'lead',
    audioState = null,
    time = null,
    sustained = false,
    holdId = null,
    brightnessBias = 1.0,
  }) {
    if (!this.isRunning()) return null;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const startTime = time != null && Number.isFinite(time) ? Math.max(now, time) : now;
    const vel = clamp(finiteOr(velocity, 0.7), 0.02, 1.0);
    const dur = clamp(finiteOr(duration, 0.4), 0.04, 6.0);
    const p = this._getResolvedParams(audioState);
    const baseFreq = clamp(midiToFreq(midi), 28, 8000);

    this._stealVoiceIfNeeded(startTime);

    const nodes = [];
    const oscs = [];
    const voiceAmp = ctx.createGain();
    voiceAmp.gain.setValueAtTime(0.0001, startTime);
    nodes.push(voiceAmp);

    let panVal = 0;
    if (voiceType === 'arp') {
      panVal = clamp(((midi - 60) / 24) * 0.55, -0.55, 0.55);
    } else if (voiceType === 'pluck') {
      panVal = (((Math.round(midi) % 5) - 2) / 2) * 0.35;
    } else if (voiceType === 'lead') {
      panVal = clamp(((midi - 58) / 28) * 0.28, -0.32, 0.32);
    }
    const outputDest = this._createPanWrapper(ctx, panVal);
    if (outputDest !== this._voiceBus) nodes.push(outputDest);
    voiceAmp.connect(outputDest);

    let voiceFilter = null;
    let voiceFmGain = null;
    let fmDepthScale = 1.6;
    let attackTime = p.attack;
    let releaseTime = p.release;
    let peakGain = vel * 0.30;

    if (voiceType === 'kick') {
      // Punchy pitch-swept analog sub kick
      const subTarget = clamp(baseFreq, 38, 72);
      const startPitch = clamp(subTarget * 3.6, 130, 260);
      attackTime = 0.004;
      releaseTime = Math.max(0.18, dur * 0.85);
      peakGain = vel * 0.58;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'sine';
      oscSub.frequency.setValueAtTime(startPitch, startTime);
      oscSub.frequency.exponentialRampToValueAtTime(subTarget, startTime + 0.068);
      oscSub.connect(voiceAmp);
      oscs.push(oscSub);
      nodes.push(oscSub);

      const oscBody = ctx.createOscillator();
      oscBody.type = 'triangle';
      oscBody.frequency.setValueAtTime(startPitch * 1.15, startTime);
      oscBody.frequency.exponentialRampToValueAtTime(subTarget * 1.5, startTime + 0.045);
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.22, startTime);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.09);
      oscBody.connect(bodyGain);
      bodyGain.connect(voiceAmp);
      oscs.push(oscBody);
      nodes.push(oscBody, bodyGain);

      // Crisp beater click transient
      if (this._noiseBuffer) {
        const clickSrc = ctx.createBufferSource();
        clickSrc.buffer = this._noiseBuffer;
        const clickBp = ctx.createBiquadFilter();
        clickBp.type = 'bandpass';
        clickBp.frequency.value = 1800;
        clickBp.Q.value = 1.5;
        const clickGain = ctx.createGain();
        clickGain.gain.setValueAtTime(vel * 0.16, startTime);
        clickGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.016);
        clickSrc.connect(clickBp);
        clickBp.connect(clickGain);
        clickGain.connect(voiceAmp);
        clickSrc.start(startTime);
        clickSrc.stop(startTime + 0.022);
        nodes.push(clickSrc, clickBp, clickGain);
      }
    } else if (voiceType === 'pluck') {
      // Snappy FM / Karplus-inspired percussive ping
      attackTime = 0.004;
      releaseTime = Math.min(0.45, Math.max(0.14, p.release * 0.5));
      peakGain = vel * 0.28;
      fmDepthScale = 2.4;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const brightCutoff = clamp(p.cutoff * brightnessBias * 2.4, 400, 14000);
      filter.frequency.setValueAtTime(brightCutoff, startTime);
      filter.frequency.exponentialRampToValueAtTime(
        clamp(p.cutoff * 0.55, 160, 4800),
        startTime + 0.14
      );
      filter.Q.setValueAtTime(clamp(p.resonance * 0.9, 0.8, 12), startTime);
      filter.connect(voiceAmp);
      voiceFilter = filter;
      nodes.push(filter);

      const carrier = ctx.createOscillator();
      carrier.type = p.waveform === 'square' ? 'sawtooth' : 'triangle';
      carrier.frequency.setValueAtTime(baseFreq, startTime);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(baseFreq * Math.max(1.5, p.fmRatio), startTime);

      const fmGain = ctx.createGain();
      const strikeFm = Math.max(baseFreq * 0.8, baseFreq * p.fmIndex * fmDepthScale);
      fmGain.gain.setValueAtTime(strikeFm, startTime);
      fmGain.gain.exponentialRampToValueAtTime(Math.max(1, strikeFm * 0.08), startTime + 0.09);
      mod.connect(fmGain);
      fmGain.connect(carrier.frequency);
      carrier.connect(filter);
      voiceFmGain = fmGain;
      oscs.push(carrier, mod);
      nodes.push(carrier, mod, fmGain);

      if (this._noiseBuffer) {
        const nSrc = ctx.createBufferSource();
        nSrc.buffer = this._noiseBuffer;
        const nBp = ctx.createBiquadFilter();
        nBp.type = 'bandpass';
        nBp.frequency.value = clamp(baseFreq * 3, 900, 7000);
        nBp.Q.value = 2.5;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(vel * 0.14, startTime);
        nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.018);
        nSrc.connect(nBp);
        nBp.connect(nGain);
        nGain.connect(filter);
        nSrc.start(startTime);
        nSrc.stop(startTime + 0.025);
        nodes.push(nSrc, nBp, nGain);
      }
    } else if (voiceType === 'arp') {
      // Crystalline FM harmonic bell
      attackTime = Math.min(0.012, p.attack);
      releaseTime = Math.min(0.65, Math.max(0.18, p.release * 0.75));
      peakGain = vel * 0.22;
      fmDepthScale = 1.9;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(clamp(p.cutoff * 1.8 * brightnessBias, 500, 15000), startTime);
      filter.frequency.exponentialRampToValueAtTime(clamp(p.cutoff * 0.9, 250, 9000), startTime + 0.22);
      filter.Q.setValueAtTime(clamp(p.resonance * 0.7, 0.7, 10), startTime);
      filter.connect(voiceAmp);
      voiceFilter = filter;
      nodes.push(filter);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(baseFreq, startTime);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(baseFreq, startTime);
      osc2.detune.setValueAtTime(p.detune * 0.8 + 4, startTime);
      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.45;

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(baseFreq * Math.max(2.0, p.fmRatio), startTime);
      const fmGain = ctx.createGain();
      const bellFm = Math.max(baseFreq * 0.35, baseFreq * p.fmIndex * fmDepthScale);
      fmGain.gain.setValueAtTime(bellFm, startTime);
      fmGain.gain.exponentialRampToValueAtTime(Math.max(1, bellFm * 0.2), startTime + 0.25);

      mod.connect(fmGain);
      fmGain.connect(osc1.frequency);
      osc1.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);

      voiceFmGain = fmGain;
      oscs.push(osc1, osc2, mod);
      nodes.push(osc1, osc2, osc2Gain, mod, fmGain);
    } else if (voiceType === 'chord') {
      // Warm lush detuned triad quantized to the active scale
      attackTime = Math.max(0.055, p.attack * 2.2);
      releaseTime = Math.max(0.65, p.release * 1.45);
      peakGain = vel * 0.24;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(clamp(p.cutoff * 0.55, 180, 4500), startTime);
      filter.frequency.exponentialRampToValueAtTime(
        clamp(p.cutoff * 1.25 * brightnessBias, 350, 10000),
        startTime + attackTime + 0.18
      );
      filter.Q.setValueAtTime(clamp(p.resonance * 0.55, 0.7, 7), startTime);
      filter.connect(voiceAmp);
      voiceFilter = filter;
      nodes.push(filter);

      // Build in-key triad from scale intervals
      const scaleArr = SCALES[p.scale] || SCALES.minorPentatonic;
      const thirdSemi = scaleArr.includes(4) && !scaleArr.includes(3) ? 4 : scaleArr.includes(3) ? 3 : scaleArr[1] || 3;
      const fifthSemi = scaleArr.includes(7) ? 7 : scaleArr[Math.min(3, scaleArr.length - 1)] || 7;
      const triadOffsets = [0, thirdSemi, fifthSemi];

      const chordMix = ctx.createGain();
      chordMix.gain.value = 0.42;
      chordMix.connect(filter);
      nodes.push(chordMix);

      for (let i = 0; i < triadOffsets.length; i++) {
        const noteFreq = clamp(midiToFreq(midi + triadOffsets[i]), 40, 6000);
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? p.waveform : 'triangle';
        osc.frequency.setValueAtTime(noteFreq, startTime);
        osc.detune.setValueAtTime((i - 1) * (p.detune * 0.7 + 5), startTime);
        osc.connect(chordMix);
        oscs.push(osc);
        nodes.push(osc);
      }

      if (p.subLevel > 0.05) {
        const sub = ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(clamp(baseFreq * 0.5, 32, 1000), startTime);
        const subGain = ctx.createGain();
        subGain.gain.value = p.subLevel * 0.35;
        sub.connect(subGain);
        subGain.connect(filter);
        oscs.push(sub);
        nodes.push(sub, subGain);
      }
    } else {
      // 'lead': Full dual detuned oscillators + FM modulator + Sub + Noise transient
      peakGain = vel * 0.28;
      fmDepthScale = 1.8;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const envStartCutoff = clamp(p.cutoff * 1.9 * brightnessBias, 300, 15000);
      const envSustainCutoff = clamp(p.cutoff * brightnessBias, 120, 14000);
      filter.frequency.setValueAtTime(envStartCutoff, startTime);
      filter.frequency.exponentialRampToValueAtTime(envSustainCutoff, startTime + Math.max(0.08, attackTime + 0.16));
      filter.Q.setValueAtTime(p.resonance, startTime);
      filter.connect(voiceAmp);
      voiceFilter = filter;
      nodes.push(filter);

      const osc1 = ctx.createOscillator();
      osc1.type = p.waveform;
      osc1.frequency.setValueAtTime(baseFreq, startTime);
      osc1.detune.setValueAtTime(-p.detune, startTime);

      const osc2 = ctx.createOscillator();
      osc2.type = p.waveform;
      osc2.frequency.setValueAtTime(baseFreq, startTime);
      osc2.detune.setValueAtTime(p.detune, startTime);

      const oscMix = ctx.createGain();
      oscMix.gain.value = 0.55;
      osc1.connect(oscMix);
      osc2.connect(oscMix);
      oscMix.connect(filter);
      oscs.push(osc1, osc2);
      nodes.push(osc1, osc2, oscMix);

      // FM modulator
      const fmOsc = ctx.createOscillator();
      fmOsc.type = 'sine';
      fmOsc.frequency.setValueAtTime(baseFreq * p.fmRatio, startTime);
      const fmGain = ctx.createGain();
      fmGain.gain.setValueAtTime(baseFreq * p.fmIndex * fmDepthScale, startTime);
      fmOsc.connect(fmGain);
      fmGain.connect(osc1.frequency);
      fmGain.connect(osc2.frequency);
      voiceFmGain = fmGain;
      oscs.push(fmOsc);
      nodes.push(fmOsc, fmGain);

      // Sub-oscillator (1 octave down)
      if (p.subLevel > 0.01) {
        const subOsc = ctx.createOscillator();
        subOsc.type = 'sine';
        subOsc.frequency.setValueAtTime(clamp(baseFreq * 0.5, 28, 2000), startTime);
        const subGain = ctx.createGain();
        subGain.gain.value = p.subLevel * 0.48;
        subOsc.connect(subGain);
        subGain.connect(filter);
        oscs.push(subOsc);
        nodes.push(subOsc, subGain);
      }

      // Subtle filtered noise transient
      if (this._noiseBuffer) {
        const noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = this._noiseBuffer;
        const noiseHp = ctx.createBiquadFilter();
        noiseHp.type = 'bandpass';
        noiseHp.frequency.value = clamp(baseFreq * 2.5, 800, 6000);
        noiseHp.Q.value = 1.2;
        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(vel * 0.06, startTime);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.018);
        noiseSrc.connect(noiseHp);
        noiseHp.connect(noiseGain);
        noiseGain.connect(filter);
        noiseSrc.start(startTime);
        noiseSrc.stop(startTime + 0.025);
        nodes.push(noiseSrc, noiseHp, noiseGain);
      }
    }

    // Start oscillators
    for (let i = 0; i < oscs.length; i++) {
      oscs[i].start(startTime);
    }

    // Click-free ADSR envelope
    const attackEnd = startTime + attackTime;
    voiceAmp.gain.linearRampToValueAtTime(peakGain, attackEnd);

    let stopped = false;
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      for (let i = 0; i < nodes.length; i++) {
        try {
          nodes[i].disconnect();
        } catch {
          // Ignore already disconnected
        }
      }
      const idx = this._voices.indexOf(voiceRecord);
      if (idx !== -1) this._voices.splice(idx, 1);
    };

    const scheduleStopAt = (stopAt) => {
      for (let i = 0; i < oscs.length; i++) {
        try {
          oscs[i].stop(stopAt + 0.02);
        } catch {
          // Ignore already stopped
        }
      }
      if (oscs[0]) {
        oscs[0].onended = cleanup;
      }
    };

    const voiceRecord = {
      holdId,
      sustained,
      startTime,
      endTime: 0,
      baseFreq,
      filter: voiceFilter,
      fmGain: voiceFmGain,
      fmDepthScale,
      release: (relTime = releaseTime) => {
        if (stopped || !this.ctx) return;
        const tNow = Math.max(this.ctx.currentTime, startTime + 0.005);
        const rel = clamp(finiteOr(relTime, 0.35), 0.025, 4.0);
        const endAt = tNow + rel;
        voiceRecord.sustained = false;
        voiceRecord.endTime = endAt;
        try {
          voiceAmp.gain.cancelScheduledValues(tNow);
          voiceAmp.gain.setValueAtTime(Math.max(0.0001, voiceAmp.gain.value), tNow);
          voiceAmp.gain.exponentialRampToValueAtTime(0.0001, endAt);
          voiceAmp.gain.linearRampToValueAtTime(0, endAt + 0.01);
        } catch {
          // Fallback safe release
        }
        scheduleStopAt(endAt + 0.015);
      },
      quickStop: (tAt) => {
        if (stopped || !this.ctx) return;
        const t = Math.max(this.ctx.currentTime, tAt || 0);
        const endAt = t + 0.018;
        voiceRecord.sustained = false;
        voiceRecord.endTime = endAt;
        try {
          voiceAmp.gain.cancelScheduledValues(t);
          voiceAmp.gain.setValueAtTime(Math.max(0.0001, voiceAmp.gain.value), t);
          voiceAmp.gain.linearRampToValueAtTime(0, endAt);
        } catch {
          // Ignore
        }
        scheduleStopAt(endAt + 0.01);
      },
    };

    if (!sustained) {
      const sustainLevel = Math.max(0.0002, peakGain * (voiceType === 'kick' || voiceType === 'pluck' ? 0.35 : 0.65));
      const releaseStart = Math.max(attackEnd + 0.01, startTime + dur * 0.55);
      const endAt = releaseStart + releaseTime;
      voiceRecord.endTime = endAt;

      voiceAmp.gain.exponentialRampToValueAtTime(sustainLevel, releaseStart);
      voiceAmp.gain.exponentialRampToValueAtTime(0.0001, endAt);
      voiceAmp.gain.linearRampToValueAtTime(0, endAt + 0.01);
      scheduleStopAt(endAt + 0.015);
    } else {
      const sustainLevel = Math.max(0.0002, peakGain * 0.72);
      voiceAmp.gain.exponentialRampToValueAtTime(sustainLevel, attackEnd + 0.14);
    }

    this._voices.push(voiceRecord);
    return voiceRecord;
  }

  triggerNote(midi, velocity = 0.7, duration = 0.4, voiceType = 'lead', audioState = null, time = null) {
    if (!this.isRunning()) return false;
    const v = this._spawnVoice({
      midi,
      velocity,
      duration,
      voiceType,
      audioState,
      time,
      sustained: false,
    });
    return Boolean(v);
  }

  triggerPointerNote(normX, normY, velocity = 0.62, audioState = null) {
    if (!this.isRunning()) return false;
    const a = audioState ? { ...this._lastAudioState, ...audioState } : this._lastAudioState;
    const midi = quantizeToScale(normX, a.scale || 'minorPentatonic', a.rootNote ?? 48, 2);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    // Musical throttle: allow rapid glides on new notes (>45ms), throttle repeated same note (>130ms)
    const elapsed = nowMs - this._lastPointerNote.time;
    if (midi === this._lastPointerNote.midi && elapsed < 130) return false;
    if (elapsed < 45) return false;

    this._lastPointerNote = { midi, time: nowMs };
    const height = 1 - clamp(finiteOr(normY, 0.5), 0, 1);
    const brightnessBias = 0.55 + height * 1.15;
    const scaledVel = clamp(finiteOr(velocity, 0.62) * (0.65 + height * 0.45), 0.15, 0.9);
    const voiceType = height > 0.72 ? 'arp' : 'lead';

    const v = this._spawnVoice({
      midi,
      velocity: scaledVel,
      duration: 0.32,
      voiceType,
      audioState: a,
      brightnessBias,
      sustained: false,
    });
    return Boolean(v);
  }

  noteOn(id, midi, velocity = 0.8, audioState = null) {
    if (!this.isRunning()) return false;
    const key = String(id);
    if (this._heldVoices.has(key)) {
      this.noteOff(key);
    }
    const voice = this._spawnVoice({
      midi,
      velocity,
      duration: 1.0,
      voiceType: 'lead',
      audioState,
      sustained: true,
      holdId: key,
    });
    if (voice) {
      this._heldVoices.set(key, voice);
      return true;
    }
    return false;
  }

  noteOff(id) {
    const key = String(id);
    const voice = this._heldVoices.get(key);
    if (!voice) return false;
    this._heldVoices.delete(key);
    voice.release(this._lastAudioState.release);
    return true;
  }

  getWaveformData() {
    if (!this.isRunning() || !this._waveAnalyser) {
      this._waveData.fill(128);
      return this._waveData;
    }
    try {
      this._waveAnalyser.getByteTimeDomainData(this._waveData);
    } catch {
      this._waveData.fill(128);
    }
    return this._waveData;
  }

  getFrequencyData() {
    if (!this.isRunning() || !this._fftAnalyser) {
      this._freqData.fill(0);
      return this._freqData;
    }
    try {
      this._fftAnalyser.getByteFrequencyData(this._freqData);
    } catch {
      this._freqData.fill(0);
    }
    return this._freqData;
  }

  getBands() {
    if (!this.isRunning() || !this._fftAnalyser || !this._waveAnalyser) {
      this._bands.bass *= 0.85;
      this._bands.mid *= 0.85;
      this._bands.high *= 0.85;
      this._bands.rms *= 0.85;
      if (this._bands.bass < 0.001) this._bands.bass = 0;
      if (this._bands.mid < 0.001) this._bands.mid = 0;
      if (this._bands.high < 0.001) this._bands.high = 0;
      if (this._bands.rms < 0.001) this._bands.rms = 0;
      return { ...this._bands };
    }

    const freq = this.getFrequencyData();
    const wave = this.getWaveformData();
    const len = freq.length; // 128 bins (~0..22kHz)

    // Bass: bins 1..9 (~170Hz..1.5kHz / sub-low), Mid: 10..38, High: 39..110
    let bassSum = 0;
    let midSum = 0;
    let highSum = 0;
    const bassEnd = Math.min(10, len);
    const midEnd = Math.min(40, len);
    const highEnd = Math.min(112, len);

    for (let i = 0; i < bassEnd; i++) bassSum += freq[i];
    for (let i = bassEnd; i < midEnd; i++) midSum += freq[i];
    for (let i = midEnd; i < highEnd; i++) highSum += freq[i];

    const rawBass = clamp(bassSum / (Math.max(1, bassEnd) * 255) * 1.25, 0, 1);
    const rawMid = clamp(midSum / (Math.max(1, midEnd - bassEnd) * 255) * 1.35, 0, 1);
    const rawHigh = clamp(highSum / (Math.max(1, highEnd - midEnd) * 255) * 1.55, 0, 1);

    let sqSum = 0;
    for (let i = 0; i < wave.length; i++) {
      const s = (wave[i] - 128) / 128;
      sqSum += s * s;
    }
    const rawRms = clamp(Math.sqrt(sqSum / wave.length) * 2.2, 0, 1);

    // Smooth response (snappy attack, graceful decay)
    const smooth = (prev, next) => (next > prev ? prev + (next - prev) * 0.55 : prev + (next - prev) * 0.22);
    this._bands.bass = smooth(this._bands.bass, rawBass);
    this._bands.mid = smooth(this._bands.mid, rawMid);
    this._bands.high = smooth(this._bands.high, rawHigh);
    this._bands.rms = smooth(this._bands.rms, rawRms);

    return { ...this._bands };
  }
}
