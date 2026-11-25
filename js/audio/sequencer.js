/**
 * AETHER — Precision Euclidean Polyrhythm Sequencer
 * Bjorklund algorithm + Web Audio lookahead scheduler with monotonic fallback clock.
 * Zero-dependency ES Module.
 */

import { SCALES } from './synth-engine.js';

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.10;
const TRACK_VOICE_TYPES = ['kick', 'pluck', 'arp', 'chord'];

// Melodic contour degree offsets for generative musical motifs
const PLUCK_CONTOUR = [0, 2, 1, 3, 2, 4, 1, 0, 3, 2, 4, 5, 3, 1, 2, 4];
const ARP_CONTOUR = [0, 1, 2, 3, 4, 5, 4, 2, 3, 5, 6, 4, 2, 1, 3, 5];
const CHORD_DEGREES = [0, 3, 4, 2, 0, 5, 3, 4];

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function nowPerfSec() {
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
}

/**
 * Exact Bjorklund Euclidean rhythm generator.
 * Evenly distributes `hits` pulses across `steps` slots with cyclic `rotation`.
 * @param {number} steps
 * @param {number} hits
 * @param {number} [rotation=0]
 * @returns {boolean[]}
 */
export function euclideanPattern(steps, hits, rotation = 0) {
  const n = Math.max(1, Math.min(32, Math.round(Number(steps) || 1)));
  const k = Math.max(0, Math.min(n, Math.round(Number(hits) || 0)));

  if (k === 0) return new Array(n).fill(false);
  if (k === n) return new Array(n).fill(true);

  const groups = [];
  for (let i = 0; i < n; i++) {
    groups.push([i < k]);
  }

  let numFull = k;
  let numRem = n - k;

  while (numRem > 1 && numFull > 0) {
    const moveCount = Math.min(numFull, numRem);
    for (let i = 0; i < moveCount; i++) {
      const tail = groups.pop();
      groups[i] = groups[i].concat(tail);
    }
    if (numRem <= numFull) {
      const nextRem = numFull - moveCount;
      numFull = moveCount;
      numRem = nextRem;
    } else {
      numRem = numRem - moveCount;
      numFull = moveCount;
    }
  }

  const base = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    for (let j = 0; j < g.length; j++) {
      base.push(g[j]);
    }
  }

  const rot = ((Math.round(Number(rotation) || 0) % n) + n) % n;
  if (rot === 0) return base;

  const rotated = new Array(n);
  for (let i = 0; i < n; i++) {
    rotated[(i + rot) % n] = base[i];
  }
  return rotated;
}

function degreeToMidi(degree, scaleName, rootNote, octaveOffset) {
  const scale = SCALES[scaleName] || SCALES.minorPentatonic;
  const intervals = Array.isArray(scale) ? scale : scale.intervals;
  const len = intervals.length || 5;
  const safeDeg = Math.max(0, Math.floor(degree));
  const extraOct = Math.floor(safeDeg / len);
  const idx = safeDeg % len;
  return clamp(rootNote + (octaveOffset + extraOct) * 12 + intervals[idx], 24, 108);
}

export class EuclideanSequencer {
  constructor(synthEngine, store, onBeatCallback = null) {
    this._synth = synthEngine;
    this._store = store;
    this._onBeat = typeof onBeatCallback === 'function' ? onBeatCallback : null;

    this._playing = false;
    this._timerId = null;
    this._pendingVisualTimers = new Set();

    // Dual-clock scheduling anchor
    this._clockMode = 'perf'; // 'audio' | 'perf'
    this._nextStepTime = 0;
    this._globalStep = 0;
    this._lastStepScheduledAt = 0;

    // Playhead visual state
    this._currentSteps = [0, 0, 0, 0];
    this._pulses = [0, 0, 0, 0];
    this._barProgress = 0;

    // Tap tempo history
    this._tapTimes = [];
  }

  _getClockInfo() {
    if (this._synth && this._synth.isRunning() && this._synth.ctx) {
      return { mode: 'audio', now: this._synth.ctx.currentTime };
    }
    return { mode: 'perf', now: nowPerfSec() };
  }

  _getAudioState() {
    return this._store ? this._store.getState().audio : null;
  }

  _getStepDurationSec(stepIndex, bpm, swing) {
    const safeBpm = clamp(Number(bpm) || 118, 40, 220);
    const base16th = 60 / safeBpm / 4;
    const sw = clamp(Number(swing) || 0, 0, 0.65) * 0.45;
    // Even steps lengthen, odd steps shorten so every 8th-note pair stays locked to BPM
    return stepIndex % 2 === 0 ? base16th * (1 + sw) : base16th * (1 - sw);
  }

  _computeTrackNote(trackIndex, track, step, globalStep, audio) {
    const scaleName = audio.scale || 'minorPentatonic';
    const rootNote = Number.isFinite(audio.rootNote) ? audio.rootNote : 48;
    const oct = Number.isFinite(track.octave) ? track.octave : 0;
    const barIndex = Math.floor(globalStep / 16);

    switch (track.id) {
      case 'kick': {
        // Deep root anchor with subtle 5th turnaround every 4th bar
        const deg = barIndex % 4 === 3 && step >= Math.floor(track.steps * 0.75) ? 3 : 0;
        return {
          midi: degreeToMidi(deg, scaleName, rootNote, oct),
          velocity: step === 0 ? 0.96 : 0.82,
          duration: 0.24,
        };
      }
      case 'perc': {
        const idx = (step + barIndex * 3) % PLUCK_CONTOUR.length;
        return {
          midi: degreeToMidi(PLUCK_CONTOUR[idx], scaleName, rootNote, oct),
          velocity: step % 4 === 0 ? 0.78 : 0.60,
          duration: 0.22,
        };
      }
      case 'arp': {
        const idx = (step + barIndex * 2) % ARP_CONTOUR.length;
        return {
          midi: degreeToMidi(ARP_CONTOUR[idx], scaleName, rootNote, oct),
          velocity: 0.54 + ((step % 3) * 0.08),
          duration: 0.30,
        };
      }
      case 'pad':
      default: {
        const deg = CHORD_DEGREES[(barIndex + Math.floor(step / 4)) % CHORD_DEGREES.length];
        return {
          midi: degreeToMidi(deg, scaleName, rootNote, oct),
          velocity: 0.64,
          duration: 1.15,
        };
      }
    }
  }

  _computeImpactCoords(trackIndex, step, steps) {
    // Organic symmetric constellation positions per track for GPU physics pulses
    const angle = (step / Math.max(1, steps)) * Math.PI * 2 + trackIndex * 1.5707963;
    const radius = trackIndex === 0 ? 0.14 : trackIndex === 1 ? 0.26 : trackIndex === 2 ? 0.33 : 0.20;
    const normX = clamp(0.5 + Math.cos(angle) * radius, 0.12, 0.88);
    const normY = clamp(0.5 + Math.sin(angle) * radius, 0.12, 0.88);
    return { normX, normY };
  }

  _fireVisualStep(globalStep, triggers) {
    if (!this._playing) return;
    const audio = this._getAudioState();
    const tracks = audio?.tracks || [];

    for (let i = 0; i < 4; i++) {
      const steps = Math.max(1, Math.round(tracks[i]?.steps || 16));
      this._currentSteps[i] = globalStep % steps;
    }
    this._barProgress = (globalStep % 16) / 16;
    this._lastStepScheduledAt = nowPerfSec();

    for (let i = 0; i < triggers.length; i++) {
      const t = triggers[i];
      this._pulses[t.trackIndex] = t.intensity;
      if (this._onBeat) {
        try {
          this._onBeat(t);
        } catch (err) {
          if (typeof console !== 'undefined' && console.error) {
            console.error('[AETHER sequencer] onBeat error:', err);
          }
        }
      }
    }
  }

  _scheduleStep(globalStep, stepTime, clockMode) {
    const audio = this._getAudioState();
    if (!audio || !Array.isArray(audio.tracks)) return;

    const visualTriggers = [];

    for (let i = 0; i < audio.tracks.length && i < 4; i++) {
      const track = audio.tracks[i];
      if (!track || track.muted) continue;

      const steps = Math.max(3, Math.min(16, Math.round(track.steps || 16)));
      const hits = Math.max(0, Math.min(steps, Math.round(track.hits || 0)));
      const rotation = Math.max(0, Math.min(steps - 1, Math.round(track.rotation || 0)));
      const step = globalStep % steps;

      const pattern = euclideanPattern(steps, hits, rotation);
      if (!pattern[step]) continue;

      const intensity = clamp(Number.isFinite(track.impulse) ? track.impulse : 0.75, 0.1, 1.0);
      const voiceType = TRACK_VOICE_TYPES[i] || 'lead';
      const noteSpec = this._computeTrackNote(i, track, step, globalStep, audio);

      // Schedule sample-accurate audio trigger if Web Audio is running
      if (clockMode === 'audio' && this._synth && this._synth.isRunning()) {
        this._synth.triggerNote(
          noteSpec.midi,
          noteSpec.velocity,
          noteSpec.duration,
          voiceType,
          audio,
          stepTime
        );
      }

      const { normX, normY } = this._computeImpactCoords(i, step, steps);
      visualTriggers.push({
        trackId: track.id,
        trackIndex: i,
        step,
        steps,
        intensity,
        normX,
        normY,
      });
    }

    // Align visual ring highlight & GPU pulse with exact scheduled step time
    const currentClock = this._getClockInfo();
    const delayMs = Math.max(0, Math.round((stepTime - currentClock.now) * 1000));

    if (delayMs <= 4) {
      this._fireVisualStep(globalStep, visualTriggers);
    } else {
      const handle = setTimeout(() => {
        this._pendingVisualTimers.delete(handle);
        this._fireVisualStep(globalStep, visualTriggers);
      }, delayMs);
      this._pendingVisualTimers.add(handle);
    }
  }

  _tick() {
    if (!this._playing) return;
    const audio = this._getAudioState();
    if (!audio) return;

    const clock = this._getClockInfo();

    // Seamlessly re-anchor if AudioContext just unlocked or suspended mid-playback
    if (clock.mode !== this._clockMode) {
      this._clockMode = clock.mode;
      this._nextStepTime = clock.now;
    }

    // Recover gracefully if tab was backgrounded and clock jumped far ahead
    if (clock.now - this._nextStepTime > 0.35) {
      this._nextStepTime = clock.now;
    }

    let safety = 0;
    while (this._nextStepTime < clock.now + SCHEDULE_AHEAD_SEC && safety < 8) {
      this._scheduleStep(this._globalStep, this._nextStepTime, clock.mode);
      const stepDur = this._getStepDurationSec(this._globalStep, audio.bpm, audio.swing);
      this._nextStepTime += stepDur;
      this._globalStep += 1;
      safety += 1;
    }
  }

  start() {
    if (this._playing) return true;
    this._playing = true;
    this._globalStep = 0;
    this._currentSteps = [0, 0, 0, 0];
    this._barProgress = 0;

    const clock = this._getClockInfo();
    this._clockMode = clock.mode;
    this._nextStepTime = clock.now;
    this._lastStepScheduledAt = nowPerfSec();

    if (this._store && !this._store.getState().audio.playing) {
      this._store.set('audio.playing', true, { recordHistory: false });
    }

    // Fire initial lookahead immediately so step 0 feels instantaneous
    this._tick();
    this._timerId = setInterval(() => this._tick(), LOOKAHEAD_MS);
    return true;
  }

  stop() {
    if (!this._playing && this._timerId === null) return false;
    this._playing = false;

    if (this._timerId !== null) {
      clearInterval(this._timerId);
      this._timerId = null;
    }
    for (const handle of this._pendingVisualTimers) {
      clearTimeout(handle);
    }
    this._pendingVisualTimers.clear();

    if (this._store && this._store.getState().audio.playing) {
      this._store.set('audio.playing', false, { recordHistory: false });
    }
    return true;
  }

  toggle() {
    if (this._playing) {
      this.stop();
    } else {
      this.start();
    }
    return this._playing;
  }

  isPlaying() {
    return this._playing;
  }

  tapTempo() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this._tapTimes.length > 0 && now - this._tapTimes[this._tapTimes.length - 1] > 2200) {
      this._tapTimes.length = 0;
    }
    this._tapTimes.push(now);
    if (this._tapTimes.length > 6) {
      this._tapTimes.shift();
    }

    const curBpm = this._getAudioState()?.bpm || 118;
    if (this._tapTimes.length < 2) return curBpm;

    let sumDelta = 0;
    for (let i = 1; i < this._tapTimes.length; i++) {
      sumDelta += this._tapTimes[i] - this._tapTimes[i - 1];
    }
    const avgMs = sumDelta / (this._tapTimes.length - 1);
    const bpm = Math.round(clamp(60000 / Math.max(150, avgMs), 40, 220));
    if (this._store) {
      this._store.set('audio.bpm', bpm);
    }
    return bpm;
  }

  getPlayheadState() {
    return {
      playing: this._playing,
      currentSteps: [...this._currentSteps],
      pulses: [...this._pulses],
      barProgress: this._barProgress,
    };
  }

  updateVisualPulses(dt) {
    const safeDt = clamp(typeof dt === 'number' && Number.isFinite(dt) ? dt : 0.016, 0.0001, 0.1);
    const decay = Math.exp(-safeDt * 7.5);
    for (let i = 0; i < 4; i++) {
      this._pulses[i] *= decay;
      if (this._pulses[i] < 0.002) this._pulses[i] = 0;
    }

    // Smoothly interpolate barProgress between discrete 16th steps
    if (this._playing) {
      const bpm = clamp(this._getAudioState()?.bpm || 118, 40, 220);
      const barSec = (60 / bpm) * 4;
      this._barProgress = (this._barProgress + safeDt / barSec) % 1;
    }

    return this.getPlayheadState();
  }

  dispose() {
    this.stop();
  }
}
