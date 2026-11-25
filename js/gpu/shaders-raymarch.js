import {
  FULLSCREEN_VERT,
  createProgram,
  createFBO,
  createQuadRenderer,
  getPaletteFlatArray,
} from './webgl-utils.js';

const SCENE_MAP = {
  mandelbulb: 0,
  gyroid: 1,
  metaballs: 2,
  apollonian: 3,
};

const DEBUG_MODE_MAP = {
  beauty: 0,
  field: 1,
  normals: 2,
  raw: 3,
};

const TIER_CONFIG = {
  high: { scale: 1.0, maxSteps: 84, aoSteps: 5, shadowSteps: 20 },
  medium: { scale: 0.75, maxSteps: 64, aoSteps: 4, shadowSteps: 14 },
  low: { scale: 0.55, maxSteps: 48, aoSteps: 3, shadowSteps: 10 },
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function getUniformLoc(gl, prog, name) {
  if (!prog) return null;
  if (prog.uniforms && prog.uniforms[name] !== undefined) return prog.uniforms[name];
  if (prog.uniforms && prog.uniforms[`${name}[0]`] !== undefined) return prog.uniforms[`${name}[0]`];
  return gl.getUniformLocation(prog.program, name);
}

function fillPaletteFlat(target, paletteColors, paletteId) {
  if (paletteColors instanceof Float32Array && paletteColors.length >= 15) {
    target.set(paletteColors.subarray(0, 15));
    return target;
  }
  if (Array.isArray(paletteColors)) {
    if (paletteColors.length >= 5 && Array.isArray(paletteColors[0])) {
      for (let i = 0; i < 5; i++) {
        const c = paletteColors[i];
        target[i * 3] = c[0];
        target[i * 3 + 1] = c[1];
        target[i * 3 + 2] = c[2];
      }
      return target;
    }
    if (paletteColors.length >= 15 && typeof paletteColors[0] === 'number') {
      for (let i = 0; i < 15; i++) target[i] = paletteColors[i];
      return target;
    }
  }
  const fallback = getPaletteFlatArray(paletteId || 'bioluminescent');
  target.set(fallback.subarray(0, 15));
  return target;
}

// ============================================================================
// GLSL #version 300 es Shaders
// ============================================================================

const RAYMARCH_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uAnimTime;
uniform int uScene;       // 0=mandelbulb, 1=gyroid, 2=metaballs, 3=apollonian
uniform int uDebugMode;   // 0=beauty, 1=field(steps), 2=normals, 3=raw(depth+AO)
uniform int uMaxSteps;
uniform int uAoSteps;
uniform int uShadowSteps;

uniform float uPower;
uniform float uMorph;
uniform float uGlow;
uniform float uRefract;

uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform float uPulseAmp;
uniform float uPulseRadius;
uniform vec2 uPulseOrigin;
uniform vec3 uPalette[5];

const int HARD_MAX_STEPS = 96;
const int HARD_AO_STEPS = 5;
const int HARD_SHADOW_STEPS = 24;

mat2 rot2(float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
  return min(a, b) - h * h * k * 0.25;
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

vec3 samplePalette(float t) {
  float x = clamp(t, 0.0, 1.0) * 4.0;
  int idx = int(floor(x));
  float f = fract(x);
  vec3 c0 = uPalette[0];
  vec3 c1 = uPalette[1];
  if (idx == 0) { c0 = uPalette[0]; c1 = uPalette[1]; }
  else if (idx == 1) { c0 = uPalette[1]; c1 = uPalette[2]; }
  else if (idx == 2) { c0 = uPalette[2]; c1 = uPalette[3]; }
  else if (idx == 3) { c0 = uPalette[3]; c1 = uPalette[4]; }
  else { c0 = uPalette[4]; c1 = uPalette[4]; }
  return mix(c0, c1, smoothstep(0.0, 1.0, f));
}

// ----------------------------------------------------------------------------
// Scene 0: Triplex 3D Mandelbulb with orbit-trap iridescence
// ----------------------------------------------------------------------------
vec2 sdfMandelbulb(vec3 p) {
  float bound = length(p) - 1.52;
  if (bound > 0.35) {
    return vec2(bound, 0.0);
  }

  vec3 z = p;
  float dr = 1.0;
  float r = 0.0;
  float trap = 1e5;
  float pwr = clamp(uPower + sin(uAnimTime * 0.42) * uMorph * 0.9 + uPulseAmp * 0.65, 2.5, 13.0);
  float phaseTwist = uMorph * 0.65 + uAnimTime * 0.14;

  for (int i = 0; i < 7; i++) {
    r = length(z);
    if (r > 2.2) break;

    float safeR = max(r, 1e-5);
    float theta = acos(clamp(z.z / safeR, -1.0, 1.0));
    float phi = (abs(z.x) + abs(z.y)) > 1e-5 ? atan(z.y, z.x) : 0.0;
    dr = pow(safeR, pwr - 1.0) * pwr * dr + 1.0;

    float zr = pow(safeR, pwr);
    theta = theta * pwr + phaseTwist * 0.35;
    phi = phi * pwr + phaseTwist * 0.25;

    z = zr * vec3(
      sin(theta) * cos(phi),
      sin(phi) * sin(theta),
      cos(theta)
    );
    z += p;
    trap = min(trap, min(abs(z.y) + 0.15 * r, r * 0.55));
  }

  float d = 0.5 * log(max(r, 1e-4)) * r / max(dr, 1e-4);
  if (uPulseAmp > 0.005) {
    float wave = sin(length(p) * 16.0 - uPulseRadius * 18.0);
    d += wave * 0.012 * uPulseAmp;
  }
  return vec2(d * 0.86, clamp(trap * 0.95, 0.0, 1.0));
}

// ----------------------------------------------------------------------------
// Scene 1: Infinite Architectural 3D Gyroid & Menger Cathedral Tunnel
// ----------------------------------------------------------------------------
vec2 sdfGyroid(vec3 p) {
  vec3 q = p;
  // Advance gracefully along cathedral nave
  q.z -= uAnimTime * 1.15;
  float curve = 0.12 * (0.4 + uMorph);
  q.xy *= rot2(q.z * curve);
  q.x += sin(q.z * 0.38) * 0.35;
  q.y += cos(q.z * 0.31) * 0.28;

  // Dual-octave minimal-surface Gyroid
  float freq = clamp(2.1 + uPower * 0.16, 2.0, 4.4);
  vec3 g1 = q * freq;
  float gyroid1 = abs(dot(sin(g1), cos(g1.zxy))) / freq;
  vec3 g2 = q * (freq * 2.0) + vec3(1.57);
  float gyroid2 = abs(dot(sin(g2), cos(g2.zxy))) / (freq * 2.0);
  float shell = mix(gyroid1, min(gyroid1, gyroid2 + 0.03), 0.35 + uMorph * 0.45) - (0.075 + 0.025 * sin(q.z * 1.5));

  // Carved gothic cathedral corridor + vaulted cross-ribs
  float tunnelRad = 0.72 + 0.16 * sin(q.z * 0.9);
  float nave = tunnelRad - length(q.xy);

  // Repeating ribbed arches along Z
  vec3 rq = q;
  rq.z = mod(rq.z + 1.1, 2.2) - 1.1;
  float arch = abs(length(rq.xy) - (tunnelRad + 0.24)) - 0.07;
  arch = max(arch, abs(rq.z) - 0.13);

  float cathedral = smax(shell, nave, 0.14);
  float d = smin(cathedral, arch, 0.10);

  // Keep a clear safety bubble around camera origin so view never clips inside a wall
  float camBubble = 0.42 - length(p - uCamPos);
  d = max(d, camBubble);

  if (uPulseAmp > 0.005) {
    d += sin(q.z * 7.0 - uPulseRadius * 16.0) * 0.015 * uPulseAmp;
  }

  float trap = clamp(0.5 + 0.5 * sin(q.z * 0.8 + gyroid1 * 10.0), 0.0, 1.0);
  return vec2(d * 0.78, trap);
}

// ----------------------------------------------------------------------------
// Scene 2: Liquid Mercury & Chrome Smooth-Min Metaballs
// ----------------------------------------------------------------------------
vec2 sdfMetaballs(vec3 p) {
  float t = uAnimTime * 0.85;
  float k = 0.32 + uMorph * 0.42;
  float freqScale = 0.65 + uPower * 0.055;

  // Pulsing central mercury core
  float coreR = 0.42 + 0.06 * sin(t * 1.7) + uPulseAmp * 0.09;
  float d = length(p) - coreR;
  float trap = 0.25;

  // 7 harmonic orbiting liquid spheres
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float a = t * (0.65 + fi * 0.11) * freqScale + fi * 2.39996;
    float b = t * (0.48 + fi * 0.09) + fi * 1.61803;
    float orbitR = 0.66 + 0.28 * sin(t * 0.7 + fi * 1.3);
    vec3 center = vec3(
      cos(a) * cos(b),
      sin(b) * 0.92,
      sin(a) * cos(b)
    ) * orbitR;
    float radius = 0.23 + 0.09 * sin(fi * 2.1 + t * 1.2);
    float sd = length(p - center) - radius;
    float prevD = d;
    d = smin(d, sd, k);
    if (sd < prevD) {
      trap = fract(fi * 0.19 + 0.15 + 0.15 * sin(t + fi));
    }
  }

  // Delicate chrome harmonic orbital ring around the liquid cluster
  vec3 rp = p;
  rp.xz *= rot2(t * 0.45);
  rp.xy *= rot2(0.55 + uMorph * 0.7);
  vec2 torusQ = vec2(length(rp.xz) - 1.22, rp.y);
  float ring = length(torusQ) - (0.026 + 0.014 * uMorph);
  if (ring < d) {
    trap = 0.92;
  }
  d = smin(d, ring, 0.08);

  // Audio-reactive liquid surface harmonics
  float rippleFreq = 6.0 + uPower * 0.45;
  float ripple = sin(p.x * rippleFreq + t * 2.0) * sin(p.y * rippleFreq - t * 1.7) * sin(p.z * rippleFreq + t * 1.3);
  d += ripple * (0.014 * uMorph + 0.032 * uPulseAmp * exp(-abs(length(p) - uPulseRadius * 2.2) * 3.0));

  return vec2(d * 0.85, trap);
}

// ----------------------------------------------------------------------------
// Scene 3: Recursive Apollonian Sphere-Inversion Fractal Lattice
// ----------------------------------------------------------------------------
vec2 sdfApollonian(vec3 p) {
  float bound = length(p) - 1.72;
  if (bound > 0.4) {
    return vec2(bound, 0.0);
  }

  vec3 z = p;
  z.xz *= rot2(uAnimTime * 0.16);
  z.xy *= rot2(sin(uAnimTime * 0.12) * 0.22);

  float scale = 1.0;
  float foldK = 1.18 + uMorph * 0.42 + (uPower - 8.0) * 0.032 + uPulseAmp * 0.08;
  float trap = 1e5;

  for (int i = 0; i < 8; i++) {
    z = -1.0 + 2.0 * fract(0.5 * z + 0.5);
    float r2 = dot(z, z);
    float inv = foldK / max(r2, 0.11);
    z *= inv;
    scale *= inv;
    trap = min(trap, r2);
  }

  float gasket = (0.24 * abs(z.y) + 0.14 * abs(length(z.xz) - 0.55)) / max(scale, 1.0);
  // Sculpt into a jewel-like glowing crystalline sphere artifact with hollow core
  float outerShell = length(p) - 1.48;
  float innerCore = 0.26 - length(p);
  float d = smax(gasket, outerShell, 0.08);
  d = smax(d, innerCore, 0.08);

  if (uPulseAmp > 0.005) {
    d += sin(length(p) * 18.0 - uPulseRadius * 20.0) * 0.009 * uPulseAmp;
  }
  return vec2(d * 0.78, clamp(sqrt(trap) * 0.9, 0.0, 1.0));
}

// Unified SDF dispatcher
vec2 mapScene(vec3 p) {
  if (uScene == 0) return sdfMandelbulb(p);
  if (uScene == 1) return sdfGyroid(p);
  if (uScene == 2) return sdfMetaballs(p);
  return sdfApollonian(p);
}

// Fast 4-tap Tetrahedron SDF Normal
vec3 calcNormal(vec3 p, float eps) {
  const vec2 e = vec2(1.0, -1.0);
  vec3 n =
    e.xyy * mapScene(p + e.xyy * eps).x +
    e.yyx * mapScene(p + e.yyx * eps).x +
    e.yxy * mapScene(p + e.yxy * eps).x +
    e.xxx * mapScene(p + e.xxx * eps).x;
  float len = length(n);
  return len > 1e-6 ? (n / len) : vec3(0.0, 1.0, 0.0);
}

// Multi-sample Ambient Occlusion
float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float weight = 1.0;
  for (int i = 0; i < HARD_AO_STEPS; i++) {
    if (i >= uAoSteps) break;
    float h = 0.025 + 0.11 * float(i);
    float d = mapScene(p + n * h).x;
    occ += (h - d) * weight;
    weight *= 0.62;
  }
  return clamp(1.0 - 2.6 * occ, 0.0, 1.0);
}

// Soft Penumbra Shadow
float calcSoftShadow(vec3 ro, vec3 rd, float mint, float maxt, float k) {
  float res = 1.0;
  float t = mint;
  for (int i = 0; i < HARD_SHADOW_STEPS; i++) {
    if (i >= uShadowSteps || t > maxt) break;
    float h = mapScene(ro + rd * t).x;
    if (h < 0.001) return 0.0;
    res = min(res, k * h / t);
    t += clamp(h, 0.02, 0.25);
  }
  return clamp(res, 0.0, 1.0);
}

// Procedural studio / cosmic reflection dome
vec3 envLight(vec3 rd) {
  float yT = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 grad = mix(uPalette[0] * 0.22, uPalette[1] * 0.52, smoothstep(0.0, 0.55, yT));
  grad = mix(grad, uPalette[3] * 0.85, smoothstep(0.65, 1.0, yT));
  // Overhead & rim softbox specular streaks
  float band1 = pow(max(1e-5, dot(rd, normalize(vec3(0.6, 0.7, 0.4)))), 14.0);
  float band2 = pow(max(1e-5, dot(rd, normalize(vec3(-0.7, 0.25, -0.6)))), 10.0);
  return grad + uPalette[4] * band1 * 1.45 + uPalette[2] * band2 * 0.95;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / min(uResolution.x, uResolution.y);

  // Camera basis (Right-handed)
  vec3 ro = uCamPos;
  vec3 ta = uCamTarget;
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  float fov = uScene == 1 ? 1.32 : 1.68;
  vec3 rd = normalize(uv.x * cu + uv.y * cv + fov * cw);

  // Sphere-tracing raymarch loop
  float t = 0.0;
  float maxDist = uScene == 1 ? 14.0 : 9.5;
  float glowAccum = 0.0;
  float pulseGlow = 0.0;
  bool hit = false;
  float trap = 0.0;
  int stepsUsed = 0;

  for (int i = 0; i < HARD_MAX_STEPS; i++) {
    if (i >= uMaxSteps) break;
    stepsUsed = i + 1;
    vec3 p = ro + rd * t;
    vec2 res = mapScene(p);
    float d = res.x;

    // Volumetric step-count proximity glow
    glowAccum += exp(-abs(d) * 7.8) * 0.036;

    // Harmonic shockwave luminescence along SDF distance
    if (uPulseAmp > 0.005) {
      float waveDist = abs(length(p) - uPulseRadius * 2.4);
      pulseGlow += exp(-waveDist * 8.5) * exp(-abs(d) * 4.5) * 0.05 * uPulseAmp;
    }

    float surfEps = 0.0014 * (1.0 + t * 0.45);
    if (d < surfEps) {
      hit = true;
      trap = res.y;
      break;
    }
    t += d;
    if (t > maxDist) break;
  }

  // Debug Pass 1: Step-Count Iteration Heatmap
  if (uDebugMode == 1) {
    float ratio = clamp(float(stepsUsed) / float(max(uMaxSteps, 1)), 0.0, 1.0);
    vec3 heat = samplePalette(ratio);
    float iso = smoothstep(0.92, 1.0, abs(sin(ratio * 31.4159)));
    vec3 col = heat * (0.25 + 1.05 * ratio) + vec3(iso * 0.28);
    fragColor = vec4(col, 1.0);
    return;
  }

  // Debug Pass 2: 3D World-Space RGB Normals
  if (uDebugMode == 2) {
    if (!hit) {
      fragColor = vec4(0.03, 0.035, 0.05, 1.0);
      return;
    }
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p, 0.002 * (1.0 + t * 0.25));
    fragColor = vec4(n * 0.5 + 0.5, 1.0);
    return;
  }

  // Debug Pass 3: Linear Depth + Ambient Occlusion Clay Silhouette
  if (uDebugMode == 3) {
    if (!hit) {
      float bg = 0.04 * (1.0 - clamp(length(uv), 0.0, 1.0));
      fragColor = vec4(vec3(bg), 1.0);
      return;
    }
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p, 0.0022 * (1.0 + t * 0.25));
    float ao = calcAO(p, n);
    float depthShade = clamp(1.0 - t / maxDist, 0.0, 1.0);
    float rim = pow(max(1.0 - max(dot(n, -rd), 0.0), 1e-5), 2.2) * 0.35;
    float clay = (0.18 + 0.82 * depthShade) * (0.25 + 0.75 * ao) + rim;
    fragColor = vec4(vec3(clay), 1.0);
    return;
  }

  // Debug Pass 0: Beauty Full PBR + Iridescent Fresnel + Volumetric Glow
  float bgRad = clamp(length(uv), 0.0, 1.4);
  vec3 bgCol = mix(uPalette[0] * 0.14 + vec3(0.015, 0.02, 0.038), vec3(0.006, 0.008, 0.016), smoothstep(0.0, 1.2, bgRad));
  bgCol += uPalette[1] * exp(-bgRad * 2.4) * 0.09;

  vec3 col = bgCol;

  if (hit) {
    vec3 p = ro + rd * t;
    float eps = 0.0018 * (1.0 + t * 0.3);
    vec3 n = calcNormal(p, eps);
    vec3 v = -rd;

    float ao = calcAO(p, n);

    vec3 keyDir = normalize(vec3(0.68, 0.72, 0.45));
    vec3 rimDir = normalize(vec3(-0.75, 0.28, -0.58));
    float sh = calcSoftShadow(p + n * 0.012, keyDir, 0.02, 3.2, 10.0);

    float ndl = max(dot(n, keyDir), 0.0);
    float ndr = max(dot(n, rimDir), 0.0);
    float fresnel = pow(max(1.0 - max(dot(n, v), 0.0), 1e-5), 3.2);

    // Specular highlights (Blinn-Phong / GGX-like tight core + sheen)
    vec3 hKey = normalize(keyDir + v);
    vec3 hRim = normalize(rimDir + v);
    float specPower = uScene == 2 ? 72.0 : 38.0;
    float specKey = pow(max(dot(n, hKey), 1e-5), specPower) * (0.5 + 0.5 * sh);
    float specRim = pow(max(dot(n, hRim), 1e-5), 24.0);

    // Iridescent thin-film palette mapping driven by orbit trap + Fresnel + viewing angle
    float iridShift = fresnel * (0.45 + uRefract * 0.65) + 0.12 * dot(n, vec3(0.4, 0.7, 0.5));
    vec3 albedo = samplePalette(fract(trap * 0.85 + iridShift * 0.65 + 0.12));

    // Environment metallic reflection (extra liquid-chrome on metaballs & apollonian)
    vec3 reflDir = reflect(rd, n);
    vec3 envRefl = envLight(reflDir);
    float metalness = uScene == 2 ? (0.58 + uRefract * 0.35) : (0.28 + uRefract * 0.45);

    vec3 keyCol = mix(vec3(1.0, 0.96, 0.92), uPalette[4], 0.35);
    vec3 rimCol = mix(uPalette[2], uPalette[3], 0.45);

    vec3 diffuse = albedo * (keyCol * ndl * (0.22 + 0.78 * sh) + rimCol * ndr * 0.42 + uPalette[0] * 0.22);
    vec3 specular = keyCol * specKey * (0.75 + metalness * 0.9) + rimCol * specRim * 0.45;
    vec3 iridRim = samplePalette(clamp(0.45 + fresnel * 0.55, 0.0, 1.0)) * fresnel * (0.42 + uRefract * 0.85);

    col = mix(diffuse, envRefl * mix(vec3(1.0), albedo, 0.42), clamp(metalness * (0.35 + 0.65 * fresnel), 0.0, 0.92));
    col = col * (0.22 + 0.78 * ao) + specular + iridRim * (0.4 + 0.6 * ao);

    // Subtle glowing contour pulse along hit surface
    if (uPulseAmp > 0.005) {
      float pRing = exp(-pow((length(p) - uPulseRadius * 2.4) * 9.0, 2.0));
      col += mix(uPalette[3], vec3(1.0), 0.4) * pRing * uPulseAmp * 1.25;
    }

    // Atmospheric depth fog blending gracefully into backdrop
    float fogT = 1.0 - exp(-pow(max(t / (maxDist * 0.72), 1e-5), 2.1));
    col = mix(col, bgCol, clamp(fogT, 0.0, 0.96));
  }

  // Volumetric step-count god-ray aura & harmonic shockwave glow
  vec3 glowCol = mix(uPalette[2], uPalette[3], clamp(glowAccum * 0.55, 0.0, 1.0));
  col += glowCol * glowAccum * uGlow * (uScene == 1 ? 0.95 : 0.62);
  col += mix(uPalette[3], uPalette[4], 0.5) * pulseGlow * (0.75 + uGlow * 0.65);

  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

const UPSCALE_BLIT_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uRenderTex;
uniform vec2 uTexelSize;
uniform float uSharpen;

void main() {
  vec3 c = texture(uRenderTex, vUv).rgb;
  if (uSharpen > 0.001) {
    vec3 n = texture(uRenderTex, vUv + vec2(0.0, uTexelSize.y)).rgb;
    vec3 s = texture(uRenderTex, vUv - vec2(0.0, uTexelSize.y)).rgb;
    vec3 e = texture(uRenderTex, vUv + vec2(uTexelSize.x, 0.0)).rgb;
    vec3 w = texture(uRenderTex, vUv - vec2(uTexelSize.x, 0.0)).rgb;
    vec3 detail = c * 4.0 - (n + s + e + w);
    c = max(c + detail * uSharpen, vec3(0.0));
  }
  fragColor = vec4(c, 1.0);
}
`;

// ============================================================================
// RaymarchEngine Class
// ============================================================================

export class RaymarchEngine {
  constructor(glCtx) {
    this.glCtx = glCtx;
    this.gl = glCtx.gl;
    this.tier = glCtx.tier || 'medium';
    this.tierCfg = TIER_CONFIG[this.tier] || TIER_CONFIG.medium;

    const gl = this.gl;
    this.width = Math.max(2, gl.drawingBufferWidth || 512);
    this.height = Math.max(2, gl.drawingBufferHeight || 512);
    this.renderScale = this.tierCfg.scale;
    this.renderW = Math.max(64, Math.round(this.width * this.renderScale));
    this.renderH = Math.max(64, Math.round(this.height * this.renderScale));

    const rgbaFmt = glCtx.formats && glCtx.formats.rgba;
    this.renderFormat = rgbaFmt || {
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
    };
    const isFloat =
      this.renderFormat.type === gl.FLOAT || this.renderFormat.type === gl.HALF_FLOAT;
    this.renderFilter = !isFloat || glCtx.linearFiltering ? gl.LINEAR : gl.NEAREST;

    this.paletteFlat = new Float32Array(15);

    // Smooth damped spherical orbit camera
    this.cam = {
      yaw: 0.48,
      pitch: 0.28,
      dist: 3.15,
      targetYaw: 0.48,
      targetPitch: 0.28,
      targetDist: 3.15,
      idleTime: 2.0,
    };

    this.simTime = 0;
    this.animTime = 0;
    this.energy = 0.35;
    this.pulseState = {
      amp: 0,
      radius: 0,
      x: 0.5,
      y: 0.5,
    };

    this.quad = createQuadRenderer(gl);
    this.marchProg = createProgram(gl, FULLSCREEN_VERT, RAYMARCH_FRAG);
    this.blitProg = createProgram(gl, FULLSCREEN_VERT, UPSCALE_BLIT_FRAG);
    this.paletteLoc = getUniformLoc(gl, this.marchProg, 'uPalette');

    this.renderFBO = createFBO(
      gl,
      this.renderW,
      this.renderH,
      this.renderFormat,
      this.renderFilter
    );
  }

  resize(w, h) {
    const nw = Math.max(2, Math.floor(w || 2));
    const nh = Math.max(2, Math.floor(h || 2));
    if (nw === this.width && nh === this.height) return;
    this.width = nw;
    this.height = nh;
    this.renderW = Math.max(64, Math.round(this.width * this.renderScale));
    this.renderH = Math.max(64, Math.round(this.height * this.renderScale));

    if (this.renderFBO) {
      this.renderFBO.dispose();
    }
    this.renderFBO = createFBO(
      this.gl,
      this.renderW,
      this.renderH,
      this.renderFormat,
      this.renderFilter
    );
  }

  orbit(dx, dy) {
    this.cam.targetYaw -= (dx || 0) * 4.4;
    this.cam.targetPitch = clamp(this.cam.targetPitch + (dy || 0) * 3.4, -1.32, 1.32);
    this.cam.idleTime = 0;
    const mag = Math.hypot(dx || 0, dy || 0);
    this.energy = Math.min(1.0, this.energy + clamp(mag * 4.5, 0.01, 0.18));
  }

  zoom(delta) {
    const d = Math.abs(delta) > 5.0 ? delta * 0.0015 : (delta || 0);
    this.cam.targetDist = clamp(this.cam.targetDist * (1.0 + clamp(d, -0.45, 0.45)), 1.45, 6.2);
    this.cam.idleTime = 0;
  }

  resetCamera() {
    this.cam.targetYaw = 0.48;
    this.cam.targetPitch = 0.28;
    this.cam.targetDist = 3.15;
    this.cam.idleTime = 1.5;
  }

  splat(x, y, dx, dy) {
    // Trigger harmonic ripple kick on tap/start without double-orbiting
    this.pulse(x ?? 0.5, y ?? 0.5, 0.52);
    if ((dx || dy) && Math.hypot(dx || 0, dy || 0) > 0.001) {
      this.cam.idleTime = 0;
    }
  }

  pulse(x = 0.5, y = 0.5, intensity = 1.0, paletteColors) {
    this.pulseState.x = x;
    this.pulseState.y = y;
    this.pulseState.amp = clamp(Math.max(this.pulseState.amp, intensity), 0.15, 1.6);
    this.pulseState.radius = 0.05;
    this.energy = Math.min(1.0, this.energy + clamp(intensity * 0.3, 0.08, 0.45));
    if (paletteColors) {
      fillPaletteFlat(this.paletteFlat, paletteColors);
    }
  }

  clear() {
    this.resetCamera();
    this.pulseState.amp = 0;
    this.pulseState.radius = 0;
    this.energy = 0.22;
  }

  seedInitial(paletteColors) {
    this.resetCamera();
    this.cam.yaw = this.cam.targetYaw;
    this.cam.pitch = this.cam.targetPitch;
    this.cam.dist = this.cam.targetDist;
    this.pulseState.amp = 0.42;
    this.pulseState.radius = 0.25;
    this.energy = 0.45;
    if (paletteColors) {
      fillPaletteFlat(this.paletteFlat, paletteColors);
    }
  }

  step(dt, time, state, modValues, paletteColors) {
    const safeDt = clamp(dt || 0.016, 0.001, 0.05);
    this.simTime += safeDt;

    const sim = state?.sim || {};
    const speed = sim.rmSpeed ?? 0.45;
    const morph = modValues?.rmMorph ?? sim.rmMorph ?? 0.5;
    this.animTime += safeDt * (0.22 + speed * 1.45);

    fillPaletteFlat(this.paletteFlat, paletteColors, state?.palette);

    // Gentle auto-orbit drift when user is not dragging
    this.cam.idleTime += safeDt;
    if (this.cam.idleTime > 1.4) {
      const autoFactor = Math.min(1.0, (this.cam.idleTime - 1.4) * 0.65);
      this.cam.targetYaw += safeDt * (0.14 + speed * 0.26) * autoFactor;
      this.cam.targetPitch += Math.sin(this.simTime * 0.35) * safeDt * 0.03 * autoFactor;
      this.cam.targetPitch = clamp(this.cam.targetPitch, -1.25, 1.25);
    }

    // Smooth exponential camera damping
    const damp = 1.0 - Math.exp(-safeDt * 9.5);
    this.cam.yaw += (this.cam.targetYaw - this.cam.yaw) * damp;
    this.cam.pitch += (this.cam.targetPitch - this.cam.pitch) * damp;
    this.cam.dist += (this.cam.targetDist - this.cam.dist) * damp;

    // Advance harmonic SDF shockwave ripple
    if (this.pulseState.amp > 0.001) {
      this.pulseState.radius += safeDt * 0.85;
      this.pulseState.amp *= Math.exp(-safeDt * 2.35);
      if (this.pulseState.amp < 0.002) {
        this.pulseState.amp = 0;
      }
    }

    const targetEnergy = clamp(
      0.18 + speed * 0.28 + morph * 0.16 + this.pulseState.amp * 0.45,
      0.08,
      1.0
    );
    this.energy += (targetEnergy - this.energy) * Math.min(1.0, safeDt * 3.5);
  }

  render(targetFBO, state, modValues, paletteColors) {
    const gl = this.gl;
    const sim = state?.sim || {};
    const sceneKey = sim.rmScene || 'mandelbulb';
    const sceneId = SCENE_MAP[sceneKey] ?? 0;
    const debugKey = state?.debugPass || 'beauty';
    const debugMode = DEBUG_MODE_MAP[debugKey] ?? 0;

    const power = modValues?.rmPower ?? sim.rmPower ?? 8.0;
    const morph = modValues?.rmMorph ?? sim.rmMorph ?? 0.5;
    const glow = sim.rmGlow ?? 0.75;
    const refract = sim.rmRefract ?? 0.55;

    fillPaletteFlat(this.paletteFlat, paletteColors, state?.palette);

    // Compute camera position & look target per scene
    let camX;
    let camY;
    let camZ;
    let taX = 0;
    let taY = 0;
    let taZ = 0;

    if (sceneId === 1) {
      // Gyroid cathedral: gentle look-around camera flying forward down the nave
      const lookYaw = Math.sin(this.cam.yaw) * 0.65;
      const lookPitch = clamp(this.cam.pitch, -0.75, 0.75);
      camX = Math.sin(this.animTime * 0.32) * 0.18;
      camY = Math.cos(this.animTime * 0.27) * 0.14;
      camZ = 0.0;
      taX = camX + Math.sin(lookYaw) * Math.cos(lookPitch);
      taY = camY + Math.sin(lookPitch);
      taZ = camZ - Math.cos(lookYaw) * Math.cos(lookPitch);
    } else {
      // Spherical orbit camera around origin
      const cosP = Math.cos(this.cam.pitch);
      const dist = sceneId === 3 ? this.cam.dist * 1.05 : this.cam.dist;
      camX = Math.sin(this.cam.yaw) * cosP * dist;
      camY = Math.sin(this.cam.pitch) * dist;
      camZ = Math.cos(this.cam.yaw) * cosP * dist;
    }

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    // Pass 1: 3D SDF Raymarch into dynamic-scale internal FBO
    this.marchProg.use();
    gl.uniform2f(getUniformLoc(gl, this.marchProg, 'uResolution'), this.renderW, this.renderH);
    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uTime'), this.simTime);
    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uAnimTime'), this.animTime);
    gl.uniform1i(getUniformLoc(gl, this.marchProg, 'uScene'), sceneId);
    gl.uniform1i(getUniformLoc(gl, this.marchProg, 'uDebugMode'), debugMode);
    gl.uniform1i(getUniformLoc(gl, this.marchProg, 'uMaxSteps'), this.tierCfg.maxSteps);
    gl.uniform1i(getUniformLoc(gl, this.marchProg, 'uAoSteps'), this.tierCfg.aoSteps);
    gl.uniform1i(getUniformLoc(gl, this.marchProg, 'uShadowSteps'), this.tierCfg.shadowSteps);

    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uPower'), power);
    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uMorph'), morph);
    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uGlow'), glow);
    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uRefract'), refract);

    gl.uniform3f(getUniformLoc(gl, this.marchProg, 'uCamPos'), camX, camY, camZ);
    gl.uniform3f(getUniformLoc(gl, this.marchProg, 'uCamTarget'), taX, taY, taZ);
    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uPulseAmp'), this.pulseState.amp);
    gl.uniform1f(getUniformLoc(gl, this.marchProg, 'uPulseRadius'), this.pulseState.radius);
    gl.uniform2f(
      getUniformLoc(gl, this.marchProg, 'uPulseOrigin'),
      this.pulseState.x,
      this.pulseState.y
    );
    if (this.paletteLoc) {
      gl.uniform3fv(this.paletteLoc, this.paletteFlat);
    }

    this.quad.blit(this.renderFBO, false);

    // Pass 2: Smooth upscale blit (with gentle crispness sharpening on sub-native tiers)
    this.blitProg.use();
    this.renderFBO.attach(0);
    gl.uniform1i(getUniformLoc(gl, this.blitProg, 'uRenderTex'), 0);
    gl.uniform2f(
      getUniformLoc(gl, this.blitProg, 'uTexelSize'),
      1.0 / this.renderW,
      1.0 / this.renderH
    );
    gl.uniform1f(
      getUniformLoc(gl, this.blitProg, 'uSharpen'),
      this.renderScale < 0.99 ? 0.14 : 0.0
    );
    this.quad.blit(targetFBO, false);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  getEnergy() {
    return clamp(this.energy, 0.0, 1.0);
  }

  getStats() {
    return {
      label: '3D Raymarch',
      resolution: `${this.renderW}×${this.renderH}`,
    };
  }

  dispose() {
    if (this.marchProg) this.marchProg.dispose();
    if (this.blitProg) this.blitProg.dispose();
    if (this.renderFBO) this.renderFBO.dispose();
    if (this.quad?.dispose) this.quad.dispose();
  }
}
