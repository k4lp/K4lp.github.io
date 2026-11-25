// js/gpu/webgl-utils.js
// Core WebGL2 infrastructure, scientific/artistic color palettes, FBO utilities,
// and graceful multi-mode Canvas2D fallback renderer for AETHER.

function rgbStopToCss([r, g, b]) {
  return `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
}

function makePalette(id, name, stops) {
  const pcts = ['0%', '26%', '52%', '78%', '100%'];
  const cssStops = stops.map((c, i) => `${rgbStopToCss(c)} ${pcts[i]}`).join(', ');
  return {
    id,
    name,
    stops,
    cssGradient: `linear-gradient(135deg, ${cssStops})`,
  };
}

export const PALETTES = {
  bioluminescent: makePalette('bioluminescent', 'Bioluminescent', [
    [0.02, 0.04, 0.14],
    [0.08, 0.28, 0.78],
    [0.03, 0.78, 0.94],
    [0.24, 0.97, 0.74],
    [0.92, 0.99, 1.00],
  ]),
  solar: makePalette('solar', 'Solar Flare', [
    [0.09, 0.02, 0.06],
    [0.58, 0.07, 0.15],
    [0.96, 0.34, 0.06],
    [1.00, 0.74, 0.14],
    [1.00, 0.97, 0.84],
  ]),
  cyber: makePalette('cyber', 'Cyber Neon', [
    [0.06, 0.02, 0.15],
    [0.44, 0.06, 0.72],
    [0.96, 0.14, 0.64],
    [0.12, 0.88, 0.98],
    [0.95, 0.95, 1.00],
  ]),
  obsidianGold: makePalette('obsidianGold', 'Obsidian Gold', [
    [0.04, 0.04, 0.06],
    [0.26, 0.19, 0.10],
    [0.72, 0.50, 0.17],
    [0.98, 0.80, 0.35],
    [1.00, 0.96, 0.80],
  ]),
  aurora: makePalette('aurora', 'Aurora Borealis', [
    [0.02, 0.05, 0.12],
    [0.05, 0.46, 0.46],
    [0.16, 0.94, 0.58],
    [0.50, 0.45, 0.98],
    [0.90, 0.80, 1.00],
  ]),
  infrared: makePalette('infrared', 'Infrared Thermal', [
    [0.04, 0.01, 0.15],
    [0.34, 0.04, 0.58],
    [0.88, 0.12, 0.34],
    [1.00, 0.54, 0.08],
    [1.00, 0.96, 0.52],
  ]),
};

const PALETTE_FLAT_CACHE = new Map();

export function getPaletteColors(paletteId) {
  const palette = PALETTES[paletteId] || PALETTES.bioluminescent;
  return palette.stops;
}

export function getPaletteFlatArray(paletteId) {
  const key = PALETTES[paletteId] ? paletteId : 'bioluminescent';
  let flat = PALETTE_FLAT_CACHE.get(key);
  if (!flat) {
    const stops = PALETTES[key].stops;
    flat = new Float32Array(15);
    for (let i = 0; i < 5; i++) {
      flat[i * 3 + 0] = stops[i][0];
      flat[i * 3 + 1] = stops[i][1];
      flat[i * 3 + 2] = stops[i][2];
    }
    PALETTE_FLAT_CACHE.set(key, flat);
  }
  return flat;
}

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
out vec2 vUv;

void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

function testRenderTargetFormat(gl, internalFormat, format, type, filter) {
  if (internalFormat === undefined || format === undefined || type === undefined) {
    return false;
  }
  // Clear prior GL error state before probing
  while (gl.getError() !== gl.NO_ERROR) {
    // drain
  }

  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  let complete = false;

  try {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

    if (gl.getError() === gl.NO_ERROR) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      complete = status === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR;
    }
  } catch {
    complete = false;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (fbo) gl.deleteFramebuffer(fbo);
    if (tex) gl.deleteTexture(tex);
    while (gl.getError() !== gl.NO_ERROR) {
      // drain any error produced by unsupported format probe
    }
  }

  return complete;
}

function pickSupportedFormat(gl, candidates, filter) {
  for (const cand of candidates) {
    if (testRenderTargetFormat(gl, cand.internalFormat, cand.format, cand.type, filter)) {
      return cand;
    }
  }
  return { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
}

function detectTier(gl, rendererName, maxTextureSize) {
  const name = String(rendererName || '');
  const isSoftware = /swiftshader|llvmpipe|software|mesa offscreen|basic render|warp/i.test(name);
  if (isSoftware) {
    return 'low';
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  const winW = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
  const winH = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;

  const isMobileUA = /Android|iPhone|iPad|iPod|Mobile|webOS/i.test(ua);
  const isSmallTouch = touchPoints > 1 && Math.min(winW, winH) < 920;
  const isMobile = isMobileUA || isSmallTouch;

  if (maxTextureSize < 4096) {
    return 'low';
  }

  if (isMobile) {
    const isStrongMobile = /apple gpu|adreno.*(6|7|8)\d\d|mali-g(7|8|9)/i.test(name) && cores >= 6;
    if (isStrongMobile && dpr >= 2) return 'medium';
    return cores <= 4 ? 'low' : 'medium';
  }

  const isIntegratedOrModest = /intel|uhd|iris|hd graphics|mali|adreno|powervr/i.test(name);
  if (isIntegratedOrModest && !/iris\s*xe|arc/i.test(name)) {
    return 'medium';
  }

  return 'high';
}

export function createGLContext(canvas) {
  const attrs = {
    alpha: false,
    depth: false,
    stencil: false,
    antialias: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  };

  let gl = null;
  try {
    gl = canvas.getContext('webgl2', attrs);
  } catch {
    gl = null;
  }

  if (!gl) {
    return {
      gl: null,
      isWebGL2: false,
      tier: 'low',
      formats: null,
      supportsFloatFBO: false,
      linearFiltering: false,
      rendererName: 'Canvas2D',
      maxTextureSize: 2048,
    };
  }

  // Probe float & linear filtering extensions
  const extColorBufferFloat = gl.getExtension('EXT_color_buffer_float');
  const extColorBufferHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  const extHalfFloatLinear = gl.getExtension('OES_texture_half_float_linear');

  // Identify renderer string safely
  let rendererName = 'WebGL2';
  try {
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      rendererName = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || rendererName;
    } else {
      rendererName = gl.getParameter(gl.RENDERER) || rendererName;
    }
  } catch {
    rendererName = 'WebGL2';
  }

  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
  const tier = detectTier(gl, rendererName, maxTextureSize);

  const canTryFullFloat = Boolean(extColorBufferFloat);

  const rgbaCandidates = [];
  const rgCandidates = [];
  const rCandidates = [];

  // Prefer 16-bit half-float render targets: native LINEAR filtering in WebGL2 core,
  // half the memory bandwidth, full HDR headroom.
  // Only probe float formats when the matching WebGL2 extension is actually enabled
  // so restricted drivers / SwiftShader emit zero console warnings.
  if (extColorBufferFloat) {
    rgbaCandidates.push({ internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT });
    rgCandidates.push(
      { internalFormat: gl.RG16F, format: gl.RG, type: gl.HALF_FLOAT },
      { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT }
    );
    rCandidates.push(
      { internalFormat: gl.R16F, format: gl.RED, type: gl.HALF_FLOAT },
      { internalFormat: gl.RG16F, format: gl.RG, type: gl.HALF_FLOAT },
      { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT }
    );
  } else if (extColorBufferHalfFloat) {
    rgbaCandidates.push({ internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT });
    rgCandidates.push({ internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT });
    rCandidates.push({ internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT });
  }

  if (canTryFullFloat && extFloatLinear) {
    rgbaCandidates.push({ internalFormat: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT });
    rgCandidates.push({ internalFormat: gl.RG32F, format: gl.RG, type: gl.FLOAT });
    rCandidates.push({ internalFormat: gl.R32F, format: gl.RED, type: gl.FLOAT });
  }

  // Always add guaranteed WebGL2 RGBA8/RG8/R8 fallbacks
  rgbaCandidates.push({ internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE });
  rgCandidates.push(
    { internalFormat: gl.RG8, format: gl.RG, type: gl.UNSIGNED_BYTE },
    { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }
  );
  rCandidates.push(
    { internalFormat: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE },
    { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }
  );

  const rgba = pickSupportedFormat(gl, rgbaCandidates, gl.LINEAR);
  const rg = pickSupportedFormat(gl, rgCandidates, gl.LINEAR);
  const r = pickSupportedFormat(gl, rCandidates, gl.LINEAR);

  const isFloatType = (t) => t === gl.HALF_FLOAT || t === gl.FLOAT;
  const supportsFloatFBO = isFloatType(rgba.type) && isFloatType(rg.type) && isFloatType(r.type);

  let linearFiltering = true;
  if (rgba.type === gl.FLOAT || rg.type === gl.FLOAT || r.type === gl.FLOAT) {
    linearFiltering = Boolean(extFloatLinear);
  } else if (rgba.type === gl.HALF_FLOAT) {
    // WebGL2 core mandates LINEAR filtering for 16F textures; extHalfFloatLinear is an extra hint
    linearFiltering = Boolean(extHalfFloatLinear || true);
  }

  // Standard clean initial GL state
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.STENCIL_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  return {
    gl,
    isWebGL2: true,
    tier,
    formats: { rgba, rg, r },
    supportsFloatFBO,
    linearFiltering,
    rendererName,
    maxTextureSize,
  };
}

export function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to allocate WebGL shader object.');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const infoLog = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    const typeName = type === gl.VERTEX_SHADER ? 'VERTEX' : 'FRAGMENT';
    const numbered = source
      .split('\n')
      .map((line, idx) => `${String(idx + 1).padStart(3, ' ')} | ${line}`)
      .join('\n');
    gl.deleteShader(shader);
    throw new Error(`[WebGL2 ${typeName} Shader Error]\n${infoLog}\n--- Source ---\n${numbered}`);
  }
  return shader;
}

export function createProgram(gl, vertSrc, fragSrc) {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  let frag = null;
  try {
    frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  } catch (err) {
    gl.deleteShader(vert);
    throw err;
  }

  const program = gl.createProgram();
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);

  gl.detachShader(program, vert);
  gl.detachShader(program, frag);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const infoLog = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`[WebGL2 Program Link Error]\n${infoLog}`);
  }

  const uniforms = Object.create(null);
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (!info) continue;
    const loc = gl.getUniformLocation(program, info.name);
    uniforms[info.name] = loc;
    if (info.name.endsWith('[0]')) {
      const baseName = info.name.slice(0, -3);
      uniforms[baseName] = loc;
    }
  }

  return {
    program,
    uniforms,
    use() {
      gl.useProgram(program);
    },
    dispose() {
      gl.deleteProgram(program);
    },
  };
}

export function createFBO(gl, width, height, fmtObj, filter = gl.LINEAR) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const fmt = fmtObj || { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
  const texFilter = filter ?? gl.LINEAR;

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, texFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, texFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internalFormat, w, h, 0, fmt.format, fmt.type, null);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  return {
    fbo,
    texture,
    width: w,
    height: h,
    texelSizeX: 1.0 / w,
    texelSizeY: 1.0 / h,
    attach(slot) {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      return slot;
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(fbo);
    },
  };
}

export function createDoubleFBO(gl, width, height, fmtObj, filter = gl.LINEAR) {
  let fboA = createFBO(gl, width, height, fmtObj, filter);
  let fboB = createFBO(gl, width, height, fmtObj, filter);

  return {
    get read() {
      return fboA;
    },
    set read(v) {
      fboA = v;
    },
    get write() {
      return fboB;
    },
    set write(v) {
      fboB = v;
    },
    get width() {
      return fboA.width;
    },
    get height() {
      return fboA.height;
    },
    get texelSizeX() {
      return fboA.texelSizeX;
    },
    get texelSizeY() {
      return fboA.texelSizeY;
    },
    swap() {
      const tmp = fboA;
      fboA = fboB;
      fboB = tmp;
    },
    resize(newWidth, newHeight, copyFn) {
      const nw = Math.max(1, Math.floor(newWidth));
      const nh = Math.max(1, Math.floor(newHeight));
      if (nw === fboA.width && nh === fboA.height) return;

      const nextA = createFBO(gl, nw, nh, fmtObj, filter);
      const nextB = createFBO(gl, nw, nh, fmtObj, filter);

      if (typeof copyFn === 'function') {
        copyFn(fboA, nextA);
      }

      fboA.dispose();
      fboB.dispose();
      fboA = nextA;
      fboB = nextB;
    },
    dispose() {
      fboA.dispose();
      fboB.dispose();
    },
  };
}

export function createQuadRenderer(gl) {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  return {
    vao,
    blit(targetFBO = null, clear = false) {
      if (targetFBO == null) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO.fbo);
        gl.viewport(0, 0, targetFBO.width, targetFBO.height);
      }

      if (clear) {
        gl.clearColor(0, 0, 0, targetFBO == null ? 1 : 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }

      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
    },
    dispose() {
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
    },
  };
}

// ---------------------------------------------------------------------------
// Graceful Interactive Multi-Mode Canvas2D Fallback Renderer
// Matches MasterRenderer's public API 1:1 if WebGL2 is unavailable.
// ---------------------------------------------------------------------------

function rgbaCss(rgb, alpha) {
  return `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${alpha})`;
}

export class Canvas2DFallbackRenderer {
  constructor(canvas, store) {
    this.canvas = canvas;
    this.store = store;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.activeEngine = 'fluid';
    this.energy = 0.35;
    this.fps = 60;
    this.frameMs = 16.6;
    this._lastFrameTs = performance.now();
    this._lastState = null;
    this._lastTime = 0;

    // Interactive state across all 4 modes
    this.plumes = [];
    this.rdCells = [];
    this.particles = [];
    this.attractors = [];
    this.ripples = [];
    this.camYaw = 0.5;
    this.camPitch = 0.35;
    this.camDist = 3.2;

    this._mediaRecorder = null;
    this._recordChunks = [];

    this.resize();
    this.seedActiveEngine();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = rect.width || window.innerWidth || 1280;
    const cssH = rect.height || window.innerHeight || 720;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.width = Math.max(2, Math.floor(cssW * this.dpr));
    this.height = Math.max(2, Math.floor(cssH * this.dpr));
    if (this.canvas.width !== this.width || this.canvas.height !== this.height) {
      this.canvas.width = this.width;
      this.canvas.height = this.height;
    }
  }

  _pickColor(index, paletteId) {
    const stops = getPaletteColors(paletteId);
    return stops[1 + (Math.abs(Math.floor(index)) % 4)];
  }

  handlePointerInput(normX, normY, dx, dy, pointerId = 0, isDown = true) {
    const state = this._lastState || this.store?.getState?.();
    const engine = state?.engine || this.activeEngine;
    const paletteId = state?.palette || 'bioluminescent';
    const speed = Math.hypot(dx, dy);
    this.energy = Math.min(1, this.energy + speed * 4.5 + 0.04);

    if (engine === 'raymarch') {
      if (isDown) {
        this.camYaw += dx * 4.2;
        this.camPitch = Math.max(-1.3, Math.min(1.3, this.camPitch + dy * 3.5));
      }
      return;
    }

    const col = this._pickColor(pointerId + this._lastTime * 1.5, paletteId);
    if (engine === 'fluid') {
      this.plumes.push({
        x: normX,
        y: normY,
        vx: dx * 2.8 + (Math.random() - 0.5) * 0.015,
        vy: dy * 2.8 + (Math.random() - 0.5) * 0.015,
        r: 0.06 + Math.min(0.12, speed * 1.6),
        life: 1.0,
        color: col,
      });
      if (this.plumes.length > 140) this.plumes.shift();
    } else if (engine === 'rd') {
      this.rdCells.push({
        x: normX,
        y: normY,
        r: 0.015,
        maxR: 0.16 + Math.random() * 0.14,
        phase: Math.random() * Math.PI * 2,
        life: 1.0,
        color: col,
      });
      if (this.rdCells.length > 90) this.rdCells.shift();
    } else if (engine === 'particles') {
      for (let i = 0; i < 6; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.05 + Math.random() * 0.25;
        this.particles.push({
          x: normX,
          y: normY,
          vx: dx * 3 + Math.cos(ang) * spd,
          vy: dy * 3 + Math.sin(ang) * spd,
          hueIdx: (pointerId + i) % 4,
        });
      }
      if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
    }
  }

  handleZoom(delta) {
    this.camDist = Math.max(1.5, Math.min(6.5, this.camDist + delta * 0.002));
  }

  handleDoubleTap(normX, normY) {
    const state = this._lastState || this.store?.getState?.();
    const engine = state?.engine || this.activeEngine;
    if (engine === 'raymarch') {
      this.resetCamera();
    } else if (engine === 'particles') {
      this.attractors.push({
        x: normX,
        y: normY,
        strength: state?.sim?.particleAttractorMode === 'repel' ? -1.0 : 1.0,
      });
      if (this.attractors.length > 8) this.attractors.shift();
    }
    this.triggerBeatImpulse({ trackIndex: 0, intensity: 1.2, normX, normY });
  }

  triggerBeatImpulse({ trackIndex = 0, intensity = 0.85, normX, normY } = {}) {
    const x = normX ?? 0.5 + Math.cos(this._lastTime * 1.7 + trackIndex * 1.5) * 0.22;
    const y = normY ?? 0.5 + Math.sin(this._lastTime * 1.3 + trackIndex * 2.1) * 0.22;
    const paletteId = this._lastState?.palette || 'bioluminescent';
    const col = this._pickColor(trackIndex + this._lastTime, paletteId);
    this.energy = Math.min(1, this.energy + intensity * 0.35);
    this.ripples.push({ x, y, r: 0.01, maxR: 0.22 + intensity * 0.25, life: 1.0, color: col });
    if (this.ripples.length > 24) this.ripples.shift();

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + this._lastTime;
      this.plumes.push({
        x,
        y,
        vx: Math.cos(ang) * 0.14 * intensity,
        vy: Math.sin(ang) * 0.14 * intensity,
        r: 0.075,
        life: 0.95,
        color: this._pickColor(trackIndex + i, paletteId),
      });
    }
    if (this.plumes.length > 140) this.plumes.splice(0, this.plumes.length - 140);
  }

  clearActiveEngine() {
    this.plumes = [];
    this.rdCells = [];
    this.ripples = [];
    if (this.activeEngine === 'particles') {
      this.particles = [];
    } else if (this.activeEngine === 'raymarch') {
      this.resetCamera();
    }
    if (this.ctx) {
      this.ctx.fillStyle = '#05070e';
      this.ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  seedActiveEngine() {
    const paletteId = this._lastState?.palette || 'bioluminescent';
    this.plumes = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      this.plumes.push({
        x: 0.5 + Math.cos(a) * 0.22,
        y: 0.5 + Math.sin(a) * 0.22,
        vx: -Math.sin(a) * 0.09,
        vy: Math.cos(a) * 0.09,
        r: 0.11 + (i % 3) * 0.03,
        life: 1.0,
        color: this._pickColor(i, paletteId),
      });
    }

    this.rdCells = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      this.rdCells.push({
        x: 0.5 + Math.cos(a) * (0.1 + (i % 3) * 0.09),
        y: 0.5 + Math.sin(a) * (0.1 + (i % 3) * 0.09),
        r: 0.04 + (i % 4) * 0.03,
        maxR: 0.22,
        phase: a,
        life: 1.0,
        color: this._pickColor(i, paletteId),
      });
    }

    this.attractors = [
      { x: 0.38, y: 0.48, strength: 1.0 },
      { x: 0.62, y: 0.52, strength: 1.0 },
    ];
    this.particles = [];
    for (let i = 0; i < 520; i++) {
      const arm = i % 2;
      const t = (i / 520) * Math.PI * 4 + arm * Math.PI;
      const dist = 0.04 + (i / 520) * 0.36;
      const x = 0.5 + Math.cos(t) * dist;
      const y = 0.5 + Math.sin(t) * dist;
      this.particles.push({
        x,
        y,
        vx: -Math.sin(t) * 0.22,
        vy: Math.cos(t) * 0.22,
        hueIdx: i % 4,
      });
    }
  }

  addRandomAttractor() {
    this.attractors.push({
      x: 0.22 + Math.random() * 0.56,
      y: 0.22 + Math.random() * 0.56,
      strength: 1.0,
    });
    if (this.attractors.length > 8) this.attractors.shift();
  }

  clearAttractors() {
    this.attractors = [];
  }

  resetCamera() {
    this.camYaw = 0.5;
    this.camPitch = 0.35;
    this.camDist = 3.2;
  }

  renderFrame(dt, time, state, modValues = {}) {
    const now = performance.now();
    const frameDelta = Math.max(1, now - this._lastFrameTs);
    this._lastFrameTs = now;
    this.frameMs = this.frameMs * 0.9 + frameDelta * 0.1;
    this.fps = this.fps * 0.9 + (1000 / frameDelta) * 0.1;

    const safeDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    this._lastState = state;
    this._lastTime = time;
    const engine = state?.engine || 'fluid';
    this.activeEngine = engine;
    const stops = getPaletteColors(state?.palette);

    const ctx = this.ctx;
    if (ctx) {
      const w = this.width;
      const h = this.height;
      const minDim = Math.min(w, h);

      // Trail / background persistence
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = rgbaCss(stops[0], engine === 'raymarch' ? 0.28 : 0.11);
      ctx.fillRect(0, 0, w, h);

      if (!state?.paused) {
        this.energy = Math.max(0.12, this.energy * Math.pow(0.4, safeDt));
        this._stepAndDraw(ctx, w, h, minDim, safeDt, time, engine, stops, modValues);
      }
    }

    return {
      simEnergy: this.energy,
      fps: Math.round(this.fps),
      frameMs: Number(this.frameMs.toFixed(1)),
      engineStats: { label: `${engine.toUpperCase()} 2D`, resolution: `${this.width}x${this.height}` },
      backend: 'Canvas2D',
      tier: 'low',
    };
  }

  _stepAndDraw(ctx, w, h, minDim, dt, time, engine, stops, modValues) {
    ctx.globalCompositeOperation = 'lighter';

    if (engine === 'fluid') {
      if (this.plumes.length < 14) {
        const ang = time * 0.9;
        this.plumes.push({
          x: 0.5 + Math.cos(ang) * 0.2,
          y: 0.5 + Math.sin(ang * 1.3) * 0.18,
          vx: -Math.sin(ang) * 0.12,
          vy: Math.cos(ang) * 0.12,
          r: 0.1,
          life: 1.0,
          color: stops[1 + (Math.floor(time * 2) % 4)],
        });
      }
      for (let i = this.plumes.length - 1; i >= 0; i--) {
        const p = this.plumes[i];
        const curl = (modValues.fluidCurl ?? 32) * 0.04;
        const ax = Math.sin(p.y * 8 + time) * curl * 0.04;
        const ay = Math.cos(p.x * 8 - time) * curl * 0.04;
        p.vx = (p.vx + ax * dt) * 0.985;
        p.vy = (p.vy + ay * dt) * 0.985;
        p.x = (p.x + p.vx * dt + 1) % 1;
        p.y = (p.y + p.vy * dt + 1) % 1;
        p.life -= dt * 0.22;
        if (p.life <= 0) {
          this.plumes.splice(i, 1);
          continue;
        }
        const px = p.x * w;
        const py = p.y * h;
        const rad = p.r * minDim * (0.6 + p.life * 0.6);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, rad);
        grad.addColorStop(0, rgbaCss(p.color, 0.24 * p.life));
        grad.addColorStop(0.55, rgbaCss(stops[2], 0.09 * p.life));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (engine === 'rd') {
      for (let i = this.rdCells.length - 1; i >= 0; i--) {
        const c = this.rdCells[i];
        c.r += dt * 0.045;
        c.life -= dt * 0.08;
        if (c.r > c.maxR) c.r = 0.025;
        if (c.life <= 0) {
          c.life = 1.0;
          c.r = 0.02;
        }
        const px = c.x * w;
        const py = c.y * h;
        const rad = c.r * minDim;
        ctx.strokeStyle = rgbaCss(c.color, 0.35 * c.life);
        ctx.lineWidth = Math.max(2, minDim * 0.006);
        ctx.beginPath();
        for (let s = 0; s <= 40; s++) {
          const a = (s / 40) * Math.PI * 2;
          const wobble = 1 + 0.18 * Math.sin(a * 6 + time * 2 + c.phase);
          const rx = px + Math.cos(a) * rad * wobble;
          const ry = py + Math.sin(a) * rad * wobble;
          if (s === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.stroke();
      }
    } else if (engine === 'particles') {
      const grav = (modValues.particleGravity ?? 1.15) * 0.05;
      const swirl = (modValues.particleSwirl ?? 0.45) * 0.14;
      for (const p of this.particles) {
        for (const a of this.attractors) {
          const dx = a.x - p.x;
          const dy = a.y - p.y;
          const d2 = dx * dx + dy * dy + 0.008;
          const invD = 1 / Math.sqrt(d2);
          p.vx += (dx * grav * a.strength - dy * swirl) * invD * dt;
          p.vy += (dy * grav * a.strength + dx * swirl) * invD * dt;
        }
        p.vx *= 0.992;
        p.vy *= 0.992;
        p.x = (p.x + p.vx * dt + 1) % 1;
        p.y = (p.y + p.vy * dt + 1) % 1;
        const col = stops[1 + p.hueIdx];
        ctx.fillStyle = rgbaCss(col, 0.72);
        ctx.fillRect(p.x * w, p.y * h, 2.2 * this.dpr, 2.2 * this.dpr);
      }
      for (const a of this.attractors) {
        ctx.strokeStyle = rgbaCss(stops[4], 0.45);
        ctx.lineWidth = 1.5 * this.dpr;
        ctx.beginPath();
        ctx.arc(a.x * w, a.y * h, 14 * this.dpr, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (engine === 'raymarch') {
      this.camYaw += dt * 0.35;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const scale = minDim * (0.95 / this.camDist);
      const cosY = Math.cos(this.camYaw);
      const sinY = Math.sin(this.camYaw);
      const cosP = Math.cos(this.camPitch);
      const sinP = Math.sin(this.camPitch);
      const morph = modValues.rmMorph ?? 0.5;

      for (let ring = 0; ring < 3; ring++) {
        ctx.strokeStyle = rgbaCss(stops[2 + (ring % 3)], 0.55);
        ctx.lineWidth = (2.2 - ring * 0.4) * this.dpr;
        ctx.beginPath();
        const steps = 160;
        for (let i = 0; i <= steps; i++) {
          const t = (i / steps) * Math.PI * 2;
          const p = 3 + ring;
          const q = 5 + Math.round(morph * 3);
          const r = 1.0 + 0.42 * Math.cos(q * t + time * (0.8 + ring * 0.2));
          let x = r * Math.cos(p * t);
          let y = r * Math.sin(p * t);
          let z = 0.5 * Math.sin(q * t + time);

          // Rotate Y then X
          const rx = x * cosY - z * sinY;
          const rz = x * sinY + z * cosY;
          const ry = y * cosP - rz * sinP;
          const fz = y * sinP + rz * cosP + this.camDist;
          const proj = scale / Math.max(0.5, fz);
          const sx = cx + rx * proj;
          const sy = cy + ry * proj;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
    }

    // Shared beat shockwave ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.r += dt * 0.45;
      rp.life -= dt * 1.4;
      if (rp.life <= 0) {
        this.ripples.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = rgbaCss(rp.color, 0.5 * rp.life);
      ctx.lineWidth = 2.5 * this.dpr;
      ctx.beginPath();
      ctx.arc(rp.x * w, rp.y * h, rp.r * minDim, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  captureSnapshot() {
    try {
      const dataUrl = this.canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `aether-snapshot-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return dataUrl;
    } catch {
      return null;
    }
  }

  toggleRecording(onStateChange) {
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
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(
        (m) => MediaRecorder.isTypeSupported(m)
      );
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      this._recordChunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this._recordChunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(this._recordChunks, { type: mime || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `aether-capture-${Date.now()}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        this._mediaRecorder = null;
        onStateChange?.(false);
      };
      recorder.start();
      this._mediaRecorder = recorder;
      onStateChange?.(true);
      return true;
    } catch {
      onStateChange?.(false);
      return false;
    }
  }

  dispose() {
    if (this._mediaRecorder && this._mediaRecorder.state === 'recording') {
      this._mediaRecorder.stop();
    }
    this.plumes = [];
    this.rdCells = [];
    this.particles = [];
    this.ripples = [];
  }
}
