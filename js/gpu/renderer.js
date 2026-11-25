// js/gpu/renderer.js
// Multi-pass WebGL2 HDR Post-Processing MasterRenderer orchestrating
// Fluid, Reaction-Diffusion, N-Body Particles, and 3D Raymarching engines.

import { FluidEngine } from './shaders-fluid.js';
import { ReactionDiffusionEngine } from './shaders-rd.js';
import { ParticleEngine } from './shaders-particles.js';
import { RaymarchEngine } from './shaders-raymarch.js';
import {
  getPaletteColors,
  FULLSCREEN_VERT,
  createGLContext,
  createProgram,
  createFBO,
  createQuadRenderer,
  Canvas2DFallbackRenderer,
} from './webgl-utils.js';

// ---------------------------------------------------------------------------
// Post-Processing GLSL ES 3.00 Shaders
// ---------------------------------------------------------------------------

const BLOOM_PREFILTER_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uKnee;

vec3 softPrefilter(vec3 c) {
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  rq = (rq * rq) / max(4.0 * uKnee, 0.0001);
  float contrib = max(rq, br - uThreshold) / max(br, 0.0001);
  return max(c * contrib, 0.0);
}

void main() {
  // 4-tap box downsample to suppress single-pixel fireflies
  vec3 s0 = texture(uSceneTex, vUv + vec2(-0.5, -0.5) * uTexelSize).rgb;
  vec3 s1 = texture(uSceneTex, vUv + vec2( 0.5, -0.5) * uTexelSize).rgb;
  vec3 s2 = texture(uSceneTex, vUv + vec2(-0.5,  0.5) * uTexelSize).rgb;
  vec3 s3 = texture(uSceneTex, vUv + vec2( 0.5,  0.5) * uTexelSize).rgb;
  vec3 avg = (s0 + s1 + s2 + s3) * 0.25;
  // Convert mildly toward linear so bright peaks dominate bloom cleanly
  vec3 lin = pow(max(avg, 0.0), vec3(1.5));
  fragColor = vec4(softPrefilter(lin), 1.0);
}
`;

const BLUR_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uDirection; // (texelSizeX, 0) or (0, texelSizeY)

void main() {
  // 9-tap separable Gaussian kernel (5 texture fetches via bilinear offsets)
  vec3 sum = texture(uInputTex, vUv).rgb * 0.2270270270;
  vec2 off1 = uDirection * 1.3846153846;
  vec2 off2 = uDirection * 3.2307692308;
  sum += texture(uInputTex, vUv + off1).rgb * 0.3162162162;
  sum += texture(uInputTex, vUv - off1).rgb * 0.3162162162;
  sum += texture(uInputTex, vUv + off2).rgb * 0.0702702703;
  sum += texture(uInputTex, vUv - off2).rgb * 0.0702702703;
  fragColor = vec4(sum, 1.0);
}
`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex0;
uniform sampler2D uBloomTex1;
uniform sampler2D uBloomTex2;
uniform float uBloom;
uniform float uExposure;
uniform float uChromatic;
uniform float uGrain;
uniform float uTime;
uniform int uDebugPass;

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 centered = vUv - 0.5;
  float dist2 = dot(centered, centered);

  // Subtle radial chromatic aberration (attenuated in diagnostic debug passes)
  float caAmt = uChromatic * 0.011 * (uDebugPass == 0 ? 1.0 : 0.0);
  vec2 caOffset = centered * (dist2 * caAmt * 2.6 + caAmt * 0.35);

  vec3 scene;
  if (caAmt > 0.00005) {
    float r = texture(uSceneTex, clamp(vUv + caOffset, 0.001, 0.999)).r;
    float g = texture(uSceneTex, vUv).g;
    float b = texture(uSceneTex, clamp(vUv - caOffset, 0.001, 0.999)).b;
    scene = vec3(r, g, b);
  } else {
    scene = texture(uSceneTex, vUv).rgb;
  }

  // Diagnostic passes render cleanly with gentle exposure and no distortion
  if (uDebugPass != 0) {
    vec3 dbg = clamp(scene * max(0.75, uExposure * 0.9), 0.0, 1.0);
    fragColor = vec4(dbg, 1.0);
    return;
  }

  // Lift scene to balanced linear working space while preserving obsidian blacks
  vec3 color = pow(max(scene, 0.0), vec3(1.6));

  // Combine 3-tier multi-scale bloom pyramid
  if (uBloom > 0.004) {
    vec3 b0 = texture(uBloomTex0, vUv).rgb;
    vec3 b1 = texture(uBloomTex1, vUv).rgb;
    vec3 b2 = texture(uBloomTex2, vUv).rgb;
    vec3 bloom = b0 * 0.34 + b1 * 0.40 + b2 * 0.26;
    color += bloom * (uBloom * 1.15);
  }

  // Exposure + ACES Filmic Tone Mapping
  color *= max(0.2, uExposure);
  color = acesToneMap(color);

  // Subtle corner vignette
  float vignette = 1.0 - smoothstep(0.28, 0.92, dist2 * 1.45) * 0.32;
  color *= vignette;

  // Gamma encode to display sRGB
  color = pow(max(color, 0.0), vec3(1.0 / 2.2));

  // Fine animated organic film grain
  if (uGrain > 0.002) {
    float n = hash12(gl_FragCoord.xy + fract(uTime * 37.13) * 512.0) - 0.5;
    color += n * (uGrain * 0.095);
  }

  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

const DEBUG_PASS_INDEX = {
  beauty: 0,
  field: 1,
  normals: 2,
  raw: 3,
};

const ENGINE_CONSTRUCTORS = {
  fluid: FluidEngine,
  rd: ReactionDiffusionEngine,
  particles: ParticleEngine,
  raymarch: RaymarchEngine,
};

export class MasterRenderer {
  constructor(canvas, store) {
    this.canvas = canvas;
    this.store = store;

    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.contextLost = false;
    this.fallback = null;

    this.glCtx = null;
    this.gl = null;
    this.quad = null;

    this.sceneFBO = null;
    this.bloomLevels = [];
    this.prefilterProg = null;
    this.blurProg = null;
    this.compositeProg = null;

    this.engines = {
      fluid: null,
      rd: null,
      particles: null,
      raymarch: null,
    };
    this.engineSizes = new Map();
    this.activeEngineId = null;

    // Telemetry state
    this.fps = 60;
    this.frameMs = 16.6;
    this._lastFrameTs = performance.now();
    this._lastTime = 0;
    this._lastState = store?.getState?.() || null;
    this._lastModValues = {};

    // Recording state
    this._mediaRecorder = null;
    this._recordChunks = [];

    // Context lifecycle handlers
    this._onContextLost = this._handleContextLost.bind(this);
    this._onContextRestored = this._handleContextRestored.bind(this);
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);

    this._initWebGL();
  }

  _initWebGL() {
    this.glCtx = createGLContext(this.canvas);
    if (!this.glCtx.isWebGL2 || !this.glCtx.gl) {
      this.fallback = new Canvas2DFallbackRenderer(this.canvas, this.store);
      return;
    }

    this.gl = this.glCtx.gl;
    try {
      this.quad = createQuadRenderer(this.gl);
      this.prefilterProg = createProgram(this.gl, FULLSCREEN_VERT, BLOOM_PREFILTER_FRAG);
      this.blurProg = createProgram(this.gl, FULLSCREEN_VERT, BLUR_FRAG);
      this.compositeProg = createProgram(this.gl, FULLSCREEN_VERT, COMPOSITE_FRAG);
      this.resize();
    } catch (err) {
      console.error('[AETHER] WebGL2 post-processing init failed, activating Canvas2D fallback:', err);
      this._disposeGLResources();
      this.gl = null;
      this.glCtx.isWebGL2 = false;
      this.fallback = new Canvas2DFallbackRenderer(this.canvas, this.store);
    }
  }

  _handleContextLost(event) {
    event.preventDefault();
    this.contextLost = true;
  }

  _handleContextRestored() {
    this.contextLost = false;
    this.engines = { fluid: null, rd: null, particles: null, raymarch: null };
    this.engineSizes.clear();
    this.sceneFBO = null;
    this.bloomLevels = [];
    this.quad = null;
    this.prefilterProg = null;
    this.blurProg = null;
    this.compositeProg = null;
    this._initWebGL();
  }

  _disposeBloomFBOs() {
    for (const lvl of this.bloomLevels) {
      lvl.a?.dispose();
      lvl.b?.dispose();
    }
    this.bloomLevels = [];
  }

  _createPostFBOs() {
    const gl = this.gl;
    if (!gl) return;

    const filter = this.glCtx.linearFiltering ? gl.LINEAR : gl.NEAREST;
    const fmt = this.glCtx.formats.rgba;

    this.sceneFBO?.dispose();
    this.sceneFBO = createFBO(gl, this.width, this.height, fmt, filter);

    this._disposeBloomFBOs();
    const numLevels = this.glCtx.tier === 'low' ? 2 : 3;
    let bw = Math.max(2, this.width >> 1);
    let bh = Math.max(2, this.height >> 1);
    for (let i = 0; i < numLevels; i++) {
      this.bloomLevels.push({
        a: createFBO(gl, bw, bh, fmt, filter),
        b: createFBO(gl, bw, bh, fmt, filter),
      });
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
  }

  resize() {
    if (this.fallback) {
      this.fallback.resize();
      this.width = this.fallback.width;
      this.height = this.fallback.height;
      return;
    }
    if (!this.gl || this.contextLost) return;

    const rect = this.canvas.getBoundingClientRect();
    const cssW = rect.width || window.innerWidth || 1280;
    const cssH = rect.height || window.innerHeight || 720;

    const tier = this.glCtx.tier;
    const dprCap = tier === 'high' ? 2 : tier === 'medium' ? 1.5 : 1.25;
    this.dpr = Math.min(window.devicePixelRatio || 1, dprCap);

    const maxTex = this.glCtx.maxTextureSize || 4096;
    const nextW = Math.min(maxTex, Math.max(2, Math.floor(cssW * this.dpr)));
    const nextH = Math.min(maxTex, Math.max(2, Math.floor(cssH * this.dpr)));

    if (nextW === this.width && nextH === this.height && this.sceneFBO) {
      return;
    }

    this.width = nextW;
    this.height = nextH;
    this.canvas.width = nextW;
    this.canvas.height = nextH;

    this._createPostFBOs();

    // Resize active engine immediately; inactive engines resize lazily when activated
    if (this.activeEngineId && this.engines[this.activeEngineId]) {
      this.engines[this.activeEngineId].resize?.(nextW, nextH);
      this.engineSizes.set(this.activeEngineId, `${nextW}x${nextH}`);
    }
  }

  _getOrCreateEngine(engineId, state) {
    const id = ENGINE_CONSTRUCTORS[engineId] ? engineId : 'fluid';
    let engine = this.engines[id];
    const sizeKey = `${this.width}x${this.height}`;

    if (!engine) {
      const Ctor = ENGINE_CONSTRUCTORS[id];
      engine = new Ctor(this.glCtx);
      engine.resize?.(this.width, this.height);
      const paletteColors = getPaletteColors(state?.palette);
      engine.seedInitial?.(paletteColors);
      this.engines[id] = engine;
      this.engineSizes.set(id, sizeKey);
    } else if (this.engineSizes.get(id) !== sizeKey) {
      engine.resize?.(this.width, this.height);
      this.engineSizes.set(id, sizeKey);
    }

    this.activeEngineId = id;
    return engine;
  }

  _pickVibrantColor(pointerId, time, paletteId) {
    const stops = getPaletteColors(paletteId);
    // Smoothly cycle through the 4 luminous stops (1..4), skipping the dark base stop (0)
    const phase = (((time || 0) * 0.24 + (Math.abs(pointerId || 0) % 7) * 0.37) % 1 + 1) % 1;
    const scaled = phase * 3.0;
    const idx = Math.min(2, Math.floor(scaled));
    const frac = scaled - idx;
    const cA = stops[1 + idx];
    const cB = stops[2 + idx];
    return [
      cA[0] + (cB[0] - cA[0]) * frac,
      cA[1] + (cB[1] - cA[1]) * frac,
      cA[2] + (cB[2] - cA[2]) * frac,
    ];
  }

  handlePointerInput(normX, normY, dx, dy, pointerId = 0, isDown = true, options = {}) {
    if (this.fallback) {
      this.fallback.handlePointerInput(normX, normY, dx, dy, pointerId, isDown, options);
      return;
    }
    if (!this.gl || this.contextLost) return;

    const state = this._lastState || this.store?.getState?.();
    const engineId = state?.engine || this.activeEngineId || 'fluid';
    const engine = this._getOrCreateEngine(engineId, state);

    if (engineId === 'raymarch') {
      if (isDown && (dx !== 0 || dy !== 0)) {
        engine.orbit?.(dx, dy);
      }
      if (options.isTap || options.isStart) {
        engine.splat?.(normX, normY, dx, dy);
      }
      return;
    }

    if (engineId !== 'particles' && isDown === false) {
      return;
    }

    const colorRGB = options.colorRGB || this._pickVibrantColor(pointerId, this._lastTime, state?.palette);
    let radius = options.radius;
    if (radius === undefined) {
      if (engineId === 'fluid') radius = state?.sim?.fluidSplatRadius ?? 0.28;
      else if (engineId === 'rd') radius = state?.sim?.rdBrush ?? 0.045;
      else radius = 0.14;
    }

    const splatOpts = {
      ...options,
      pointerId,
      isDown,
      paintObstacles: Boolean(state?.sim?.fluidPaintObstacles),
      attractorMode: state?.sim?.particleAttractorMode || 'attract',
    };

    engine.splat?.(normX, normY, dx, dy, colorRGB, radius, splatOpts);
  }

  handleZoom(delta) {
    if (this.fallback) {
      this.fallback.handleZoom(delta);
      return;
    }
    if (!this.gl || this.contextLost) return;
    if (this.activeEngineId === 'raymarch') {
      this.engines.raymarch?.zoom?.(delta);
    }
  }

  handleDoubleTap(normX, normY) {
    if (this.fallback) {
      this.fallback.handleDoubleTap(normX, normY);
      return;
    }
    if (!this.gl || this.contextLost) return;

    const state = this._lastState || this.store?.getState?.();
    const engineId = state?.engine || this.activeEngineId || 'fluid';
    const engine = this._getOrCreateEngine(engineId, state);
    const paletteColors = getPaletteColors(state?.palette);

    if (engineId === 'particles') {
      engine.addAttractor?.(normX, normY, state?.sim?.particleAttractorMode || 'attract');
      engine.pulse?.(normX, normY, 0.9, paletteColors);
    } else if (engineId === 'fluid') {
      engine.pulse?.(normX, normY, 1.35, paletteColors);
      // Add an artistic 6-spoke swirling multi-color vortex burst
      const spokes = 6;
      const radius = (state?.sim?.fluidSplatRadius ?? 0.28) * 1.15;
      for (let i = 0; i < spokes; i++) {
        const ang = (i / spokes) * Math.PI * 2 + this._lastTime;
        const ox = Math.max(0.02, Math.min(0.98, normX + Math.cos(ang) * 0.025));
        const oy = Math.max(0.02, Math.min(0.98, normY + Math.sin(ang) * 0.025));
        const vx = Math.cos(ang + 0.65) * 0.055;
        const vy = Math.sin(ang + 0.65) * 0.055;
        const col = paletteColors[1 + (i % 4)];
        engine.splat?.(ox, oy, vx, vy, col, radius, { paintObstacles: false });
      }
    } else if (engineId === 'rd') {
      engine.pulse?.(normX, normY, 1.25, paletteColors);
    } else if (engineId === 'raymarch') {
      engine.resetCamera?.();
      engine.pulse?.(normX, normY, 0.9, paletteColors);
    }
  }

  triggerBeatImpulse({ trackId, trackIndex = 0, intensity = 0.8, normX, normY } = {}) {
    if (this.fallback) {
      this.fallback.triggerBeatImpulse({ trackId, trackIndex, intensity, normX, normY });
      return;
    }
    if (!this.gl || this.contextLost) return;

    const state = this._lastState || this.store?.getState?.();
    const engineId = state?.engine || this.activeEngineId || 'fluid';
    const engine = this._getOrCreateEngine(engineId, state);
    const paletteColors = getPaletteColors(state?.palette);

    const goldenAngle = 2.39996323;
    const phase = this._lastTime * 1.4 + trackIndex * goldenAngle;
    const radial = trackId === 'kick' || trackIndex === 0 ? 0.14 : 0.24;
    const nx = normX !== undefined ? normX : 0.5 + Math.cos(phase) * radial;
    const ny = normY !== undefined ? normY : 0.5 + Math.sin(phase) * radial;

    engine.pulse?.(nx, ny, intensity, paletteColors);
  }

  clearActiveEngine() {
    if (this.fallback) {
      this.fallback.clearActiveEngine();
      return;
    }
    if (!this.gl || this.contextLost) return;
    const state = this._lastState || this.store?.getState?.();
    const engine = this._getOrCreateEngine(state?.engine || this.activeEngineId || 'fluid', state);
    engine.clear?.();
  }

  seedActiveEngine() {
    if (this.fallback) {
      this.fallback.seedActiveEngine();
      return;
    }
    if (!this.gl || this.contextLost) return;
    const state = this._lastState || this.store?.getState?.();
    const engine = this._getOrCreateEngine(state?.engine || this.activeEngineId || 'fluid', state);
    engine.seedInitial?.(getPaletteColors(state?.palette));
  }

  addRandomAttractor() {
    if (this.fallback) {
      this.fallback.addRandomAttractor();
      return;
    }
    if (!this.gl || this.contextLost) return;
    const state = this._lastState || this.store?.getState?.();
    const engine = this.engines.particles || this._getOrCreateEngine('particles', state);
    const nx = 0.22 + Math.random() * 0.56;
    const ny = 0.22 + Math.random() * 0.56;
    engine.addAttractor?.(nx, ny, state?.sim?.particleAttractorMode || 'attract');
  }

  clearAttractors() {
    if (this.fallback) {
      this.fallback.clearAttractors();
      return;
    }
    this.engines.particles?.clearAttractors?.();
  }

  resetCamera() {
    if (this.fallback) {
      this.fallback.resetCamera();
      return;
    }
    this.engines.raymarch?.resetCamera?.();
  }

  _resetGLState() {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.colorMask(true, true, true, true);
  }

  _renderPostProcess(engine, time, state, modValues, paletteColors) {
    const gl = this.gl;
    if (!gl || !this.sceneFBO) return;

    this._resetGLState();

    // 1. Render active simulation engine into Scene FBO
    engine.render(this.sceneFBO, state, modValues, paletteColors);
    this._resetGLState();

    const sim = state?.sim || {};
    const debugPassKey = state?.debugPass || 'beauty';
    const debugPassIdx = DEBUG_PASS_INDEX[debugPassKey] ?? 0;

    const bloomAmt = Math.max(0, modValues.bloom ?? sim.bloom ?? 0.65);
    const exposure = Math.max(0.2, sim.exposure ?? 1.15);
    const chromatic = Math.max(0, modValues.chromatic ?? sim.chromatic ?? 0.22);
    const grain = Math.max(0, sim.grain ?? 0.12);

    // 2. Multi-scale Bloom Prefilter + Separable Gaussian Blur
    if (debugPassIdx === 0 && bloomAmt > 0.004 && this.bloomLevels.length > 0) {
      const lvl0 = this.bloomLevels[0];

      // Prefilter Scene -> Level 0 A
      this.prefilterProg.use();
      gl.uniform1i(this.prefilterProg.uniforms.uSceneTex, this.sceneFBO.attach(0));
      gl.uniform2f(
        this.prefilterProg.uniforms.uTexelSize,
        this.sceneFBO.texelSizeX,
        this.sceneFBO.texelSizeY
      );
      gl.uniform1f(
        this.prefilterProg.uniforms.uThreshold,
        this.glCtx.supportsFloatFBO ? 0.52 : 0.38
      );
      gl.uniform1f(this.prefilterProg.uniforms.uKnee, 0.35);
      this.quad.blit(lvl0.a);

      // Separable H/V Gaussian blur cascade across bloom mip levels
      this.blurProg.use();
      for (let i = 0; i < this.bloomLevels.length; i++) {
        const cur = this.bloomLevels[i];
        const src = i === 0 ? cur.a : this.bloomLevels[i - 1].a;

        // Horizontal pass -> cur.b
        const hScale = i === 0 ? 1.0 : 1.5;
        gl.uniform1i(this.blurProg.uniforms.uInputTex, src.attach(0));
        gl.uniform2f(this.blurProg.uniforms.uDirection, src.texelSizeX * hScale, 0.0);
        this.quad.blit(cur.b);

        // Vertical pass -> cur.a
        gl.uniform1i(this.blurProg.uniforms.uInputTex, cur.b.attach(0));
        gl.uniform2f(this.blurProg.uniforms.uDirection, 0.0, cur.b.texelSizeY * hScale);
        this.quad.blit(cur.a);
      }
    }

    // 3. Final Composite Pass -> Screen (null FBO)
    this.compositeProg.use();
    gl.uniform1i(this.compositeProg.uniforms.uSceneTex, this.sceneFBO.attach(0));

    const b0 = this.bloomLevels[0]?.a || this.sceneFBO;
    const b1 = this.bloomLevels[1]?.a || b0;
    const b2 = this.bloomLevels[2]?.a || b1;
    gl.uniform1i(this.compositeProg.uniforms.uBloomTex0, b0.attach(1));
    gl.uniform1i(this.compositeProg.uniforms.uBloomTex1, b1.attach(2));
    gl.uniform1i(this.compositeProg.uniforms.uBloomTex2, b2.attach(3));

    gl.uniform1f(this.compositeProg.uniforms.uBloom, bloomAmt);
    gl.uniform1f(this.compositeProg.uniforms.uExposure, exposure);
    gl.uniform1f(this.compositeProg.uniforms.uChromatic, chromatic);
    gl.uniform1f(this.compositeProg.uniforms.uGrain, grain);
    gl.uniform1f(this.compositeProg.uniforms.uTime, time || 0);
    gl.uniform1i(this.compositeProg.uniforms.uDebugPass, debugPassIdx);

    this.quad.blit(null);

    // Unbind texture units cleanly to prevent feedback-loop warnings on next frame
    for (let slot = 3; slot >= 0; slot--) {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  renderFrame(dt, time, state, modValues = {}) {
    const now = performance.now();
    const frameDelta = Math.max(1, now - this._lastFrameTs);
    this._lastFrameTs = now;
    this.frameMs = this.frameMs * 0.9 + frameDelta * 0.1;
    this.fps = this.fps * 0.9 + (1000 / frameDelta) * 0.1;

    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._lastTime = time || 0;
    this._lastState = state;
    this._lastModValues = modValues || {};

    if (this.fallback) {
      return this.fallback.renderFrame(safeDt, this._lastTime, state, this._lastModValues);
    }

    if (!this.gl || this.contextLost) {
      return {
        simEnergy: 0,
        fps: Math.round(this.fps),
        frameMs: Number(this.frameMs.toFixed(1)),
        engineStats: { label: 'Recovering', resolution: `${this.width}x${this.height}` },
        backend: 'WebGL2',
        tier: this.glCtx?.tier || 'low',
      };
    }

    const engineId = state?.engine || 'fluid';
    const engine = this._getOrCreateEngine(engineId, state);
    const paletteColors = getPaletteColors(state?.palette);

    if (!state?.paused) {
      this._resetGLState();
      engine.step?.(safeDt, this._lastTime, state, this._lastModValues, paletteColors);
    }

    this._renderPostProcess(engine, this._lastTime, state, this._lastModValues, paletteColors);

    const simEnergy = typeof engine.getEnergy === 'function' ? engine.getEnergy() : 0.25;
    const engineStats =
      typeof engine.getStats === 'function'
        ? engine.getStats()
        : { label: engineId.toUpperCase(), resolution: `${this.width}x${this.height}` };

    return {
      simEnergy,
      fps: Math.round(this.fps),
      frameMs: Number(this.frameMs.toFixed(1)),
      engineStats,
      backend: 'WebGL2',
      tier: this.glCtx.tier,
    };
  }

  captureSnapshot() {
    if (this.fallback) {
      return this.fallback.captureSnapshot();
    }
    if (!this.gl || this.contextLost) return null;

    // Re-render current frame synchronously right before reading back drawing buffer
    // because WebGL2 context is created with preserveDrawingBuffer: false.
    const state = this._lastState || this.store?.getState?.();
    if (state) {
      const engine = this._getOrCreateEngine(state.engine || this.activeEngineId || 'fluid', state);
      const paletteColors = getPaletteColors(state.palette);
      this._renderPostProcess(engine, this._lastTime, state, this._lastModValues || {}, paletteColors);
      this.gl.finish();
    }

    try {
      const dataUrl = this.canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `aether-snapshot-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return dataUrl;
    } catch (err) {
      console.error('[AETHER] Snapshot export failed:', err);
      return null;
    }
  }

  toggleRecording(onStateChange) {
    if (this.fallback) {
      return this.fallback.toggleRecording(onStateChange);
    }

    if (this._mediaRecorder && this._mediaRecorder.state === 'recording') {
      this._mediaRecorder.stop();
      return false;
    }

    if (typeof this.canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      onStateChange?.(false);
      return false;
    }

    try {
      const stream = this.canvas.captureStream(30);
      const mimeCandidates = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType, videoBitsPerSecond: 6_000_000 } : undefined
      );

      this._recordChunks = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          this._recordChunks.push(event.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (this._recordChunks.length > 0) {
          const blob = new Blob(this._recordChunks, { type: mimeType || 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `aether-capture-${Date.now()}.webm`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        }
        this._recordChunks = [];
        this._mediaRecorder = null;
        onStateChange?.(false);
      };

      recorder.onerror = () => {
        stream.getTracks().forEach((track) => track.stop());
        this._mediaRecorder = null;
        onStateChange?.(false);
      };

      recorder.start(250);
      this._mediaRecorder = recorder;
      onStateChange?.(true);
      return true;
    } catch (err) {
      console.error('[AETHER] Recording failed:', err);
      onStateChange?.(false);
      return false;
    }
  }

  _disposeGLResources() {
    for (const key of Object.keys(this.engines)) {
      this.engines[key]?.dispose?.();
      this.engines[key] = null;
    }
    this.engineSizes.clear();
    this.sceneFBO?.dispose();
    this.sceneFBO = null;
    this._disposeBloomFBOs();
    this.prefilterProg?.dispose();
    this.blurProg?.dispose();
    this.compositeProg?.dispose();
    this.quad?.dispose();
    this.prefilterProg = null;
    this.blurProg = null;
    this.compositeProg = null;
    this.quad = null;
  }

  dispose() {
    if (this._mediaRecorder && this._mediaRecorder.state === 'recording') {
      this._mediaRecorder.stop();
    }
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);

    if (this.fallback) {
      this.fallback.dispose();
      this.fallback = null;
    }
    if (this.gl) {
      this._disposeGLResources();
      this.gl = null;
    }
  }
}
