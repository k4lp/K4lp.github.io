import {
  FULLSCREEN_VERT,
  createProgram,
  createFBO,
  createDoubleFBO,
  createQuadRenderer,
  getPaletteColors,
  getPaletteFlatArray
} from './webgl-utils.js';

// Classic Pearson / Gray-Scott morphogenesis presets exposed for UI XY phase explorer.
export const RD_PRESETS = {
  coral: { name: 'Coral', f: 0.037, k: 0.060 },
  mitosis: { name: 'Mitosis', f: 0.028, k: 0.062 },
  maze: { name: 'Labyrinth', f: 0.029, k: 0.057 },
  solitons: { name: 'Solitons', f: 0.030, k: 0.062 },
  fingerprints: { name: 'Waves', f: 0.055, k: 0.062 },
  chaos: { name: 'Turbulence', f: 0.026, k: 0.051 }
};

// Builds common GLSL ES 3.00 header for Gray-Scott reaction-diffusion.
// When float FBOs are unavailable, packs U and V at full 16-bit fixed-point precision
// into RGBA8 (R,G = U; B,A = V) so reaction updates never stall due to 8-bit quantization.
function buildRdGlslHeader(usePack16, useManualDisplayFilter) {
  const lines = [
    '#version 300 es',
    'precision highp float;',
    'precision highp sampler2D;'
  ];

  if (usePack16) {
    lines.push('#define USE_PACK16 1');
  } else {
    lines.push('#define USE_PACK16 0');
  }

  if (useManualDisplayFilter) {
    lines.push('#define MANUAL_DISPLAY_FILTER 1');
  } else {
    lines.push('#define MANUAL_DISPLAY_FILTER 0');
  }

  lines.push(`
vec2 pack16(float v) {
  float c = floor(clamp(v, 0.0, 1.0) * 65535.0 + 0.5);
  float hi = floor(c / 256.0);
  float lo = c - hi * 256.0;
  return vec2(hi, lo) / 255.0;
}

float unpack16(vec2 hl) {
  vec2 b = floor(hl * 255.0 + 0.5);
  return (b.x * 256.0 + b.y) / 65535.0;
}

vec4 encodeUV(vec2 uvChem) {
#if USE_PACK16
  return vec4(pack16(uvChem.x), pack16(uvChem.y));
#else
  return vec4(clamp(uvChem, 0.0, 1.0), 0.0, 1.0);
#endif
}

vec2 decodeUV(vec4 raw) {
#if USE_PACK16
  return vec2(unpack16(raw.xy), unpack16(raw.zw));
#else
  return raw.xy;
#endif
}

// Seamless toroidal read at exact texel coordinates.
vec2 readChem(sampler2D sam, vec2 uv) {
  return decodeUV(texture(sam, fract(uv)));
}

// Smooth bilinear chemical read for rendering and resizing (works identically with 16-bit RGBA8 packing).
vec2 readChemSmooth(sampler2D sam, vec2 uv, vec2 texelSize) {
#if USE_PACK16 || MANUAL_DISPLAY_FILTER
  vec2 wrapped = fract(uv);
  vec2 st = wrapped / texelSize - 0.5;
  vec2 iuv = floor(st);
  vec2 fuv = fract(st);
  vec2 a = decodeUV(texture(sam, fract((iuv + vec2(0.5, 0.5)) * texelSize)));
  vec2 b = decodeUV(texture(sam, fract((iuv + vec2(1.5, 0.5)) * texelSize)));
  vec2 c = decodeUV(texture(sam, fract((iuv + vec2(0.5, 1.5)) * texelSize)));
  vec2 d = decodeUV(texture(sam, fract((iuv + vec2(1.5, 1.5)) * texelSize)));
  return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
#else
  return decodeUV(texture(sam, fract(uv)));
#endif
}
`);

  return lines.join('\n');
}

const GLSL_PALETTE_HELPER = `
uniform vec3 uPalette[5];

vec3 samplePalette(float t) {
  float x = clamp(t, 0.0, 1.0) * 4.0;
  int idx = int(floor(x));
  float f = fract(x);
  if (idx <= 0) {
    return mix(uPalette[0], uPalette[1], f);
  }
  if (idx == 1) {
    return mix(uPalette[1], uPalette[2], f);
  }
  if (idx == 2) {
    return mix(uPalette[2], uPalette[3], f);
  }
  if (idx == 3) {
    return mix(uPalette[3], uPalette[4], f);
  }
  return uPalette[4];
}
`;

// Builds all Gray-Scott Reaction-Diffusion GLSL shaders.
function buildRdShaders(usePack16, useManualDisplayFilter) {
  const header = buildRdGlslHeader(usePack16, useManualDisplayFilter);

  const copyFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uTexelSize;

void main() {
  vec2 chem = readChemSmooth(uState, vUv, uTexelSize);
  fragColor = encodeUV(chem);
}
`;

  const clearFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

void main() {
  fragColor = encodeUV(vec2(1.0, 0.0));
}
`;

  // Rich geometric ring, spiral, and cellular node seeder so Frame 1 immediately
  // develops lush coral/labyrinth morphogenesis across the entire canvas.
  const seedFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform float uAspect;
uniform float uSeedPhase;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 p = vUv - 0.5;
  p.x *= uAspect;
  float r = length(p);
  float angle = atan(p.y, p.x);

  float vSeed = 0.0;
  float fitScale = min(1.0, uAspect * 1.35);

  // Central delicate double-ring flower with harmonic petals (multiply instead of pow to avoid NaN on negative base).
  float petal1 = (0.14 + 0.028 * sin(angle * 6.0 + uSeedPhase)) * fitScale;
  float d1 = (r - petal1) / 0.012;
  float ring1 = exp(-(d1 * d1));
  vSeed = max(vSeed, ring1);

  float petal2 = (0.28 + 0.034 * cos(angle * 8.0 - uSeedPhase * 1.3)) * fitScale;
  float d2 = (r - petal2) / 0.011;
  float ring2 = exp(-(d2 * d2));
  vSeed = max(vSeed, ring2 * 0.92);

  // Dual logarithmic spiral tendrils radiating outward.
  float spiralPhase = sin(r * 46.0 - angle * 3.0 + uSeedPhase * 2.0);
  float spiralBand = smoothstep(0.84, 0.98, spiralPhase)
    * smoothstep(0.05 * fitScale, 0.16 * fitScale, r)
    * (1.0 - smoothstep(0.32 * fitScale, 0.48 * fitScale, r));
  vSeed = max(vSeed, spiralBand * 0.88);

  // Orbiting satellite micro-rings for balanced wide-screen and portrait coverage.
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float a = fi * 1.0471975 + uSeedPhase * 0.45;
    vec2 center = vec2(cos(a) * 0.36 * min(uAspect, 1.45), sin(a) * 0.28);
    float d = length(p - center);
    float dr = (d - 0.055 * fitScale) / 0.010;
    float dc = d / 0.014;
    float satRing = exp(-(dr * dr));
    float satCore = exp(-(dc * dc));
    vSeed = max(vSeed, max(satRing, satCore) * 0.9);
  }

  // Organic micro-noise breaks radial symmetry so coral tips bifurcate naturally.
  float n = hash21(floor(vUv * 180.0) + uSeedPhase);
  float seedMask = smoothstep(0.28, 0.65, vSeed) * (0.72 + 0.28 * n);

  float u = clamp(1.0 - seedMask * 0.55, 0.0, 1.0);
  float v = clamp(seedMask * 0.42, 0.0, 1.0);
  fragColor = encodeUV(vec2(u, v));
}
`;

  // Interactive brush & beat-pulse chemical injector.
  // uMode: 0 = organic brush splat (chemical V + micro ripples), 1 = rhythmic flower growth ring, 2 = erase V.
  const brushFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uPoint;
uniform float uRadius;
uniform float uAspect;
uniform float uIntensity;
uniform float uTime;
uniform int uMode;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  vec2 chem = readChem(uState, vUv);

  // Shortest toroidal offset so brush works seamlessly across wrapped borders.
  vec2 d = vUv - uPoint;
  d -= round(d);
  d.x *= uAspect;

  float dist = length(d);
  float angle = atan(d.y, d.x);
  float safeRad = max(uRadius, 0.004);

  if (uMode == 2) {
    float eraseMask = 1.0 - smoothstep(safeRad * 0.5, safeRad, dist);
    vec2 nextChem = mix(chem, vec2(1.0, 0.0), eraseMask);
    fragColor = encodeUV(nextChem);
    return;
  }

  if (uMode == 1) {
    float waveMod = 1.0 + 0.14 * sin(angle * 7.0 + uTime * 3.0);
    float targetR = safeRad * 0.78 * waveMod;
    float bandW = max(safeRad * 0.18, 0.005);
    float ringDiff = (dist - targetR) / bandW;
    float ring = exp(-(ringDiff * ringDiff));
    float noise = 0.78 + 0.22 * hash21(floor(vUv * 240.0) + uTime);
    float amount = clamp(ring * uIntensity * noise, 0.0, 1.0);
    float nextU = mix(chem.x, 0.48, amount * 0.85);
    float nextV = max(chem.y, amount * 0.44);
    fragColor = encodeUV(vec2(nextU, nextV));
    return;
  }

  // Interactive organic brush: textured ripple core so drags birth intricate tendrils immediately.
  float core = 1.0 - smoothstep(safeRad * 0.25, safeRad, dist);
  float ripple = 0.65 + 0.35 * sin(dist / (safeRad * 0.22) * 3.14159 - uTime * 6.0);
  float grain = 0.75 + 0.25 * hash21(floor(vUv * 260.0) + uTime * 11.0);
  float deposit = clamp(core * ripple * grain * uIntensity, 0.0, 1.0);

  float nextU = mix(chem.x, 0.46, deposit * 0.82);
  float nextV = max(chem.y, deposit * 0.42);
  fragColor = encodeUV(vec2(nextU, nextV));
}
`;

  // Gray-Scott PDE step with 9-point isotropic Laplacian stencil and subtle living spatial variation.
  const stepFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uTexelSize;
uniform float uFeed;
uniform float uKill;
uniform float uTime;

void main() {
  vec2 c  = readChem(uState, vUv);
  vec2 n  = readChem(uState, vUv + vec2(0.0, uTexelSize.y));
  vec2 s  = readChem(uState, vUv - vec2(0.0, uTexelSize.y));
  vec2 e  = readChem(uState, vUv + vec2(uTexelSize.x, 0.0));
  vec2 w  = readChem(uState, vUv - vec2(uTexelSize.x, 0.0));
  vec2 ne = readChem(uState, vUv + vec2(uTexelSize.x, uTexelSize.y));
  vec2 nw = readChem(uState, vUv + vec2(-uTexelSize.x, uTexelSize.y));
  vec2 se = readChem(uState, vUv + vec2(uTexelSize.x, -uTexelSize.y));
  vec2 sw = readChem(uState, vUv + vec2(-uTexelSize.x, -uTexelSize.y));

  // Isotropic 9-point Laplacian stencil (eliminates grid-axis bias).
  vec2 lap = -c
    + 0.20 * (n + s + e + w)
    + 0.05 * (ne + nw + se + sw);

  // Subtle living spatial gradient gives organic variation without leaving the selected phase regime.
  float spatialWave = sin(vUv.x * 6.2831853 + uTime * 0.14) * cos(vUv.y * 6.2831853 - uTime * 0.11);
  float f = clamp(uFeed + spatialWave * 0.0011, 0.008, 0.095);
  float k = clamp(uKill - spatialWave * 0.0007, 0.032, 0.078);

  float u = c.x;
  float v = c.y;
  float uvv = u * v * v;

  // Classic Pearson / Karl Sims diffusion ratio Du = 1.0, Dv = 0.5 with stable dt = 0.96.
  const float Du = 1.0;
  const float Dv = 0.5;
  const float dt = 0.96;

  float nextU = u + (Du * lap.x - uvv + f * (1.0 - u)) * dt;
  float nextV = v + (Dv * lap.y + uvv - (f + k) * v) * dt;

  fragColor = encodeUV(clamp(vec2(nextU, nextV), 0.0, 1.0));
}
`;

  // 3D Relief Bump-Shaded Bioluminescent Porcelain / Liquid Coral Renderer + 4 Debug Passes.
  const displayFrag = `${header}
${GLSL_PALETTE_HELPER}

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uState;
uniform vec2 uTexelSize;
uniform float uRelief;
uniform float uScale;
uniform float uTime;
uniform int uDebugMode;

void main() {
  float safeScale = clamp(uScale, 0.5, 2.0);
  vec2 uv = fract((vUv - 0.5) / safeScale + 0.5);

  // 3x3 Sobel neighborhood for smooth, noise-free 3D relief normals and curvature.
  vec2 c  = readChemSmooth(uState, uv, uTexelSize);
  float vC = c.y;
  float vN  = readChemSmooth(uState, uv + vec2(0.0, uTexelSize.y), uTexelSize).y;
  float vS  = readChemSmooth(uState, uv - vec2(0.0, uTexelSize.y), uTexelSize).y;
  float vE  = readChemSmooth(uState, uv + vec2(uTexelSize.x, 0.0), uTexelSize).y;
  float vW  = readChemSmooth(uState, uv - vec2(uTexelSize.x, 0.0), uTexelSize).y;
  float vNE = readChemSmooth(uState, uv + vec2(uTexelSize.x, uTexelSize.y), uTexelSize).y;
  float vNW = readChemSmooth(uState, uv + vec2(-uTexelSize.x, uTexelSize.y), uTexelSize).y;
  float vSE = readChemSmooth(uState, uv + vec2(uTexelSize.x, -uTexelSize.y), uTexelSize).y;
  float vSW = readChemSmooth(uState, uv + vec2(-uTexelSize.x, -uTexelSize.y), uTexelSize).y;

  float gx = (vNE + 2.0 * vE + vSE) - (vNW + 2.0 * vW + vSW);
  float gy = (vNW + 2.0 * vN + vNE) - (vSW + 2.0 * vS + vSE);
  float lapV = -vC + 0.20 * (vN + vS + vE + vW) + 0.05 * (vNE + vNW + vSE + vSW);

  float bumpScale = 6.5 + uRelief * 15.5;
  vec3 normal = normalize(vec3(-gx * bumpScale, -gy * bumpScale, 1.0));

  // Debug Pass 1: Raw chemical U (cyan) and V (crimson/magenta) concentrations + active reaction frontier.
  if (uDebugMode == 1) {
    float uNorm = clamp(c.x, 0.0, 1.0);
    float vNorm = clamp(vC * 2.4, 0.0, 1.0);
    float reaction = clamp(c.x * vC * vC * 22.0, 0.0, 1.0);
    vec3 col = vec3(0.02, 0.16, 0.28) * uNorm;
    col += vec3(0.98, 0.14, 0.42) * vNorm;
    col += vec3(1.0, 0.88, 0.25) * reaction;
    fragColor = vec4(col, 1.0);
    return;
  }

  // Debug Pass 2: High-precision tangent-space bump normal map.
  if (uDebugMode == 2) {
    vec3 nCol = normal * 0.5 + 0.5;
    float edgeMask = smoothstep(0.02, 0.26, vC);
    vec3 col = mix(nCol * 0.35, nCol, 0.45 + 0.55 * edgeMask);
    fragColor = vec4(col, 1.0);
    return;
  }

  // Debug Pass 3: Laplacian curvature contour edges & iso-concentration topography.
  if (uDebugMode == 3) {
    float lapEdge = clamp(abs(lapV) * 28.0, 0.0, 1.0);
    float iso = 1.0 - smoothstep(0.0, 0.12, abs(fract(vC * 16.0) - 0.5));
    float gradMag = clamp(length(vec2(gx, gy)) * 6.5, 0.0, 1.0);
    vec3 col = uPalette[0] * 0.15
      + uPalette[2] * iso * 0.38 * smoothstep(0.03, 0.12, vC)
      + uPalette[3] * gradMag * 0.72
      + uPalette[4] * lapEdge * 1.15;
    fragColor = vec4(col, 1.0);
    return;
  }

  // Beauty Pass (0): Bioluminescent porcelain / liquid coral 3D relief shading.
  float height = smoothstep(0.04, 0.38, vC);
  float ridgeEdge = smoothstep(0.05, 0.24, vC) * (1.0 - smoothstep(0.24, 0.44, vC));
  float slopeMag = clamp(length(vec2(gx, gy)) * 4.5, 0.0, 1.0);

  // Dual key + rim lights with gentle slow orbital shimmer.
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 keyLight = normalize(vec3(0.55 * cos(uTime * 0.22) + 0.25, 0.55 * sin(uTime * 0.22) + 0.38, 0.85));
  vec3 rimLight = normalize(vec3(-0.72, -0.45, 0.52));

  vec3 halfKey = normalize(keyLight + viewDir);
  vec3 halfRim = normalize(rimLight + viewDir);

  float diffKey = max(dot(normal, keyLight), 0.0);
  float diffRim = max(dot(normal, rimLight), 0.0);
  float specKey = pow(max(dot(normal, halfKey), 0.0001), 46.0);
  float specBroad = pow(max(dot(normal, halfKey), 0.0001), 12.0);
  float specRim = pow(max(dot(normal, halfRim), 0.0001), 24.0);
  float fresnel = pow(clamp(1.0 - max(normal.z, 0.0), 0.0001, 1.0), 2.4);

  // Deep obsidian substrate with subtle crevice ambient occlusion near raised walls.
  float ao = 1.0 - smoothstep(0.01, 0.12, vC) * 0.45 + height * 0.45;
  vec3 substrate = (uPalette[0] * 0.26 + vec3(0.012, 0.015, 0.024)) * ao;

  // Map coral height + Fresnel iridescence through the active 5-stop palette.
  float palT = clamp(0.16 + height * 0.78 + fresnel * 0.22 - lapV * 1.4, 0.0, 1.0);
  vec3 coralAlbedo = samplePalette(palT);

  // Subsurface scattering along steep bioluminescent wall slopes.
  vec3 sssGlow = mix(uPalette[2], uPalette[3], 0.55) * (ridgeEdge * 0.55 + slopeMag * 0.35);

  vec3 surface = coralAlbedo * (0.36 + 0.72 * diffKey + 0.26 * diffRim) + sssGlow;

  // Metallic Fresnel iridescence + crisp ceramic specular highlights.
  vec3 iridColor = samplePalette(fract(0.58 + fresnel * 0.48 + height * 0.25));
  float reliefFactor = clamp(uRelief, 0.0, 1.8);
  surface += mix(vec3(1.0), uPalette[4], 0.35) * (specKey * 1.35 + specBroad * 0.28) * reliefFactor;
  surface += mix(uPalette[3], uPalette[4], 0.5) * specRim * 0.62 * reliefFactor;
  surface += iridColor * fresnel * (0.32 + 0.58 * reliefFactor);

  // Subtle incandescent crest highlight on raised coral ridges for clean bloom pickup.
  float crest = smoothstep(0.24, 0.42, vC) * max(-lapV * 9.0, 0.0);
  surface += uPalette[4] * clamp(crest, 0.0, 1.0) * 0.45;

  float blendMask = smoothstep(0.035, 0.14, vC);
  vec3 finalCol = mix(substrate, surface, blendMask);

  // Add subtle substrate specular shimmer even in shallow reaction ripples.
  finalCol += uPalette[2] * specRim * 0.12 * (1.0 - blendMask) * reliefFactor;

  fragColor = vec4(max(finalCol, vec3(0.0)), 1.0);
}
`;

  return {
    copyFrag,
    clearFrag,
    seedFrag,
    brushFrag,
    stepFrag,
    displayFrag
  };
}

function resolveUniform(gl, prog, name) {
  if (prog.uniforms && prog.uniforms[name] !== undefined && prog.uniforms[name] !== null) {
    return prog.uniforms[name];
  }
  const arrayKey = name + '[0]';
  if (prog.uniforms && prog.uniforms[arrayKey] !== undefined && prog.uniforms[arrayKey] !== null) {
    return prog.uniforms[arrayKey];
  }
  return gl.getUniformLocation(prog.program, name);
}

function resolvePaletteData(paletteColors, paletteId, scratchFloatArray) {
  if (paletteColors instanceof Float32Array && paletteColors.length >= 15) {
    return paletteColors;
  }
  if (Array.isArray(paletteColors) && paletteColors.length >= 5 && Array.isArray(paletteColors[0])) {
    for (let i = 0; i < 5; i++) {
      const stop = paletteColors[i];
      const base = i * 3;
      scratchFloatArray[base] = stop[0];
      scratchFloatArray[base + 1] = stop[1];
      scratchFloatArray[base + 2] = stop[2];
    }
    return scratchFloatArray;
  }
  return getPaletteFlatArray(paletteId || 'bioluminescent');
}

function debugPassToInt(debugPass) {
  if (debugPass === 'field') {
    return 1;
  }
  if (debugPass === 'normals') {
    return 2;
  }
  if (debugPass === 'raw') {
    return 3;
  }
  return 0;
}

function computeAspectResolution(baseRes, viewportWidth, viewportHeight, maxTexSize) {
  const safeW = Math.max(viewportWidth || 1280, 1);
  const safeH = Math.max(viewportHeight || 720, 1);
  let aspect = safeW / safeH;
  if (aspect < 1.0) {
    aspect = 1.0 / aspect;
  }
  const clampedAspect = Math.min(aspect, 2.2);
  const shortSide = Math.round(baseRes);
  const longSide = Math.round(baseRes * clampedAspect);
  const cap = Math.min(maxTexSize || 2048, 2048);

  if (safeW >= safeH) {
    return {
      width: Math.max(64, Math.min(longSide, cap)),
      height: Math.max(64, Math.min(shortSide, cap))
    };
  }
  return {
    width: Math.max(64, Math.min(shortSide, cap)),
    height: Math.max(64, Math.min(longSide, cap))
  };
}

/**
 * Real-time GPU Gray-Scott Reaction-Diffusion PDE Solver with
 * 9-point isotropic Laplacian, 16-bit RGBA8 fallback packing, and
 * 3D relief bump-shaded bioluminescent porcelain rendering.
 */
export class ReactionDiffusionEngine {
  constructor(glCtx) {
    this.glCtx = glCtx;
    this.gl = glCtx.gl;
    this.tier = glCtx.tier || 'medium';
    this.supportsFloatFBO = Boolean(glCtx.supportsFloatFBO);
    this.linearFiltering = Boolean(glCtx.linearFiltering);
    this.maxTextureSize = glCtx.maxTextureSize || 2048;

    // Pack U/V into 16-bit fixed-point channels on RGBA8 GPUs so PDE evolution never quantizes.
    this.usePack16 = !this.supportsFloatFBO;
    const useManualDisplayFilter = !this.linearFiltering;

    this.quad = createQuadRenderer(this.gl);

    const sources = buildRdShaders(this.usePack16, useManualDisplayFilter);
    this.programs = {
      copy: createProgram(this.gl, FULLSCREEN_VERT, sources.copyFrag),
      clear: createProgram(this.gl, FULLSCREEN_VERT, sources.clearFrag),
      seed: createProgram(this.gl, FULLSCREEN_VERT, sources.seedFrag),
      brush: createProgram(this.gl, FULLSCREEN_VERT, sources.brushFrag),
      step: createProgram(this.gl, FULLSCREEN_VERT, sources.stepFrag),
      display: createProgram(this.gl, FULLSCREEN_VERT, sources.displayFrag)
    };

    this.paletteUniformLoc = resolveUniform(this.gl, this.programs.display, 'uPalette');
    this._paletteScratch = new Float32Array(15);

    this.viewportWidth = Math.max(this.gl.drawingBufferWidth || 1280, 1);
    this.viewportHeight = Math.max(this.gl.drawingBufferHeight || 720, 1);
    this.aspect = this.viewportWidth / this.viewportHeight;

    this.simWidth = 0;
    this.simHeight = 0;
    this.stateFBO = null;

    this._time = 0.0;
    this._energy = 0.42;
    this._seedCount = 0;
    this._lastFeed = RD_PRESETS.coral.f;
    this._lastKill = RD_PRESETS.coral.k;
    this._lastScale = 1.0;
    this._lastBrush = 0.045;
    this._lastPaletteId = 'bioluminescent';

    this._initFBOs(this.viewportWidth, this.viewportHeight);
    this.clear();
  }

  _getTierBaseResolution() {
    if (this.tier === 'high') {
      return 512;
    }
    if (this.tier === 'low') {
      return 256;
    }
    return 384;
  }

  _prepareGLState() {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
  }

  _unbindTextures(slotCount) {
    const gl = this.gl;
    for (let slot = slotCount - 1; slot >= 0; slot--) {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  _initFBOs(width, height) {
    const gl = this.gl;
    const baseRes = this._getTierBaseResolution();
    const dim = computeAspectResolution(baseRes, width, height, this.maxTextureSize);

    if (dim.width === this.simWidth && dim.height === this.simHeight && this.stateFBO !== null) {
      return;
    }

    this._prepareGLState();

    // 16-bit packed RGBA8 MUST use NEAREST filtering (manual bilinear happens after unpacking).
    const fmtObj = this.usePack16 ? this.glCtx.formats.rgba : (this.glCtx.formats.rg || this.glCtx.formats.rgba);
    const filter = (this.usePack16 || !this.linearFiltering) ? gl.NEAREST : gl.LINEAR;

    const nextFBO = createDoubleFBO(gl, dim.width, dim.height, fmtObj, filter);

    if (this.stateFBO !== null) {
      const copyProg = this.programs.copy;
      copyProg.use();
      this.stateFBO.read.attach(0);
      gl.uniform1i(copyProg.uniforms.uState, 0);
      gl.uniform2f(copyProg.uniforms.uTexelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
      this.quad.blit(nextFBO.write);
      nextFBO.swap();
      this._unbindTextures(1);
      this.stateFBO.dispose();
    }

    this.stateFBO = nextFBO;
    this.simWidth = dim.width;
    this.simHeight = dim.height;
  }

  // Maps normalized top-to-bottom screen coordinates into wrapped simulation UV space accounting for rdScale.
  _screenToSimUV(x, y) {
    const glX = Math.max(0.0, Math.min(1.0, Number.isFinite(x) ? x : 0.5));
    const glY = 1.0 - Math.max(0.0, Math.min(1.0, Number.isFinite(y) ? y : 0.5));
    const scale = Math.max(0.5, Math.min(2.0, this._lastScale || 1.0));
    const rawU = (glX - 0.5) / scale + 0.5;
    const rawV = (glY - 0.5) / scale + 0.5;
    return {
      u: rawU - Math.floor(rawU),
      v: rawV - Math.floor(rawV)
    };
  }

  // Runs N Gray-Scott PDE iterations on the ping-pong FBO.
  _runPdeSteps(iterations, feed, kill, time) {
    const gl = this.gl;
    this._prepareGLState();

    const prog = this.programs.step;
    prog.use();

    gl.uniform2f(prog.uniforms.uTexelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
    gl.uniform1f(prog.uniforms.uFeed, feed);
    gl.uniform1f(prog.uniforms.uKill, kill);
    gl.uniform1f(prog.uniforms.uTime, time);

    for (let i = 0; i < iterations; i++) {
      this.stateFBO.read.attach(0);
      gl.uniform1i(prog.uniforms.uState, 0);
      this.quad.blit(this.stateFBO.write);
      this.stateFBO.swap();
    }
    this._unbindTextures(1);
  }

  // Resizes the Gray-Scott grid while maintaining aspect ratio and preserving chemical patterns.
  resize(w, h) {
    this.viewportWidth = Math.max(w || 1, 1);
    this.viewportHeight = Math.max(h || 1, 1);
    this.aspect = this.viewportWidth / this.viewportHeight;
    this._initFBOs(this.viewportWidth, this.viewportHeight);
  }

  // Resets chemical concentrations to pristine substrate (U = 1.0, V = 0.0).
  clear() {
    this._prepareGLState();
    const prog = this.programs.clear;
    prog.use();
    this.quad.blit(this.stateFBO.read);
    this.quad.blit(this.stateFBO.write);
    this._energy = 0.0;
  }

  // Stamps intricate geometric ring & spiral chemical V seeds and immediately pre-runs
  // PDE morphogenesis steps so Frame 1 renders gleaming developed coral structures.
  seedInitial(paletteColors) {
    const gl = this.gl;
    this._prepareGLState();
    this._unbindTextures(1);

    const seedPhase = this._seedCount * 1.6180339 + 0.4;
    this._seedCount += 1;

    const prog = this.programs.seed;
    prog.use();
    gl.uniform1f(prog.uniforms.uAspect, this.aspect);
    gl.uniform1f(prog.uniforms.uSeedPhase, seedPhase);
    this.quad.blit(this.stateFBO.write);
    this.stateFBO.swap();

    // Immediately advance ~72 PDE steps so coral/cellular morphogenesis is already intricate on frame 1.
    const preSteps = (this.tier === 'low') ? 60 : 84;
    const feed = this._lastFeed || RD_PRESETS.coral.f;
    const kill = this._lastKill || RD_PRESETS.coral.k;
    this._runPdeSteps(preSteps, feed, kill, this._time);

    this._energy = 0.62;
  }

  // Paints organic chemical V seeds + micro ripples (or erases on right-click/erase option).
  // Coordinates x, y are normalized [0, 1] top-to-bottom.
  splat(x, y, dx, dy, colorRGB, radius, options) {
    const gl = this.gl;
    this._prepareGLState();

    const opts = options || {};
    const uv = this._screenToSimUV(x, y);
    const scale = Math.max(0.5, Math.min(2.0, this._lastScale || 1.0));
    const baseRadius = (typeof radius === 'number' && radius > 0) ? radius : this._lastBrush;
    const brushRad = Math.max(0.012, Math.min(0.18, baseRadius / scale));

    const isErase = Boolean(opts.erase || opts.button === 2);
    const mode = isErase ? 2 : 0;

    const prog = this.programs.brush;
    prog.use();
    this.stateFBO.read.attach(0);
    gl.uniform1i(prog.uniforms.uState, 0);
    gl.uniform2f(prog.uniforms.uPoint, uv.u, uv.v);
    gl.uniform1f(prog.uniforms.uRadius, brushRad);
    gl.uniform1f(prog.uniforms.uAspect, this.aspect);
    gl.uniform1f(prog.uniforms.uIntensity, 1.0);
    gl.uniform1f(prog.uniforms.uTime, this._time);
    gl.uniform1i(prog.uniforms.uMode, mode);

    this.quad.blit(this.stateFBO.write);
    this.stateFBO.swap();
    this._unbindTextures(1);

    const moveSpeed = Math.hypot(dx || 0.0, dy || 0.0);
    this._energy = Math.min(1.0, this._energy + 0.07 + Math.min(0.18, moveSpeed * 1.4));
  }

  // Drops a rhythmic flower-modulated growth ring synced to audio sequencer beats.
  pulse(x, y, intensity, paletteColors) {
    const gl = this.gl;
    this._prepareGLState();

    const uv = this._screenToSimUV(x, y);
    const safeIntensity = Math.max(0.2, Math.min(1.8, Number.isFinite(intensity) ? intensity : 0.85));
    const scale = Math.max(0.5, Math.min(2.0, this._lastScale || 1.0));
    const ringRad = Math.max(0.03, Math.min(0.16, (0.045 + safeIntensity * 0.045) / scale));

    const prog = this.programs.brush;
    prog.use();
    this.stateFBO.read.attach(0);
    gl.uniform1i(prog.uniforms.uState, 0);
    gl.uniform2f(prog.uniforms.uPoint, uv.u, uv.v);
    gl.uniform1f(prog.uniforms.uRadius, ringRad);
    gl.uniform1f(prog.uniforms.uAspect, this.aspect);
    gl.uniform1f(prog.uniforms.uIntensity, safeIntensity);
    gl.uniform1f(prog.uniforms.uTime, this._time);
    gl.uniform1i(prog.uniforms.uMode, 1);

    this.quad.blit(this.stateFBO.write);
    this.stateFBO.swap();
    this._unbindTextures(1);

    this._energy = Math.min(1.0, this._energy + 0.22 * safeIntensity);
  }

  // Advances multi-stepped Gray-Scott reaction-diffusion using live modulated feed/kill rates.
  step(dt, time, state, modValues, paletteColors) {
    const safeDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 0.016));
    this._time = Number.isFinite(time) ? time : (this._time + safeDt);

    const sim = (state && state.sim) ? state.sim : {};
    const mods = modValues || {};

    if (state && state.palette) {
      this._lastPaletteId = state.palette;
    }

    const feedRaw = (typeof mods.rdFeed === 'number') ? mods.rdFeed : (sim.rdFeed ?? RD_PRESETS.coral.f);
    const killRaw = (typeof mods.rdKill === 'number') ? mods.rdKill : (sim.rdKill ?? RD_PRESETS.coral.k);
    const speedRaw = (typeof sim.rdSpeed === 'number') ? sim.rdSpeed : 10;
    const scaleRaw = (typeof sim.rdScale === 'number') ? sim.rdScale : 1.0;
    const brushRaw = (typeof sim.rdBrush === 'number') ? sim.rdBrush : 0.045;

    const feed = Math.max(0.010, Math.min(0.090, feedRaw));
    const kill = Math.max(0.035, Math.min(0.075, killRaw));
    const maxIters = (this.tier === 'low') ? 12 : 24;
    const iterations = Math.max(1, Math.min(maxIters, Math.round(speedRaw)));

    this._lastFeed = feed;
    this._lastKill = kill;
    this._lastScale = Math.max(0.5, Math.min(2.0, scaleRaw));
    this._lastBrush = Math.max(0.012, Math.min(0.15, brushRaw));

    this._runPdeSteps(iterations, feed, kill, this._time);

    // Smooth metabolic activity estimate based on reaction speed and feed/kill vitality.
    const baselineActivity = Math.min(0.65, 0.16 + (iterations / 24.0) * 0.34);
    const decay = Math.exp(-safeDt * 1.4);
    this._energy = Math.max(0.0, Math.min(1.0, this._energy * decay + baselineActivity * (1.0 - decay)));
  }

  // Renders 3D relief bump-shaded bioluminescent coral or diagnostic debug pass into targetFBO.
  render(targetFBO, state, modValues, paletteColors) {
    const gl = this.gl;
    this._prepareGLState();

    const sim = (state && state.sim) ? state.sim : {};
    const paletteId = (state && state.palette) ? state.palette : this._lastPaletteId;
    this._lastPaletteId = paletteId;

    const paletteFlat = resolvePaletteData(paletteColors, paletteId, this._paletteScratch);
    const relief = (typeof sim.rdRelief === 'number') ? Math.max(0.0, Math.min(1.8, sim.rdRelief)) : 0.85;
    const scale = (typeof sim.rdScale === 'number') ? Math.max(0.5, Math.min(2.0, sim.rdScale)) : this._lastScale;
    const debugMode = debugPassToInt(state ? state.debugPass : 'beauty');

    const prog = this.programs.display;
    prog.use();

    this.stateFBO.read.attach(0);
    gl.uniform1i(prog.uniforms.uState, 0);
    gl.uniform2f(prog.uniforms.uTexelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
    gl.uniform1f(prog.uniforms.uRelief, relief);
    gl.uniform1f(prog.uniforms.uScale, scale);
    gl.uniform1f(prog.uniforms.uTime, this._time);
    gl.uniform1i(prog.uniforms.uDebugMode, debugMode);

    if (this.paletteUniformLoc !== null) {
      gl.uniform3fv(this.paletteUniformLoc, paletteFlat);
    }

    this.quad.blit(targetFBO);
    this._unbindTextures(1);
  }

  // Returns normalized morphogenesis reaction energy in [0, 1].
  getEnergy() {
    return Math.max(0.0, Math.min(1.0, this._energy));
  }

  // Returns HUD telemetry badge info.
  getStats() {
    return {
      label: 'Gray-Scott RD',
      resolution: `${this.simWidth}x${this.simHeight}`
    };
  }

  // Releases all GPU textures, FBOs, shader programs, and quad VAO.
  dispose() {
    if (this.stateFBO) {
      this.stateFBO.dispose();
      this.stateFBO = null;
    }

    const keys = Object.keys(this.programs);
    for (let i = 0; i < keys.length; i++) {
      const prog = this.programs[keys[i]];
      if (prog && typeof prog.dispose === 'function') {
        prog.dispose();
      }
    }
    this.programs = {};

    if (this.quad) {
      if (typeof this.quad.dispose === 'function') {
        this.quad.dispose();
      } else if (this.quad.vao) {
        this.gl.deleteVertexArray(this.quad.vao);
      }
      this.quad = null;
    }
  }
}
