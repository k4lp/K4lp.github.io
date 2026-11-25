/**
 * AETHER — Interactive Panels, Presets Modal & Responsive Mobile Sheet Controller
 * Keeps all desktop docks, top bar, bottom strip, presets modal, welcome banner,
 * and mobile slide-up sheet (<768px portrait & landscape) synchronized with the store.
 */

import { PRESETS } from '../core/state.js';
import { SCALES } from '../audio/synth-engine.js';
import { PALETTES } from '../gpu/webgl-utils.js';
import { RD_PRESETS } from '../gpu/shaders-rd.js';
import {
  createKnob,
  createXYPad,
  createHarmonicKeyboard,
  createSegmentedControl,
  createToggleRow,
  createSelectRow,
  midiToNoteName,
  showToast,
} from './controls.js';

const THEMES = [
  { id: 'obsidian', name: 'Obsidian', subtitle: 'Deep ink + cyan/violet', swatch: 'linear-gradient(135deg,#070b14,#22d3ee,#a855f7)' },
  { id: 'amber', name: 'Amber', subtitle: 'Graphite + phosphor gold', swatch: 'linear-gradient(135deg,#12100d,#f59e0b,#fb7185)' },
  { id: 'ultraviolet', name: 'Ultraviolet', subtitle: 'Indigo + magenta/mint', swatch: 'linear-gradient(135deg,#0d0720,#ec4899,#34d399)' },
  { id: 'daylight', name: 'Daylight', subtitle: 'Swiss aluminum + cobalt', swatch: 'linear-gradient(135deg,#e2e8f0,#2563eb,#ef4444)' },
];

const MOBILE_MEDIA_QUERY = '(max-width: 767px), (max-height: 500px) and (max-width: 960px)';
const TABLET_MEDIA_QUERY = '(min-width: 768px) and (max-width: 1023px) and (min-height: 501px)';

const SCALE_LABELS = {
  minorPentatonic: 'Minor Pentatonic',
  dorian: 'Dorian',
  lydian: 'Lydian',
  phrygian: 'Phrygian',
  hirajoshi: 'Hirajoshi',
  wholeTone: 'Whole Tone',
  chromatic: 'Chromatic',
};

const ROOT_NOTES = [36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53, 55, 57, 59, 60];

const SHORTCUTS_LIST = [
  ['1 – 4', 'Switch simulation engine'],
  ['Space', 'Toggle audio & sequencer'],
  ['H', 'Toggle Zen full-screen mode'],
  ['P', 'Toggle Modular Patchbay'],
  ['C', 'Clear & re-seed active engine'],
  ['A–; / Q–T', 'Play harmonic synth pads'],
  ['Ctrl+Z / Y', 'Undo / Redo parameter state'],
  ['Double-tap', 'Spawn vortex / attractor / reset cam'],
  ['Esc', 'Close overlays or exit Zen mode'],
];

const ENGINE_LABELS = {
  fluid: 'Fluid',
  rd: 'Reaction',
  particles: 'N-Body',
  raymarch: '3D SDF',
};

function makeKnobGrid(knobs) {
  const grid = document.createElement('div');
  grid.className = 'knob-group';
  for (const k of knobs) {
    grid.appendChild(k.element);
  }
  return grid;
}

function makeActionRow(buttons) {
  const row = document.createElement('div');
  row.className = 'btn-row';
  for (const cfg of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pill-btn pill-btn-sm${cfg.primary ? ' active' : ''}`;
    btn.textContent = cfg.label;
    btn.addEventListener('click', cfg.onClick);
    row.appendChild(btn);
  }
  return row;
}

/**
 * Preserves existing .section-header inside a section-card panel and returns/creates its .panel-body.
 */
function ensurePanelBody(panelEl) {
  if (!panelEl) return null;
  let body = panelEl.querySelector(':scope > .panel-body');
  if (!body) {
    body = document.createElement('div');
    body.className = 'panel-body';
    panelEl.appendChild(body);
  }
  body.innerHTML = '';
  return body;
}

function formatHz(v) {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;
}

function formatPct(v) {
  return `${Math.round(v * 100)}%`;
}

export class PanelsController {
  constructor({ store, synth, sequencer, renderer, visualizers, patchbay }) {
    this.store = store;
    this.synth = synth;
    this.sequencer = sequencer;
    this.renderer = renderer;
    this.visualizers = visualizers;
    this.patchbay = patchbay;

    this.selectedTrack = 0;
    this._builtEngine = null;
    this._presetsOpen = false;
    this._activeMobileTab = null;
    this._isRecording = false;

    // Control registries for zero-thrash syncing
    this._engineControls = {};
    this._visualControls = {};
    this._synthControls = {};
    this._seqControls = {};
    this._quickPresetBtns = new Map();
    this._modalPresetCards = new Map();
    this._themeBtns = new Map();

    // Cache key DOM nodes
    this.dom = {
      shell: document.getElementById('app-shell'),
      engineTabs: document.getElementById('engine-tabs'),
      btnAudio: document.getElementById('btn-audio-toggle'),
      btnPlay: document.getElementById('btn-play-toggle'),
      bpmDisplay: document.getElementById('bpm-display'),
      btnPatchbay: document.getElementById('btn-patchbay'),
      btnPresets: document.getElementById('btn-presets'),
      btnThemeCycle: document.getElementById('btn-theme-cycle'),
      btnZen: document.getElementById('btn-zen'),
      btnExitZen: document.getElementById('btn-exit-zen'),
      btnToggleLeft: document.getElementById('btn-toggle-left'),
      btnToggleRight: document.getElementById('btn-toggle-right'),
      leftDock: document.getElementById('left-dock'),
      rightDock: document.getElementById('right-dock'),
      slotEngine: document.getElementById('slot-engine'),
      slotVisual: document.getElementById('slot-visual'),
      slotQuickPresets: document.getElementById('slot-quick-presets'),
      slotSynth: document.getElementById('slot-synth'),
      slotSequencer: document.getElementById('slot-sequencer'),
      panelEngine: document.getElementById('panel-engine'),
      panelVisual: document.getElementById('panel-visual'),
      quickPresets: document.getElementById('quick-presets'),
      panelSynth: document.getElementById('panel-synth'),
      panelSequencer: document.getElementById('panel-sequencer'),
      bottomStrip: document.getElementById('bottom-strip'),
      harmonicKeys: document.getElementById('harmonic-keys'),
      bottomActions: document.getElementById('bottom-actions'),
      btnClear: document.getElementById('btn-clear'),
      btnSeed: document.getElementById('btn-seed'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnSnapshot: document.getElementById('btn-snapshot'),
      btnRecord: document.getElementById('btn-record'),
      btnShare: document.getElementById('btn-share'),
      mobileNav: document.getElementById('mobile-nav'),
      mobileSheet: document.getElementById('mobile-sheet'),
      sheetHandle: document.getElementById('sheet-handle'),
      sheetTitle: document.getElementById('sheet-title'),
      sheetClose: document.getElementById('sheet-close'),
      sheetBody: document.getElementById('sheet-body'),
      presetsModal: document.getElementById('presets-modal'),
      presetsClose: document.getElementById('presets-close'),
      presetsGrid: document.getElementById('presets-grid'),
      userPresetsList: document.getElementById('user-presets-list'),
      presetNameInput: document.getElementById('preset-name-input'),
      btnSavePreset: document.getElementById('btn-save-preset'),
      themeSwitcher: document.getElementById('theme-switcher'),
      btnModalShare: document.getElementById('btn-modal-share'),
      shortcutsGrid: document.getElementById('shortcuts-grid'),
      welcomeBanner: document.getElementById('welcome-banner'),
      btnIgniteAudio: document.getElementById('btn-ignite-audio'),
      btnDismissWelcome: document.getElementById('btn-dismiss-welcome'),
    };

    // Remember original home anchors for mobile-sheet DOM re-parenting
    this.dom.quickPresetsCard = this.dom.quickPresets?.closest('.section-card') || this.dom.quickPresets;
    this._homeAnchors = new Map();
    this._movedNodes = [];
    this._registerHomeAnchor(this.dom.panelEngine);
    this._registerHomeAnchor(this.dom.panelVisual);
    this._registerHomeAnchor(this.dom.quickPresetsCard);
    this._registerHomeAnchor(this.dom.panelSynth);
    this._registerHomeAnchor(this.dom.panelSequencer);
    this._registerHomeAnchor(this.dom.harmonicKeys);
    this._registerHomeAnchor(this.dom.bottomActions);

    this._mobileMql = window.matchMedia(MOBILE_MEDIA_QUERY);
    this._tabletMql = window.matchMedia(TABLET_MEDIA_QUERY);

    // Initialize tablet docks collapsed so canvas starts unobstructed
    if (this._tabletMql.matches) {
      this.dom.leftDock?.classList.add('collapsed');
      this.dom.rightDock?.classList.add('collapsed');
    }

    const initialState = this.store.getState();

    this._buildVisualPanel(initialState);
    this._buildQuickPresets(initialState);
    this._buildSynthPanel(initialState);
    this._buildSequencerPanel(initialState);
    this._buildEnginePanel(initialState);
    this._buildPresetsModal(initialState);
    this._buildHarmonicKeyboard();
    this._bindGlobalButtons();
    this._bindMobileSheet();

    this.sync(initialState);
  }

  _registerHomeAnchor(el) {
    if (!el || !el.parentNode) return;
    const marker = document.createComment(`aether-home:${el.id || 'node'}`);
    el.parentNode.insertBefore(marker, el);
    this._homeAnchors.set(el, marker);
  }

  _setParam(path, value, commit = false) {
    this.store.set(path, value, { recordHistory: commit });
  }

  _knobBinding(path, cfg) {
    return createKnob({
      ...cfg,
      onChange: (v) => this._setParam(path, v, false),
      onCommit: (v) => this._setParam(path, v, true),
    });
  }

  // ---------------------------------------------------------------------------
  // Engine-Specific Dynamic Panel (#panel-engine)
  // ---------------------------------------------------------------------------
  _buildEnginePanel(state) {
    const panel = this.dom.panelEngine;
    if (!panel) return;
    const eng = state.engine || 'fluid';
    if (this._builtEngine === eng) return;
    this._builtEngine = eng;
    this._engineControls = {};
    const titleEl = panel.querySelector('.section-title');
    const engineTitles = {
      fluid: 'Navier-Stokes Fluid',
      rd: 'Reaction-Diffusion',
      particles: 'N-Body Gravity',
      raymarch: '3D SDF Raymarch',
    };
    if (titleEl) titleEl.textContent = engineTitles[eng] || 'Simulation Engine';
    const host = ensurePanelBody(panel);

    const sim = state.sim || {};

    if (eng === 'fluid') {
      const kCurl = this._knobBinding('sim.fluidCurl', {
        label: 'Curl',
        value: sim.fluidCurl ?? 32,
        min: 0,
        max: 80,
        step: 1,
      });
      const kDye = this._knobBinding('sim.fluidDissipation', {
        label: 'Dye Decay',
        value: sim.fluidDissipation ?? 0.985,
        min: 0.9,
        max: 0.999,
        step: 0.001,
        format: (v) => v.toFixed(3),
      });
      const kVel = this._knobBinding('sim.fluidVelocityDissipation', {
        label: 'Vel Decay',
        value: sim.fluidVelocityDissipation ?? 0.982,
        min: 0.9,
        max: 0.999,
        step: 0.001,
        format: (v) => v.toFixed(3),
      });
      const kBrush = this._knobBinding('sim.fluidSplatRadius', {
        label: 'Brush',
        value: sim.fluidSplatRadius ?? 0.28,
        min: 0.06,
        max: 0.8,
        step: 0.01,
      });
      const kSpec = this._knobBinding('sim.fluidSpecular', {
        label: 'Specular',
        value: sim.fluidSpecular ?? 0.72,
        min: 0,
        max: 1.5,
        step: 0.02,
        format: formatPct,
      });
      const kPress = this._knobBinding('sim.fluidPressureIters', {
        label: 'Pressure',
        value: sim.fluidPressureIters ?? 20,
        min: 6,
        max: 40,
        step: 1,
      });

      const obstacleToggle = createToggleRow({
        label: 'Obstacle Paint Mode',
        checked: Boolean(sim.fluidPaintObstacles),
        onChange: (checked) => this._setParam('sim.fluidPaintObstacles', checked, true),
      });

      host.appendChild(makeKnobGrid([kCurl, kDye, kVel, kBrush, kSpec, kPress]));
      host.appendChild(obstacleToggle.element);
      host.appendChild(
        makeActionRow([
          { label: 'Clear Fluid', onClick: () => { this.renderer.clearActiveEngine(); showToast('Fluid cleared', 'info', 1400); } },
          { label: 'Seed Vortices', primary: true, onClick: () => { this.renderer.seedActiveEngine(); showToast('Vortices seeded', 'info', 1400); } },
        ])
      );

      this._engineControls = {
        fluidCurl: kCurl,
        fluidDissipation: kDye,
        fluidVelocityDissipation: kVel,
        fluidSplatRadius: kBrush,
        fluidSpecular: kSpec,
        fluidPressureIters: kPress,
        fluidPaintObstacles: obstacleToggle,
      };
    } else if (eng === 'rd') {
      const xyPad = createXYPad({
        labelX: 'Feed',
        labelY: 'Kill',
        x: sim.rdFeed ?? 0.037,
        y: sim.rdKill ?? 0.06,
        minX: 0.014,
        maxX: 0.072,
        minY: 0.044,
        maxY: 0.068,
        presets: RD_PRESETS,
        onChange: (fx, ky) => {
          this.store.set('sim.rdFeed', fx, { recordHistory: false });
          this.store.set('sim.rdKill', ky, { recordHistory: false });
        },
        onCommit: (fx, ky) => {
          this.store.set('sim.rdFeed', fx, { recordHistory: true });
          this.store.set('sim.rdKill', ky, { recordHistory: false });
        },
      });

      const kSpeed = this._knobBinding('sim.rdSpeed', {
        label: 'Sim Speed',
        value: sim.rdSpeed ?? 10,
        min: 1,
        max: 20,
        step: 1,
        unit: 'x',
      });
      const kBrush = this._knobBinding('sim.rdBrush', {
        label: 'Brush',
        value: sim.rdBrush ?? 0.045,
        min: 0.01,
        max: 0.14,
        step: 0.005,
        format: (v) => v.toFixed(3),
      });
      const kRelief = this._knobBinding('sim.rdRelief', {
        label: '3D Relief',
        value: sim.rdRelief ?? 0.85,
        min: 0,
        max: 1.5,
        step: 0.02,
        format: formatPct,
      });

      host.appendChild(xyPad.element);
      host.appendChild(makeKnobGrid([kSpeed, kBrush, kRelief]));
      host.appendChild(
        makeActionRow([
          { label: 'Clear Field', onClick: () => { this.renderer.clearActiveEngine(); showToast('Field cleared', 'info', 1400); } },
          { label: 'Re-seed', primary: true, onClick: () => { this.renderer.seedActiveEngine(); showToast('Morphogenesis seeded', 'info', 1400); } },
        ])
      );

      this._engineControls = {
        xyPad,
        rdSpeed: kSpeed,
        rdBrush: kBrush,
        rdRelief: kRelief,
      };
    } else if (eng === 'particles') {
      const modeSeg = createSegmentedControl({
        ariaLabel: 'Attractor mode',
        value: sim.particleAttractorMode || 'attract',
        options: [
          { value: 'attract', label: 'Attract' },
          { value: 'repel', label: 'Repel' },
          { value: 'orbit', label: 'Orbit' },
        ],
        onChange: (val) => this._setParam('sim.particleAttractorMode', val, true),
      });

      const kGrav = this._knobBinding('sim.particleGravity', {
        label: 'Gravity G',
        value: sim.particleGravity ?? 1.15,
        min: 0,
        max: 3.0,
        step: 0.05,
      });
      const kSwirl = this._knobBinding('sim.particleSwirl', {
        label: 'Swirl',
        value: sim.particleSwirl ?? 0.45,
        min: -2.0,
        max: 2.0,
        step: 0.05,
      });
      const kTrail = this._knobBinding('sim.particleTrail', {
        label: 'Trails',
        value: sim.particleTrail ?? 0.92,
        min: 0.5,
        max: 0.99,
        step: 0.01,
        format: formatPct,
      });
      const kTurb = this._knobBinding('sim.particleTurbulence', {
        label: 'Turbulence',
        value: sim.particleTurbulence ?? 0.35,
        min: 0,
        max: 1.5,
        step: 0.02,
      });
      const kDamp = this._knobBinding('sim.particleDamping', {
        label: 'Damping',
        value: sim.particleDamping ?? 0.992,
        min: 0.94,
        max: 0.999,
        step: 0.001,
        format: (v) => v.toFixed(3),
      });

      host.appendChild(modeSeg.element);
      host.appendChild(makeKnobGrid([kGrav, kSwirl, kTrail, kTurb, kDamp]));
      host.appendChild(
        makeActionRow([
          { label: '+ Add Well', primary: true, onClick: () => { this.renderer.addRandomAttractor(); showToast('Gravity well spawned', 'info', 1400); } },
          { label: 'Clear Wells', onClick: () => { this.renderer.clearAttractors(); showToast('Gravity wells cleared', 'info', 1400); } },
        ])
      );

      this._engineControls = {
        particleAttractorMode: modeSeg,
        particleGravity: kGrav,
        particleSwirl: kSwirl,
        particleTrail: kTrail,
        particleTurbulence: kTurb,
        particleDamping: kDamp,
      };
    } else if (eng === 'raymarch') {
      const sceneSeg = createSegmentedControl({
        ariaLabel: '3D SDF World',
        value: sim.rmScene || 'mandelbulb',
        options: [
          { value: 'mandelbulb', label: 'Bulb' },
          { value: 'gyroid', label: 'Gyroid' },
          { value: 'metaballs', label: 'Meta' },
          { value: 'apollonian', label: 'Apollo' },
        ],
        onChange: (val) => this._setParam('sim.rmScene', val, true),
      });

      const kPower = this._knobBinding('sim.rmPower', {
        label: 'Power',
        value: sim.rmPower ?? 8.0,
        min: 2.0,
        max: 14.0,
        step: 0.1,
      });
      const kMorph = this._knobBinding('sim.rmMorph', {
        label: 'Morph',
        value: sim.rmMorph ?? 0.5,
        min: 0,
        max: 1.5,
        step: 0.02,
      });
      const kSpeed = this._knobBinding('sim.rmSpeed', {
        label: 'Drift',
        value: sim.rmSpeed ?? 0.45,
        min: 0,
        max: 2.0,
        step: 0.05,
      });
      const kGlow = this._knobBinding('sim.rmGlow', {
        label: 'Vol Glow',
        value: sim.rmGlow ?? 0.75,
        min: 0,
        max: 1.5,
        step: 0.02,
        format: formatPct,
      });
      const kRefract = this._knobBinding('sim.rmRefract', {
        label: 'Iridesce',
        value: sim.rmRefract ?? 0.55,
        min: 0,
        max: 1.5,
        step: 0.02,
        format: formatPct,
      });

      host.appendChild(sceneSeg.element);
      host.appendChild(makeKnobGrid([kPower, kMorph, kSpeed, kGlow, kRefract]));
      host.appendChild(
        makeActionRow([
          { label: 'Reset Camera', primary: true, onClick: () => { this.renderer.resetCamera(); showToast('3D camera reset', 'info', 1400); } },
        ])
      );

      this._engineControls = {
        rmScene: sceneSeg,
        rmPower: kPower,
        rmMorph: kMorph,
        rmSpeed: kSpeed,
        rmGlow: kGlow,
        rmRefract: kRefract,
      };
    }
  }

  // ---------------------------------------------------------------------------
  // Visual & Post-FX Panel (#panel-visual)
  // ---------------------------------------------------------------------------
  _buildVisualPanel(state) {
    const host = ensurePanelBody(this.dom.panelVisual);
    if (!host) return;

    // 6 Palette swatches
    const paletteGrid = document.createElement('div');
    paletteGrid.className = 'palette-grid';
    const swatches = new Map();

    for (const [id, pal] of Object.entries(PALETTES)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-swatch';
      btn.dataset.palette = id;
      btn.title = pal.name || id;
      btn.setAttribute('aria-label', `Palette ${pal.name || id}`);
      btn.style.background = pal.cssGradient;

      const lbl = document.createElement('span');
      lbl.className = 'swatch-label';
      lbl.textContent = pal.name || id;
      btn.appendChild(lbl);

      btn.addEventListener('click', () => {
        this._setParam('palette', id, true);
      });
      paletteGrid.appendChild(btn);
      swatches.set(id, btn);
    }

    // Debug Pass selector
    const debugSeg = createSegmentedControl({
      ariaLabel: 'Render Pass',
      value: state.debugPass || 'beauty',
      options: [
        { value: 'beauty', label: 'Beauty' },
        { value: 'field', label: 'Field' },
        { value: 'normals', label: 'Normals' },
        { value: 'raw', label: 'Raw' },
      ],
      onChange: (val) => this._setParam('debugPass', val, true),
    });

    const sim = state.sim || {};
    const kBloom = this._knobBinding('sim.bloom', {
      label: 'Bloom',
      value: sim.bloom ?? 0.65,
      min: 0,
      max: 1.5,
      step: 0.02,
      format: formatPct,
    });
    const kExp = this._knobBinding('sim.exposure', {
      label: 'Exposure',
      value: sim.exposure ?? 1.15,
      min: 0.4,
      max: 2.2,
      step: 0.02,
    });
    const kCA = this._knobBinding('sim.chromatic', {
      label: 'Chromatic',
      value: sim.chromatic ?? 0.22,
      min: 0,
      max: 1.0,
      step: 0.02,
      format: formatPct,
    });
    const kGrain = this._knobBinding('sim.grain', {
      label: 'Grain',
      value: sim.grain ?? 0.12,
      min: 0,
      max: 0.5,
      step: 0.01,
      format: formatPct,
    });

    host.appendChild(paletteGrid);
    host.appendChild(debugSeg.element);
    host.appendChild(makeKnobGrid([kBloom, kExp, kCA, kGrain]));

    this._visualControls = {
      swatches,
      debugPass: debugSeg,
      bloom: kBloom,
      exposure: kExp,
      chromatic: kCA,
      grain: kGrain,
    };
  }

  // ---------------------------------------------------------------------------
  // Quick Presets Strip (#quick-presets)
  // ---------------------------------------------------------------------------
  _buildQuickPresets() {
    const host = this.dom.quickPresets;
    if (!host) return;
    host.innerHTML = '';
    this._quickPresetBtns.clear();

    for (const preset of PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pill-btn pill-btn-sm preset-pill';
      btn.dataset.presetId = preset.id;
      btn.innerHTML = `<span class="preset-dot" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${preset.accent || '#22d3ee'};flex-shrink:0;"></span>${preset.name}`;
      btn.addEventListener('click', () => {
        this.store.applyPreset(preset.id);
        this.renderer.seedActiveEngine();
        showToast(`Loaded "${preset.name}"`, 'success', 1800);
      });
      host.appendChild(btn);
      this._quickPresetBtns.set(preset.id, btn);
    }
  }

  // ---------------------------------------------------------------------------
  // Modular Synth Panel (#panel-synth)
  // ---------------------------------------------------------------------------
  _buildSynthPanel(state) {
    const host = ensurePanelBody(this.dom.panelSynth);
    if (!host) return;

    const a = state.audio || {};
    const lfos = state.lfos || [
      { rate: 0.25, shape: 'sine' },
      { rate: 0.62, shape: 'triangle' },
    ];

    const waveSeg = createSegmentedControl({
      ariaLabel: 'Oscillator waveform',
      value: a.waveform || 'sawtooth',
      options: [
        { value: 'sine', label: 'Sin' },
        { value: 'triangle', label: 'Tri' },
        { value: 'sawtooth', label: 'Saw' },
        { value: 'square', label: 'Sqr' },
      ],
      onChange: (v) => this._setParam('audio.waveform', v, true),
    });

    const scaleSelect = createSelectRow({
      label: 'Scale',
      value: a.scale || 'minorPentatonic',
      options: Object.keys(SCALES).map((k) => ({
        value: k,
        label: SCALE_LABELS[k] || k,
      })),
      onChange: (v) => this._setParam('audio.scale', v, true),
    });

    const rootSelect = createSelectRow({
      label: 'Root',
      value: String(a.rootNote ?? 48),
      options: ROOT_NOTES.map((m) => ({ value: String(m), label: midiToNoteName(m) })),
      onChange: (v) => this._setParam('audio.rootNote', Number(v), true),
    });

    const touchToggle = createToggleRow({
      label: 'Canvas Touch-Play',
      checked: a.touchPlay !== false,
      onChange: (v) => this._setParam('audio.touchPlay', v, true),
    });

    const kVol = this._knobBinding('audio.masterVolume', {
      label: 'Volume',
      value: a.masterVolume ?? 0.72,
      min: 0,
      max: 1,
      step: 0.01,
      format: formatPct,
    });
    const kCut = this._knobBinding('audio.cutoff', {
      label: 'Cutoff',
      value: a.cutoff ?? 2400,
      min: 120,
      max: 12000,
      step: 20,
      format: formatHz,
    });
    const kRes = this._knobBinding('audio.resonance', {
      label: 'Reso',
      value: a.resonance ?? 3.5,
      min: 0.5,
      max: 18,
      step: 0.1,
    });
    const kFmIdx = this._knobBinding('audio.fmIndex', {
      label: 'FM Amt',
      value: a.fmIndex ?? 0.35,
      min: 0,
      max: 2.0,
      step: 0.02,
      format: formatPct,
    });
    const kFmRat = this._knobBinding('audio.fmRatio', {
      label: 'FM Ratio',
      value: a.fmRatio ?? 2.0,
      min: 0.5,
      max: 8.0,
      step: 0.25,
    });
    const kDetune = this._knobBinding('audio.detune', {
      label: 'Detune',
      value: a.detune ?? 14,
      min: 0,
      max: 50,
      step: 1,
      unit: 'c',
    });
    const kSub = this._knobBinding('audio.subLevel', {
      label: 'Sub',
      value: a.subLevel ?? 0.45,
      min: 0,
      max: 1,
      step: 0.02,
      format: formatPct,
    });
    const kAtk = this._knobBinding('audio.attack', {
      label: 'Attack',
      value: a.attack ?? 0.015,
      min: 0.002,
      max: 1.0,
      step: 0.005,
      format: (v) => (v < 0.1 ? `${Math.round(v * 1000)}m` : `${v.toFixed(2)}s`),
    });
    const kRel = this._knobBinding('audio.release', {
      label: 'Release',
      value: a.release ?? 0.55,
      min: 0.05,
      max: 3.0,
      step: 0.02,
      unit: 's',
    });
    const kDelTime = this._knobBinding('audio.delayTime', {
      label: 'Dly Time',
      value: a.delayTime ?? 0.375,
      min: 0.06,
      max: 0.85,
      step: 0.01,
      unit: 's',
    });
    const kDelFb = this._knobBinding('audio.delayFeedback', {
      label: 'Dly Fb',
      value: a.delayFeedback ?? 0.42,
      min: 0,
      max: 0.85,
      step: 0.02,
      format: formatPct,
    });
    const kDelMix = this._knobBinding('audio.delayMix', {
      label: 'Delay',
      value: a.delayMix ?? 0.3,
      min: 0,
      max: 1,
      step: 0.02,
      format: formatPct,
    });
    const kRevMix = this._knobBinding('audio.reverbMix', {
      label: 'Reverb',
      value: a.reverbMix ?? 0.38,
      min: 0,
      max: 1,
      step: 0.02,
      format: formatPct,
    });

    // Dual LFO Modulators
    const lfoShapeOptions = [
      { value: 'sine', label: 'Sine' },
      { value: 'triangle', label: 'Tri' },
      { value: 'saw', label: 'Saw' },
      { value: 'square', label: 'Sqr' },
      { value: 'sh', label: 'S&H' },
    ];

    const kLfo1 = this._knobBinding('lfos.0.rate', {
      label: 'LFO 1 Hz',
      value: lfos[0]?.rate ?? 0.25,
      min: 0.05,
      max: 8.0,
      step: 0.05,
      color: '#22d3ee',
    });
    const selLfo1 = createSelectRow({
      label: 'LFO 1',
      value: lfos[0]?.shape || 'sine',
      options: lfoShapeOptions,
      onChange: (v) => this._setParam('lfos.0.shape', v, true),
    });

    const kLfo2 = this._knobBinding('lfos.1.rate', {
      label: 'LFO 2 Hz',
      value: lfos[1]?.rate ?? 0.62,
      min: 0.05,
      max: 8.0,
      step: 0.05,
      color: '#a855f7',
    });
    const selLfo2 = createSelectRow({
      label: 'LFO 2',
      value: lfos[1]?.shape || 'triangle',
      options: lfoShapeOptions,
      onChange: (v) => this._setParam('lfos.1.shape', v, true),
    });

    const selectPair = document.createElement('div');
    selectPair.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0;';
    selectPair.appendChild(scaleSelect.element);
    selectPair.appendChild(rootSelect.element);

    const lfoPair = document.createElement('div');
    lfoPair.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px;';
    lfoPair.appendChild(selLfo1.element);
    lfoPair.appendChild(selLfo2.element);

    host.appendChild(waveSeg.element);
    host.appendChild(selectPair);
    host.appendChild(touchToggle.element);
    host.appendChild(
      makeKnobGrid([kVol, kCut, kRes, kFmIdx, kFmRat, kDetune, kSub, kAtk, kRel, kDelTime, kDelFb, kDelMix, kRevMix, kLfo1, kLfo2])
    );
    host.appendChild(lfoPair);

    this._synthControls = {
      waveform: waveSeg,
      scale: scaleSelect,
      rootNote: rootSelect,
      touchPlay: touchToggle,
      masterVolume: kVol,
      cutoff: kCut,
      resonance: kRes,
      fmIndex: kFmIdx,
      fmRatio: kFmRat,
      detune: kDetune,
      subLevel: kSub,
      attack: kAtk,
      release: kRel,
      delayTime: kDelTime,
      delayFeedback: kDelFb,
      delayMix: kDelMix,
      reverbMix: kRevMix,
      lfo1Rate: kLfo1,
      lfo1Shape: selLfo1,
      lfo2Rate: kLfo2,
      lfo2Shape: selLfo2,
    };
  }

  // ---------------------------------------------------------------------------
  // Euclidean Polyrhythm Sequencer Panel (#panel-sequencer)
  // ---------------------------------------------------------------------------
  _buildSequencerPanel(state) {
    const host = ensurePanelBody(this.dom.panelSequencer);
    if (!host) return;

    const a = state.audio || {};
    const tracks = a.tracks || [];

    // Circular 4-Ring Geometric Euclidean Visualizer container
    const euclidWrap = document.createElement('div');
    euclidWrap.className = 'euclid-wrap';
    host.appendChild(euclidWrap);
    this.visualizers.mountEuclideanCanvas(euclidWrap);

    // Transport knobs: BPM + Tap Tempo + Swing
    const kBpm = this._knobBinding('audio.bpm', {
      label: 'BPM',
      value: a.bpm ?? 118,
      min: 40,
      max: 200,
      step: 1,
    });
    const kSwing = this._knobBinding('audio.swing', {
      label: 'Swing',
      value: a.swing ?? 0.12,
      min: 0,
      max: 0.6,
      step: 0.01,
      format: formatPct,
    });

    const tapBtn = document.createElement('button');
    tapBtn.type = 'button';
    tapBtn.className = 'pill-btn';
    tapBtn.textContent = 'Tap Tempo';
    tapBtn.addEventListener('click', () => {
      const bpm = this.sequencer.tapTempo();
      if (bpm) showToast(`Tempo: ${Math.round(bpm)} BPM`, 'info', 1200);
    });

    const transportRow = document.createElement('div');
    transportRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0;';
    transportRow.appendChild(kBpm.element);
    transportRow.appendChild(kSwing.element);
    transportRow.appendChild(tapBtn);
    host.appendChild(transportRow);

    // Track selector tabs (SUB | PLUCK | ARP | CHORD)
    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'euclid-track-tabs';
    const trackTabBtns = [];
    const defaultNames = ['SUB', 'PLUCK', 'ARP', 'CHORD'];
    for (let i = 0; i < 4; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = i === this.selectedTrack ? 'active' : '';
      btn.textContent = tracks[i]?.name || defaultNames[i];
      btn.addEventListener('click', () => this.selectTrack(i));
      tabsWrap.appendChild(btn);
      trackTabBtns.push(btn);
    }
    host.appendChild(tabsWrap);

    // Per-track Euclidean Controls
    const ctrlWrap = document.createElement('div');
    ctrlWrap.className = 'euclid-controls';

    const t0 = tracks[this.selectedTrack] || { steps: 16, hits: 4, rotation: 0, muted: false };

    const kSteps = createKnob({
      label: 'Steps',
      value: t0.steps ?? 16,
      min: 3,
      max: 16,
      step: 1,
      onChange: (v) => {
        const idx = this.selectedTrack;
        const steps = Math.round(v);
        this.store.set(`audio.tracks.${idx}.steps`, steps, { recordHistory: false });
        const curTrack = this.store.getState().audio.tracks[idx];
        if (curTrack.hits > steps) {
          this.store.set(`audio.tracks.${idx}.hits`, steps, { recordHistory: false });
        }
        if (curTrack.rotation >= steps) {
          this.store.set(`audio.tracks.${idx}.rotation`, Math.max(0, steps - 1), { recordHistory: false });
        }
      },
      onCommit: (v) => {
        this.store.set(`audio.tracks.${this.selectedTrack}.steps`, Math.round(v), { recordHistory: true });
      },
    });

    const kHits = createKnob({
      label: 'Hits',
      value: t0.hits ?? 4,
      min: 0,
      max: t0.steps ?? 16,
      step: 1,
      onChange: (v) => {
        this.store.set(`audio.tracks.${this.selectedTrack}.hits`, Math.round(v), { recordHistory: false });
      },
      onCommit: (v) => {
        this.store.set(`audio.tracks.${this.selectedTrack}.hits`, Math.round(v), { recordHistory: true });
      },
    });

    const kRot = createKnob({
      label: 'Rotate',
      value: t0.rotation ?? 0,
      min: 0,
      max: Math.max(1, (t0.steps ?? 16) - 1),
      step: 1,
      onChange: (v) => {
        this.store.set(`audio.tracks.${this.selectedTrack}.rotation`, Math.round(v), { recordHistory: false });
      },
      onCommit: (v) => {
        this.store.set(`audio.tracks.${this.selectedTrack}.rotation`, Math.round(v), { recordHistory: true });
      },
    });

    const muteToggle = createToggleRow({
      label: 'Mute Track',
      checked: Boolean(t0.muted),
      onChange: (checked) => {
        this.store.set(`audio.tracks.${this.selectedTrack}.muted`, checked, { recordHistory: true });
      },
    });

    ctrlWrap.appendChild(makeKnobGrid([kSteps, kHits, kRot]));
    ctrlWrap.appendChild(muteToggle.element);
    host.appendChild(ctrlWrap);

    this._seqControls = {
      bpm: kBpm,
      swing: kSwing,
      trackTabBtns,
      steps: kSteps,
      hits: kHits,
      rotation: kRot,
      mute: muteToggle,
    };
  }

  getSelectedTrack() {
    return this.selectedTrack;
  }

  selectTrack(index) {
    const idx = Math.max(0, Math.min(3, Number(index) || 0));
    this.selectedTrack = idx;
    this.visualizers.setSelectedTrack(idx);
    this._syncSequencerTrackControls(this.store.getState());
  }

  _syncSequencerTrackControls(state) {
    const sc = this._seqControls;
    if (!sc.trackTabBtns) return;
    const tracks = state?.audio?.tracks || [];
    const tr = tracks[this.selectedTrack];

    sc.trackTabBtns.forEach((btn, i) => {
      btn.classList.toggle('active', i === this.selectedTrack);
      btn.setAttribute('aria-selected', String(i === this.selectedTrack));
      btn.classList.toggle('muted', Boolean(tracks[i]?.muted));
    });

    if (tr) {
      const steps = Math.max(3, Math.min(16, Math.round(tr.steps || 16)));
      sc.steps.setValue(steps);
      sc.hits.setRange(0, steps, 1);
      sc.hits.setValue(Math.min(steps, Math.round(tr.hits ?? 0)));
      sc.rotation.setRange(0, Math.max(1, steps - 1), 1);
      sc.rotation.setValue(Math.min(steps - 1, Math.round(tr.rotation ?? 0)));
      sc.mute.setValue(Boolean(tr.muted));
    }
  }

  // ---------------------------------------------------------------------------
  // Harmonic Keyboard (#harmonic-keys)
  // ---------------------------------------------------------------------------
  _buildHarmonicKeyboard() {
    this.keyboard = createHarmonicKeyboard(this.dom.harmonicKeys, {
      getScaleInfo: () => {
        const a = this.store.getState().audio;
        return { scale: a.scale, rootNote: a.rootNote };
      },
      onNoteOn: (voiceId, midi, velocity, padIndex) => {
        const state = this.store.getState();
        if (!state.audio.enabled) {
          this.enableAudio({ silentToast: true });
        }
        this.synth.noteOn(voiceId, midi, velocity, this.store.getState().audio);
        // Subtle visual beat pulse synced to live pad playing!
        const normX = 0.14 + (padIndex / 13) * 0.72;
        const normY = 0.45 + (Math.random() - 0.5) * 0.2;
        this.renderer.triggerBeatImpulse({
          trackId: 'pad',
          trackIndex: padIndex % 4,
          intensity: 0.45 + velocity * 0.35,
          normX,
          normY,
        });
      },
      onNoteOff: (voiceId) => {
        this.synth.noteOff(voiceId);
      },
    });
  }

  handleKeyDown(e) {
    return this.keyboard ? this.keyboard.handleKeyDown(e) : false;
  }

  handleKeyUp(e) {
    return this.keyboard ? this.keyboard.handleKeyUp(e) : false;
  }

  releaseAllKeys() {
    this.keyboard?.releaseAll?.();
  }

  // ---------------------------------------------------------------------------
  // Presets & Settings Modal (#presets-modal)
  // ---------------------------------------------------------------------------
  _buildPresetsModal(state) {
    // Curated 8 presets
    if (this.dom.presetsGrid) {
      this.dom.presetsGrid.innerHTML = '';
      this._modalPresetCards.clear();
      for (const preset of PRESETS) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'preset-card';
        card.dataset.presetId = preset.id;
        card.style.setProperty('--preset-accent', preset.accent || '#22d3ee');
        card.innerHTML = `
          <div class="preset-card-top">
            <span class="preset-card-name">${preset.name}</span>
            <span class="preset-card-badge">${ENGINE_LABELS[preset.engine] || preset.engine}</span>
          </div>
          <div class="preset-card-sub">${preset.subtitle || ''}</div>
        `;
        card.addEventListener('click', () => {
          this.store.applyPreset(preset.id);
          this.renderer.seedActiveEngine();
          showToast(`Preset loaded: ${preset.name}`, 'success', 1800);
          this.closePresets();
        });
        this.dom.presetsGrid.appendChild(card);
        this._modalPresetCards.set(preset.id, card);
      }
    }

    // 4-Theme switcher
    if (this.dom.themeSwitcher) {
      this.dom.themeSwitcher.innerHTML = '';
      this._themeBtns.clear();
      for (const theme of THEMES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'theme-card';
        btn.dataset.themeOption = theme.id;
        btn.innerHTML = `<span class="theme-swatch-dot" style="background:${theme.swatch}"></span><span>${theme.name}</span>`;
        btn.addEventListener('click', () => {
          this._setParam('theme', theme.id, true);
          showToast(`Theme: ${theme.name}`, 'info', 1400);
        });
        this.dom.themeSwitcher.appendChild(btn);
        this._themeBtns.set(theme.id, btn);
      }
    }

    // Shortcuts cheat sheet
    if (this.dom.shortcutsGrid) {
      this.dom.shortcutsGrid.innerHTML = '';
      for (const [key, desc] of SHORTCUTS_LIST) {
        const item = document.createElement('div');
        item.className = 'shortcut-item';
        item.innerHTML = `<kbd>${key}</kbd><span>${desc}</span>`;
        this.dom.shortcutsGrid.appendChild(item);
      }
    }

    // Save custom user preset
    if (this.dom.btnSavePreset) {
      const doSave = () => {
        const raw = this.dom.presetNameInput?.value?.trim() || '';
        const name = raw || `Custom ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        this.store.saveUserPreset(name);
        if (this.dom.presetNameInput) this.dom.presetNameInput.value = '';
        this._renderUserPresets();
        showToast(`Saved "${name}"`, 'success');
      };
      this.dom.btnSavePreset.addEventListener('click', doSave);
      this.dom.presetNameInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doSave();
        }
      });
    }

    this._renderUserPresets();

    this.dom.presetsClose?.addEventListener('click', () => this.closePresets());
    this.dom.presetsModal?.addEventListener('click', (e) => {
      if (e.target === this.dom.presetsModal) this.closePresets();
    });
    this.dom.btnModalShare?.addEventListener('click', () => this.sharePresetUrl());
  }

  _renderUserPresets() {
    const list = this.dom.userPresetsList;
    if (!list) return;
    const saved = this.store.getUserPresets() || [];
    list.innerHTML = '';

    if (saved.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'user-presets-empty';
      empty.textContent = 'No custom presets saved yet.';
      list.appendChild(empty);
      return;
    }

    for (const p of saved) {
      const row = document.createElement('div');
      row.className = 'user-preset-item';

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'pill-btn pill-btn-sm';
      loadBtn.textContent = p.name || p.id;
      loadBtn.addEventListener('click', () => {
        if (p.state) {
          this.store.patch(p.state);
        } else {
          this.store.applyPreset(p.id);
        }
        this.renderer.seedActiveEngine();
        showToast(`Loaded "${p.name}"`, 'success', 1600);
        this.closePresets();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn pill-btn-danger';
      delBtn.textContent = '✕';
      delBtn.setAttribute('aria-label', `Delete preset ${p.name}`);
      delBtn.addEventListener('click', () => {
        this.store.deleteUserPreset(p.id);
        this._renderUserPresets();
        showToast(`Deleted "${p.name}"`, 'info', 1400);
      });

      row.appendChild(loadBtn);
      row.appendChild(delBtn);
      list.appendChild(row);
    }
  }

  isPresetsOpen() {
    return this._presetsOpen;
  }

  openPresets() {
    if (!this.dom.presetsModal) return;
    this._presetsOpen = true;
    this._renderUserPresets();
    this.dom.presetsModal.setAttribute('aria-hidden', 'false');
    this.dom.presetsModal.classList.add('open', 'is-open');
  }

  closePresets() {
    if (!this.dom.presetsModal) return;
    this._presetsOpen = false;
    this.dom.presetsModal.setAttribute('aria-hidden', 'true');
    this.dom.presetsModal.classList.remove('open', 'is-open');
  }

  // ---------------------------------------------------------------------------
  // Global Top Bar, Bottom Strip & Welcome Banner Wiring
  // ---------------------------------------------------------------------------
  enableAudio({ silentToast = false } = {}) {
    try {
      this.synth.init();
      this.synth.resume();
      this.synth.setMasterMuted(false);
    } catch {
      // Safe on headless environments without audio devices
    }
    this.store.set('audio.enabled', true, { recordHistory: false });
    this._dismissWelcome();
    if (!silentToast) showToast('Modular Synth enabled', 'success', 1800);
  }

  toggleAudio() {
    const enabled = Boolean(this.store.getState().audio.enabled);
    if (!enabled) {
      this.enableAudio();
    } else {
      this.synth.setMasterMuted(true);
      this.store.set('audio.enabled', false, { recordHistory: false });
      showToast('Audio muted', 'info', 1400);
    }
  }

  togglePlayback() {
    const state = this.store.getState();
    const nextPlaying = !this.sequencer.isPlaying();
    if (nextPlaying) {
      if (!state.audio.enabled) {
        this.enableAudio({ silentToast: true });
      }
      this.sequencer.start();
      this.store.set('audio.playing', true, { recordHistory: false });
      showToast('Sequencer playing', 'info', 1400);
    } else {
      this.sequencer.stop();
      this.store.set('audio.playing', false, { recordHistory: false });
      showToast('Sequencer paused', 'info', 1400);
    }
  }

  cycleTheme() {
    const cur = this.store.getState().theme || 'obsidian';
    const idx = THEMES.findIndex((t) => t.id === cur);
    const next = THEMES[(idx + 1) % THEMES.length];
    this._setParam('theme', next.id, true);
    showToast(`Theme: ${next.name}`, 'info', 1400);
  }

  async sharePresetUrl() {
    const hash = this.store.encodeToHash();
    if (!hash) return;
    const normalizedHash = hash.startsWith('#') ? hash : `#${hash}`;
    const fullUrl = `${window.location.origin}${window.location.pathname}${normalizedHash}`;
    try {
      window.history.replaceState(null, '', normalizedHash);
    } catch {
      // Ignore restricted history APIs
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
        showToast('Shareable preset URL copied!', 'success');
        return;
      }
    } catch {
      // Fallback below
    }
    showToast('Preset encoded in URL hash', 'info');
  }

  _dismissWelcome() {
    if (!this.dom.welcomeBanner) return;
    this.dom.welcomeBanner.classList.add('hidden');
    this.dom.welcomeBanner.setAttribute('aria-hidden', 'true');
  }

  _bindGlobalButtons() {
    // Engine tabs
    if (this.dom.engineTabs) {
      const tabs = this.dom.engineTabs.querySelectorAll('[data-engine]');
      tabs.forEach((btn) => {
        btn.addEventListener('click', () => {
          const eng = btn.dataset.engine;
          if (eng) this._setParam('engine', eng, true);
        });
      });
    }

    this.dom.btnAudio?.addEventListener('click', () => this.toggleAudio());
    this.dom.btnPlay?.addEventListener('click', () => this.togglePlayback());
    this.dom.bpmDisplay?.addEventListener('click', () => {
      const bpm = this.sequencer.tapTempo();
      if (bpm) showToast(`Tempo: ${Math.round(bpm)} BPM`, 'info', 1200);
    });

    this.dom.btnPatchbay?.addEventListener('click', () => this.patchbay.toggle());
    this.dom.btnPresets?.addEventListener('click', () => {
      if (this._presetsOpen) this.closePresets();
      else this.openPresets();
    });
    this.dom.btnThemeCycle?.addEventListener('click', () => this.cycleTheme());

    this.dom.btnZen?.addEventListener('click', () => {
      const zen = Boolean(this.store.getState().zenMode);
      this.store.set('zenMode', !zen, { recordHistory: false });
    });
    this.dom.btnExitZen?.addEventListener('click', () => {
      this.store.set('zenMode', false, { recordHistory: false });
    });

    const toggleDock = (dockEl, btnEl) => {
      if (!dockEl) return;
      const collapsed = dockEl.classList.toggle('collapsed');
      btnEl?.classList.toggle('active', !collapsed);
      btnEl?.setAttribute('aria-pressed', String(!collapsed));
      setTimeout(() => this.visualizers.resize(), 240);
    };

    this.dom.btnToggleLeft?.addEventListener('click', () =>
      toggleDock(this.dom.leftDock, this.dom.btnToggleLeft)
    );
    this.dom.btnToggleRight?.addEventListener('click', () =>
      toggleDock(this.dom.rightDock, this.dom.btnToggleRight)
    );

    // Bottom strip actions
    this.dom.btnClear?.addEventListener('click', () => {
      this.renderer.clearActiveEngine();
      showToast('Canvas cleared', 'info', 1400);
    });
    this.dom.btnSeed?.addEventListener('click', () => {
      this.renderer.seedActiveEngine();
      showToast('Simulation re-seeded', 'info', 1400);
    });
    this.dom.btnUndo?.addEventListener('click', () => {
      if (this.store.canUndo()) {
        this.store.undo();
        showToast('Undo', 'info', 1000);
      }
    });
    this.dom.btnRedo?.addEventListener('click', () => {
      if (this.store.canRedo()) {
        this.store.redo();
        showToast('Redo', 'info', 1000);
      }
    });
    this.dom.btnSnapshot?.addEventListener('click', () => {
      const ok = this.renderer.captureSnapshot();
      showToast(ok ? 'PNG Snapshot saved' : 'Snapshot unavailable', ok ? 'success' : 'error');
    });
    this.dom.btnRecord?.addEventListener('click', () => {
      this.renderer.toggleRecording((recording) => {
        this._isRecording = recording;
        this.dom.btnRecord?.classList.toggle('active', recording);
        this.dom.btnRecord?.classList.toggle('recording', recording);
        this.dom.btnRecord?.setAttribute('aria-pressed', String(recording));
        showToast(recording ? 'Recording WebM video...' : 'Video recording saved', recording ? 'info' : 'success');
      });
    });
    this.dom.btnShare?.addEventListener('click', () => this.sharePresetUrl());

    // Welcome banner
    this.dom.btnIgniteAudio?.addEventListener('click', () => {
      this.enableAudio();
      // Play a lush welcoming harmonic triad shimmer
      const a = this.store.getState().audio;
      this.synth.triggerNote(a.rootNote || 48, 0.72, 1.4, 'chord', a);
    });
    this.dom.btnDismissWelcome?.addEventListener('click', () => this._dismissWelcome());
  }

  // ---------------------------------------------------------------------------
  // Responsive Mobile Sheet Manager (<768px portrait & 844x390 landscape)
  // ---------------------------------------------------------------------------
  _bindMobileSheet() {
    const nav = this.dom.mobileNav;
    const sheet = this.dom.mobileSheet;
    if (!nav || !sheet) return;

    const tabButtons = nav.querySelectorAll('[data-sheet-tab]');
    tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.sheetTab;
        if (!tab) return;
        if (tab === 'patch') {
          this.closeMobileSheet();
          this.patchbay.toggle();
          this._syncMobileNavActive();
          return;
        }
        if (this.patchbay.isOpen()) {
          this.patchbay.close();
        }
        if (this._activeMobileTab === tab) {
          this.closeMobileSheet();
        } else {
          this._openMobileSheetTab(tab);
        }
      });
    });

    this.dom.sheetClose?.addEventListener('click', () => this.closeMobileSheet());

    // Swipe-down gesture on #sheet-handle
    const handle = this.dom.sheetHandle;
    if (handle) {
      let swiping = false;
      let pointerId = null;
      let startY = 0;
      let lastY = 0;
      let startTime = 0;

      handle.style.touchAction = 'none';

      handle.addEventListener('pointerdown', (e) => {
        swiping = true;
        pointerId = e.pointerId;
        startY = e.clientY;
        lastY = e.clientY;
        startTime = performance.now();
        sheet.style.transition = 'none';
        try {
          handle.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      });

      handle.addEventListener('pointermove', (e) => {
        if (!swiping || e.pointerId !== pointerId) return;
        lastY = e.clientY;
        const dy = Math.max(0, e.clientY - startY);
        sheet.style.transform = `translateY(${dy}px)`;
      });

      const endSwipe = (e) => {
        if (!swiping || e.pointerId !== pointerId) return;
        swiping = false;
        pointerId = null;
        sheet.style.transition = '';
        try {
          if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        const dy = Math.max(0, lastY - startY);
        const dt = Math.max(1, performance.now() - startTime);
        const velocity = dy / dt;
        if (dy > 55 || velocity > 0.45) {
          sheet.style.transform = '';
          this.closeMobileSheet();
        } else {
          sheet.style.transform = '';
        }
      };

      handle.addEventListener('pointerup', endSwipe);
      handle.addEventListener('pointercancel', endSwipe);
    }

    // Automatically restore re-parented nodes when leaving mobile layout
    const onMqChange = () => {
      if (!this._mobileMql.matches && this._activeMobileTab) {
        this.closeMobileSheet();
      }
      if (this._tabletMql.matches) {
        this.dom.leftDock?.classList.add('collapsed');
        this.dom.rightDock?.classList.add('collapsed');
      } else if (!this._mobileMql.matches) {
        this.dom.leftDock?.classList.remove('collapsed');
        this.dom.rightDock?.classList.remove('collapsed');
      }
      this.visualizers.resize();
    };

    if (this._mobileMql.addEventListener) {
      this._mobileMql.addEventListener('change', onMqChange);
      this._tabletMql.addEventListener('change', onMqChange);
    }
  }

  _restoreMovedNodes() {
    for (const node of this._movedNodes) {
      const marker = this._homeAnchors.get(node);
      if (marker && marker.parentNode) {
        marker.parentNode.insertBefore(node, marker.nextSibling);
      }
    }
    this._movedNodes.length = 0;
  }

  _moveIntoSheet(node) {
    if (!node || !this.dom.sheetBody) return;
    this.dom.sheetBody.appendChild(node);
    this._movedNodes.push(node);
  }

  _openMobileSheetTab(tab) {
    const sheet = this.dom.mobileSheet;
    const body = this.dom.sheetBody;
    if (!sheet || !body) return;

    this._restoreMovedNodes();
    body.innerHTML = '';
    this._activeMobileTab = tab;

    const titles = {
      engine: 'Engine & Visuals',
      synth: 'Modular Synth',
      seq: 'Euclidean Sequencer',
      play: 'Harmonic Keys & Tools',
    };
    if (this.dom.sheetTitle) {
      this.dom.sheetTitle.textContent = titles[tab] || 'Controls';
    }

    if (tab === 'engine') {
      this._moveIntoSheet(this.dom.panelEngine);
      this._moveIntoSheet(this.dom.panelVisual);
      this._moveIntoSheet(this.dom.quickPresetsCard);
    } else if (tab === 'synth') {
      this._moveIntoSheet(this.dom.panelSynth);
    } else if (tab === 'seq') {
      this._moveIntoSheet(this.dom.panelSequencer);
    } else if (tab === 'play') {
      this._moveIntoSheet(this.dom.harmonicKeys);
      if (this.dom.bottomActions) {
        this._moveIntoSheet(this.dom.bottomActions);
      } else {
        body.appendChild(
          makeActionRow([
            { label: 'Clear', onClick: () => this.renderer.clearActiveEngine() },
            { label: 'Re-seed', onClick: () => this.renderer.seedActiveEngine() },
            { label: 'Presets', onClick: () => this.openPresets() },
            { label: 'Theme', onClick: () => this.cycleTheme() },
            { label: 'Share', onClick: () => this.sharePresetUrl() },
          ])
        );
      }
    }

    sheet.setAttribute('aria-hidden', 'false');
    sheet.classList.add('open', 'is-open');
    sheet.style.transform = '';
    this._syncMobileNavActive();

    requestAnimationFrame(() => {
      if (tab === 'seq') this.visualizers.resize();
      if (tab === 'engine') this._engineControls.xyPad?.resize?.();
    });
  }

  isMobileSheetOpen() {
    return this._activeMobileTab !== null;
  }

  closeMobileSheet() {
    const sheet = this.dom.mobileSheet;
    if (sheet) {
      sheet.setAttribute('aria-hidden', 'true');
      sheet.classList.remove('open', 'is-open');
      sheet.style.transform = '';
    }
    this._restoreMovedNodes();
    if (this.dom.sheetBody) this.dom.sheetBody.innerHTML = '';
    this._activeMobileTab = null;
    this._syncMobileNavActive();
    requestAnimationFrame(() => this.visualizers.resize());
  }

  _syncMobileNavActive() {
    if (!this.dom.mobileNav) return;
    const buttons = this.dom.mobileNav.querySelectorAll('[data-sheet-tab]');
    const patchOpen = this.patchbay.isOpen();
    buttons.forEach((btn) => {
      const tab = btn.dataset.sheetTab;
      const isActive = (tab === 'patch' && patchOpen) || tab === this._activeMobileTab;
      btn.classList.toggle('active', isActive);
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
      btn.setAttribute('aria-selected', String(isActive));
    });
  }

  // ---------------------------------------------------------------------------
  // Full State Synchronization (zero DOM rebuild unless engine changed)
  // ---------------------------------------------------------------------------
  sync(state) {
    if (!state) return;

    // 1. Shell attributes & Theme
    const theme = state.theme || 'obsidian';
    const zen = Boolean(state.zenMode);
    const engine = state.engine || 'fluid';

    document.documentElement.dataset.theme = theme;
    if (this.dom.shell) {
      this.dom.shell.dataset.theme = theme;
      this.dom.shell.dataset.zen = String(zen);
      this.dom.shell.dataset.engine = engine;
    }

    // 2. Rebuild dynamic engine panel ONLY if engine changed
    if (this._builtEngine !== engine) {
      this._buildEnginePanel(state);
    }

    // 3. Engine tabs active state
    if (this.dom.engineTabs) {
      this.dom.engineTabs.querySelectorAll('[data-engine]').forEach((btn) => {
        const active = btn.dataset.engine === engine;
        btn.classList.toggle('active', active);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    // 4. Transport & utility buttons
    const audioEnabled = Boolean(state.audio?.enabled);
    const isPlaying = Boolean(state.audio?.playing);

    if (this.dom.btnAudio) {
      this.dom.btnAudio.classList.toggle('active', audioEnabled);
      this.dom.btnAudio.classList.toggle('is-active', audioEnabled);
      this.dom.btnAudio.setAttribute('aria-pressed', String(audioEnabled));
    }
    if (this.dom.btnPlay) {
      this.dom.btnPlay.classList.toggle('active', isPlaying);
      this.dom.btnPlay.classList.toggle('is-active', isPlaying);
      this.dom.btnPlay.setAttribute('aria-pressed', String(isPlaying));
      const lbl = this.dom.btnPlay.querySelector('.btn-label');
      if (lbl) lbl.textContent = isPlaying ? 'Pause' : 'Play';
    }
    if (this.dom.bpmDisplay) {
      this.dom.bpmDisplay.textContent = `${Math.round(state.audio?.bpm ?? 118)} BPM`;
    }
    if (this.dom.btnPatchbay) {
      const open = this.patchbay.isOpen();
      this.dom.btnPatchbay.classList.toggle('active', open);
      this.dom.btnPatchbay.setAttribute('aria-pressed', String(open));
    }
    if (this.dom.btnZen) {
      this.dom.btnZen.classList.toggle('active', zen);
      this.dom.btnZen.setAttribute('aria-pressed', String(zen));
    }

    // Undo / Redo disabled state
    if (this.dom.btnUndo) this.dom.btnUndo.disabled = !this.store.canUndo();
    if (this.dom.btnRedo) this.dom.btnRedo.disabled = !this.store.canRedo();

    // 5. Sync Engine Controls
    const sim = state.sim || {};
    const ec = this._engineControls;
    if (engine === 'fluid') {
      ec.fluidCurl?.setValue(sim.fluidCurl);
      ec.fluidDissipation?.setValue(sim.fluidDissipation);
      ec.fluidVelocityDissipation?.setValue(sim.fluidVelocityDissipation);
      ec.fluidSplatRadius?.setValue(sim.fluidSplatRadius);
      ec.fluidSpecular?.setValue(sim.fluidSpecular);
      ec.fluidPressureIters?.setValue(sim.fluidPressureIters);
      ec.fluidPaintObstacles?.setValue(sim.fluidPaintObstacles);
    } else if (engine === 'rd') {
      ec.xyPad?.setValues(sim.rdFeed, sim.rdKill);
      ec.rdSpeed?.setValue(sim.rdSpeed);
      ec.rdBrush?.setValue(sim.rdBrush);
      ec.rdRelief?.setValue(sim.rdRelief);
    } else if (engine === 'particles') {
      ec.particleAttractorMode?.setValue(sim.particleAttractorMode);
      ec.particleGravity?.setValue(sim.particleGravity);
      ec.particleSwirl?.setValue(sim.particleSwirl);
      ec.particleTrail?.setValue(sim.particleTrail);
      ec.particleTurbulence?.setValue(sim.particleTurbulence);
      ec.particleDamping?.setValue(sim.particleDamping);
    } else if (engine === 'raymarch') {
      ec.rmScene?.setValue(sim.rmScene);
      ec.rmPower?.setValue(sim.rmPower);
      ec.rmMorph?.setValue(sim.rmMorph);
      ec.rmSpeed?.setValue(sim.rmSpeed);
      ec.rmGlow?.setValue(sim.rmGlow);
      ec.rmRefract?.setValue(sim.rmRefract);
    }

    // 6. Sync Visual Controls
    const vc = this._visualControls;
    if (vc.swatches) {
      for (const [id, btn] of vc.swatches) {
        const active = id === state.palette;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }
    vc.debugPass?.setValue(state.debugPass);
    vc.bloom?.setValue(sim.bloom);
    vc.exposure?.setValue(sim.exposure);
    vc.chromatic?.setValue(sim.chromatic);
    vc.grain?.setValue(sim.grain);

    // 7. Sync Synth Controls
    const a = state.audio || {};
    const lfos = state.lfos || [];
    const sc = this._synthControls;
    sc.waveform?.setValue(a.waveform);
    sc.scale?.setValue(a.scale);
    sc.rootNote?.setValue(a.rootNote);
    sc.touchPlay?.setValue(a.touchPlay);
    sc.masterVolume?.setValue(a.masterVolume);
    sc.cutoff?.setValue(a.cutoff);
    sc.resonance?.setValue(a.resonance);
    sc.fmIndex?.setValue(a.fmIndex);
    sc.fmRatio?.setValue(a.fmRatio);
    sc.detune?.setValue(a.detune);
    sc.subLevel?.setValue(a.subLevel);
    sc.attack?.setValue(a.attack);
    sc.release?.setValue(a.release);
    sc.delayTime?.setValue(a.delayTime);
    sc.delayFeedback?.setValue(a.delayFeedback);
    sc.delayMix?.setValue(a.delayMix);
    sc.reverbMix?.setValue(a.reverbMix);
    if (lfos[0]) {
      sc.lfo1Rate?.setValue(lfos[0].rate);
      sc.lfo1Shape?.setValue(lfos[0].shape);
    }
    if (lfos[1]) {
      sc.lfo2Rate?.setValue(lfos[1].rate);
      sc.lfo2Shape?.setValue(lfos[1].shape);
    }

    // 8. Sync Sequencer & Harmonic Keyboard
    this._seqControls.bpm?.setValue(a.bpm);
    this._seqControls.swing?.setValue(a.swing);
    this._syncSequencerTrackControls(state);
    this.keyboard?.updateScale();

    // 9. Sync Theme Switcher buttons
    for (const [id, btn] of this._themeBtns) {
      btn.classList.toggle('active', id === theme);
      btn.setAttribute('aria-pressed', String(id === theme));
    }

    this._syncMobileNavActive();
  }

  dispose() {
    this.keyboard?.destroy?.();
  }
}
