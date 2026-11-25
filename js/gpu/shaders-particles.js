import {
  FULLSCREEN_VERT,
  createProgram,
  createFBO,
  createDoubleFBO,
  createQuadRenderer,
  getPaletteFlatArray,
} from './webgl-utils.js';

const MAX_ATTRACTORS = 8;
const CPU_PARTICLE_COUNT = 4096;

const DEBUG_MODE_MAP = {
  beauty: 0,
  field: 1,
  normals: 2,
  raw: 3,
};

const ATTRACTOR_PRESETS = {
  attract: { strength: 1.0, swirl: 0.28 },
  repel: { strength: -1.15, swirl: -0.18 },
  orbit: { strength: 0.58, swirl: 1.38 },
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

function probeRGBA32F(gl) {
  if (!gl.getExtension('EXT_color_buffer_float')) {
    return false;
  }
  while (gl.getError() !== gl.NO_ERROR) {
    // drain prior errors
  }
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  let ok = false;
  try {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 2, 2, 0, gl.RGBA, gl.FLOAT, null);
    if (gl.getError() === gl.NO_ERROR) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      ok =
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE &&
        gl.getError() === gl.NO_ERROR;
    }
  } catch {
    ok = false;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    while (gl.getError() !== gl.NO_ERROR) {
      // drain probe errors
    }
  }
  return ok;
}

// ============================================================================
// GLSL #version 300 es Shaders
// ============================================================================

const SEED_GALAXY_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform float uSeed;
uniform float uMode; // 0 = spiral galaxy, 1 = calm dispersed nebula ring
uniform vec2 uScale;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

void main() {
  vec2 id = floor(gl_FragCoord.xy);
  vec2 h1 = hash22(id + vec2(uSeed * 17.31, uSeed * 9.73));
  vec2 h2 = hash22(id * 1.37 + vec2(uSeed * 41.19 + 7.1, 13.7));
  float h3 = hash12(id * 0.73 + vec2(uSeed * 23.1, 5.3));

  float minSpan = min(uScale.x, uScale.y);

  if (uMode > 0.5) {
    // Calm ambient starfield ring
    float angle = h1.x * 6.2831853;
    float radius = (0.18 + sqrt(h1.y) * 0.72) * minSpan;
    vec2 pos = vec2(cos(angle), sin(angle)) * radius;
    vec2 tangent = vec2(-sin(angle), cos(angle));
    float speed = 0.22 / (sqrt(radius + 0.25));
    vec2 vel = tangent * speed + (h2 - 0.5) * 0.08;
    fragColor = vec4(pos, vel);
    return;
  }

  // Dual-arm logarithmic spiral galaxy + luminous core + outer halo
  float armPick = h3 < 0.44 ? 0.0 : (h3 < 0.88 ? 3.14159265 : 1.5707963);
  bool isHalo = h3 >= 0.88;

  // Radial distribution biased toward vibrant core & sweeping mid-arms
  float rNorm = pow(max(h1.x, 1e-5), isHalo ? 0.55 : 0.78);
  float radius = (0.045 + rNorm * 0.84) * minSpan;

  // Logarithmic spiral twist + Gaussian-like arm spread
  float spread = (h2.x + h2.y - 1.0) * (isHalo ? 1.85 : (0.14 + rNorm * 0.42));
  float spiralTwist = 4.65 * pow(max(rNorm, 1e-5), 0.72);
  float angle = armPick + spiralTwist + spread;

  // Subtle elliptical tilt for cosmic depth
  vec2 pos = vec2(cos(angle), sin(angle)) * radius;
  pos.x *= 1.08;
  pos.y *= 0.94;

  // Keplerian-inspired orbital velocity perpendicular to radius
  float dist = max(length(pos), 0.04);
  vec2 tangent = vec2(-pos.y, pos.x) / dist;
  float orbitalSpeed = sqrt(1.65 / (dist + 0.16)) * (0.82 + 0.26 * h1.y);
  vec2 jitter = (h2 - 0.5) * (0.09 + 0.14 * rNorm);
  vec2 vel = tangent * orbitalSpeed + jitter;

  fragColor = vec4(pos, vel);
}
`;

const PHYSICS_STEP_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uStateTex;
uniform float uDt;
uniform float uTime;
uniform float uGravity;
uniform float uDamping;
uniform float uSwirl;
uniform float uTurbulence;
uniform vec2 uScale;
uniform int uAttractorCount;
uniform vec4 uAttractors[8]; // xy=worldPos, z=signedStrength, w=swirl
uniform vec4 uPointer;       // xy=worldPos, z=signedStrength, w=swirl
uniform vec2 uPointerVel;
uniform vec4 uPulse;         // xy=worldPos, z=intensity, w=ringRadius

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec2 curlField(vec2 p, float t) {
  float eps = 0.045;
  vec2 q = p * 2.1 + vec2(t * 0.22, -t * 0.17);
  float n1 = valueNoise(q + vec2(0.0, eps)) + 0.5 * valueNoise(q * 2.05 - vec2(t * 0.31, eps));
  float n2 = valueNoise(q - vec2(0.0, eps)) + 0.5 * valueNoise(q * 2.05 - vec2(t * 0.31, -eps));
  float n3 = valueNoise(q + vec2(eps, 0.0)) + 0.5 * valueNoise(q * 2.05 + vec2(eps, t * 0.27));
  float n4 = valueNoise(q - vec2(eps, 0.0)) + 0.5 * valueNoise(q * 2.05 - vec2(eps, -t * 0.27));
  return vec2(n1 - n2, -(n3 - n4)) / (2.0 * eps);
}

void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  vec4 state = texelFetch(uStateTex, coord, 0);
  vec2 pos = state.xy;
  vec2 vel = state.zw;

  // NaN / Inf recovery guard
  if (!(pos.x == pos.x) || !(pos.y == pos.y) || !(vel.x == vel.x) || !(vel.y == vel.y)) {
    float ang = hash21(vec2(coord)) * 6.2831853;
    pos = vec2(cos(ang), sin(ang)) * 0.45;
    vel = vec2(-sin(ang), cos(ang)) * 0.5;
  }

  vec2 acc = vec2(0.0);

  // Up to 8 Gravity Attractors / Black Holes / Repulsors
  for (int i = 0; i < 8; i++) {
    if (i >= uAttractorCount) break;
    vec4 att = uAttractors[i];
    vec2 diff = att.xy - pos;
    float distSq = dot(diff, diff);
    float eps = 0.026;
    float invDist = inversesqrt(distSq + eps);
    vec2 dir = diff * invDist;

    float gForce = (uGravity * att.z * 0.85) / (distSq + eps * 1.45);
    gForce = clamp(gForce, -10.0, 10.0);

    vec2 tangent = vec2(-dir.y, dir.x);
    float sForce = (uSwirl * 0.72 + att.w * 0.65) * abs(att.z) / (sqrt(distSq + eps) + 0.16);
    sForce = clamp(sForce, -7.0, 7.0);

    acc += dir * gForce + tangent * sForce;
  }

  // If no attractors exist, keep a subtle central orbital pull so swarm stays luminous
  if (uAttractorCount == 0) {
    float rSq = dot(pos, pos);
    vec2 dir = -pos * inversesqrt(rSq + 0.06);
    vec2 tanDir = vec2(-dir.y, dir.x);
    acc += dir * (uGravity * 0.35 / (rSq + 0.18)) + tanDir * (uSwirl * 0.45);
  }

  // Live Pointer Attractor + Brush Momentum
  if (abs(uPointer.z) > 0.001) {
    vec2 pDiff = uPointer.xy - pos;
    float pDistSq = dot(pDiff, pDiff);
    float pEps = 0.032;
    float pInv = inversesqrt(pDistSq + pEps);
    vec2 pDir = pDiff * pInv;
    vec2 pTan = vec2(-pDir.y, pDir.x);

    float pForce = clamp((uGravity * 1.35 * uPointer.z) / (pDistSq + 0.055), -14.0, 14.0);
    float pSwirl = clamp(uPointer.w * 1.4 / (sqrt(pDistSq + pEps) + 0.15), -9.0, 9.0);
    float brushFalloff = exp(-pDistSq * 7.5);
    acc += pDir * pForce + pTan * pSwirl + uPointerVel * brushFalloff * 9.0;
  }

  // Audio-beat expanding radial shockwave impulse
  if (uPulse.z > 0.002) {
    vec2 sDiff = pos - uPulse.xy;
    float sDist = length(sDiff);
    vec2 sDir = sDist > 0.001 ? (sDiff / sDist) : vec2(1.0, 0.0);
    vec2 sTan = vec2(-sDir.y, sDir.x);
    float ringBand = exp(-pow((sDist - uPulse.w) * 7.5, 2.0));
    float kick = uPulse.z * ringBand * 11.5;
    acc += sDir * kick + sTan * (kick * 0.55);
  }

  // Divergence-free curl-noise turbulence
  if (uTurbulence > 0.001) {
    acc += curlField(pos, uTime) * (uTurbulence * 0.62);
  }

  // Gentle outer cosmic confinement well so particles arc gracefully back
  vec2 normPos = pos / uScale;
  float edgeDist = length(normPos);
  if (edgeDist > 0.92) {
    float pull = (edgeDist - 0.92) * 2.4;
    acc -= normalize(pos) * pull;
  }

  // Symplectic Euler integration with frame-rate-independent damping
  vel += acc * uDt;
  float damp = pow(clamp(uDamping, 0.90, 0.9995), uDt * 60.0);
  vel *= damp;

  float spd = length(vel);
  if (spd > 3.4) {
    vel *= 3.4 / spd;
  }

  pos += vel * uDt;

  // Soft elastic boundary containment outside viewport
  vec2 limit = uScale * 1.24;
  if (pos.x < -limit.x) { pos.x = -limit.x; vel.x = abs(vel.x) * 0.55; }
  else if (pos.x > limit.x) { pos.x = limit.x; vel.x = -abs(vel.x) * 0.55; }
  if (pos.y < -limit.y) { pos.y = -limit.y; vel.y = abs(vel.y) * 0.55; }
  else if (pos.y > limit.y) { pos.y = limit.y; vel.y = -abs(vel.y) * 0.55; }

  fragColor = vec4(pos, vel);
}
`;

const TRAIL_FADE_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTrailTex;
uniform vec2 uTexelSize;
uniform float uFade;

void main() {
  vec3 c = texture(uTrailTex, vUv).rgb;
  // Subtle micro-diffusion keeps starlight trails luminous and silky
  vec3 blur = (
    texture(uTrailTex, vUv + vec2(uTexelSize.x, 0.0)).rgb +
    texture(uTrailTex, vUv - vec2(uTexelSize.x, 0.0)).rgb +
    texture(uTrailTex, vUv + vec2(0.0, uTexelSize.y)).rgb +
    texture(uTrailTex, vUv - vec2(0.0, uTexelSize.y)).rgb
  ) * 0.25;

  vec3 col = mix(c, blur, 0.085) * uFade;
  // Soft HDR compression prevents solid whiteout in ultra-dense cores
  col = col / (1.0 + col * 0.022);
  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

const PARTICLE_POINT_GPU_VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D uStateTex;
uniform int uTexWidth;
uniform vec2 uScale;
uniform float uPointScale;
uniform float uPulseEnergy;
uniform int uDebugMode;
uniform vec3 uPalette[5];

out vec3 vColor;
out float vSpeed;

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

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main() {
  int px = gl_VertexID % uTexWidth;
  int py = gl_VertexID / uTexWidth;
  vec4 pv = texelFetch(uStateTex, ivec2(px, py), 0);

  vec2 pos = pv.xy;
  vec2 vel = pv.zw;
  vec2 clip = pos / uScale;
  gl_Position = vec4(clip, 0.0, 1.0);

  float speed = length(vel);
  float angle = speed > 1e-5 ? atan(vel.y, vel.x) : 0.0;
  float angleNorm = angle * 0.15915494 + 0.5;
  float idHash = fract(sin(float(gl_VertexID) * 12.9898 + 78.233) * 43758.5453);

  vSpeed = speed;
  gl_PointSize = clamp((1.55 + speed * 2.15 + idHash * 1.35 + uPulseEnergy * 0.9) * uPointScale, 1.4, 15.0);

  if (uDebugMode == 2) {
    // Velocity direction color wheel
    float val = clamp(0.45 + speed * 0.55, 0.4, 1.4);
    vColor = hsv2rgb(vec3(angleNorm, 0.92, val));
  } else {
    float speedT = clamp(speed * 0.52, 0.0, 1.0);
    float radialT = clamp(length(pos) * 0.42, 0.0, 1.0);
    float palT = clamp(0.12 + speedT * 0.58 + angleNorm * 0.16 + (1.0 - radialT) * 0.18 + (idHash - 0.5) * 0.14 + uPulseEnergy * 0.12, 0.0, 1.0);
    vec3 col = samplePalette(palT);
    // Hot energetic shimmer for high-velocity particles
    col = mix(col, vec3(1.0, 0.98, 0.95), smoothstep(1.35, 2.8, speed) * 0.48);
    vColor = col * (0.72 + speed * 0.48 + uPulseEnergy * 0.35);
  }
}
`;

const PARTICLE_POINT_CPU_VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in vec4 aPosVel;

uniform vec2 uScale;
uniform float uPointScale;
uniform float uPulseEnergy;
uniform int uDebugMode;
uniform vec3 uPalette[5];

out vec3 vColor;
out float vSpeed;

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

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main() {
  vec2 pos = aPosVel.xy;
  vec2 vel = aPosVel.zw;
  gl_Position = vec4(pos / uScale, 0.0, 1.0);

  float speed = length(vel);
  float angleNorm = (speed > 1e-5 ? atan(vel.y, vel.x) : 0.0) * 0.15915494 + 0.5;
  float idHash = fract(sin(float(gl_VertexID) * 12.9898 + 78.233) * 43758.5453);

  vSpeed = speed;
  gl_PointSize = clamp((2.4 + speed * 2.5 + idHash * 1.6 + uPulseEnergy * 1.1) * uPointScale, 1.8, 16.0);

  if (uDebugMode == 2) {
    vColor = hsv2rgb(vec3(angleNorm, 0.92, clamp(0.45 + speed * 0.55, 0.4, 1.4)));
  } else {
    float palT = clamp(0.15 + clamp(speed * 0.52, 0.0, 1.0) * 0.58 + angleNorm * 0.16 + (idHash - 0.5) * 0.14, 0.0, 1.0);
    vec3 col = samplePalette(palT);
    col = mix(col, vec3(1.0, 0.98, 0.95), smoothstep(1.3, 2.6, speed) * 0.45);
    vColor = col * (0.85 + speed * 0.52 + uPulseEnergy * 0.35);
  }
}
`;

const PARTICLE_POINT_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec3 vColor;
in float vSpeed;
out vec4 fragColor;

uniform float uIntensity;

void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r2 = dot(p, p);
  if (r2 > 0.25) discard;
  float core = exp(-r2 * 28.0);
  float corona = exp(-r2 * 7.2) * 0.36;
  float alpha = (core + corona) * uIntensity;
  fragColor = vec4(vColor * alpha, 1.0);
}
`;

const BEAUTY_COMPOSITE_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTrailTex;
uniform vec2 uScale;
uniform float uTime;
uniform int uAttractorCount;
uniform vec4 uAttractors[8];
uniform vec4 uPointer;
uniform vec4 uPulse;
uniform vec3 uPalette[5];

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

void main() {
  vec2 worldPos = (vUv * 2.0 - 1.0) * uScale;

  // Subtle deep-space cosmic vignette tint
  float rad = length(vUv - 0.5);
  vec3 bg = mix(uPalette[0] * 0.055, vec3(0.005, 0.007, 0.014), smoothstep(0.0, 0.85, rad));

  vec3 trails = texture(uTrailTex, vUv).rgb;
  // Gentle filmic highlight compression so bright cores stay saturated & vibrant
  vec3 col = bg + (trails * 1.18) / (1.0 + trails * 0.16);

  // Luminous Accretion-Ring Halos around Gravity Attractors / Black Holes
  for (int i = 0; i < 8; i++) {
    if (i >= uAttractorCount) break;
    vec4 att = uAttractors[i];
    vec2 d = worldPos - att.xy;
    float r = length(d);
    float ang = atan(d.y, d.x);

    bool isRepel = att.z < 0.0;
    bool isOrbit = abs(att.w) > 0.75;

    if (isRepel) {
      // Radiant white-cyan repulsor pulse core
      float coreGlow = exp(-r * 28.0) * 0.95;
      float wave = exp(-abs(r - fract(uTime * 0.65 + float(i) * 0.25) * 0.16) * 52.0) * 0.45;
      float ring = exp(-pow((r - 0.048) * 55.0, 2.0)) * 0.6;
      vec3 repCol = mix(uPalette[2], vec3(0.95, 0.98, 1.0), 0.5);
      col += repCol * (coreGlow + ring + wave);
    } else if (isOrbit) {
      // Orbital resonance ring with spinning phase modulation
      float spin = 0.62 + 0.38 * sin(ang * 4.0 - uTime * 3.8 + float(i));
      float innerRing = exp(-pow((r - 0.042) * 65.0, 2.0)) * spin * 0.82;
      float outerRing = exp(-pow((r - 0.088) * 42.0, 2.0)) * (0.55 + 0.45 * sin(ang * 6.0 + uTime * 2.4)) * 0.36;
      float halo = exp(-r * 13.0) * 0.22;
      col += mix(uPalette[1], uPalette[3], 0.55) * (innerRing + outerRing + halo);
    } else {
      // Gravitational Black Hole Event Horizon + Swirling Accretion Disk
      float shadowMask = smoothstep(0.015, 0.032, r);
      col *= mix(0.18, 1.0, shadowMask);

      float spin = 0.65 + 0.35 * sin(ang * 3.0 - uTime * 3.4 + r * 28.0 + float(i) * 1.7);
      float photonRing = exp(-pow((r - 0.030) * 85.0, 2.0)) * (0.95 + 0.45 * spin);
      float accretion = exp(-pow((r - 0.056) * 26.0, 2.0)) * spin * 0.52;
      float outerLens = exp(-pow((r - 0.115) * 34.0, 2.0)) * 0.16;

      vec3 ringCol = mix(uPalette[3], uPalette[4], clamp(spin, 0.0, 1.0));
      vec3 haloCol = mix(uPalette[1], uPalette[2], 0.6);
      col += ringCol * photonRing * 0.9 + mix(ringCol, haloCol, 0.45) * accretion + haloCol * outerLens;
    }
  }

  // Subtle pointer gravitational aura when dragging
  if (abs(uPointer.z) > 0.01) {
    float pr = length(worldPos - uPointer.xy);
    float pRing = exp(-pow((pr - 0.055) * 44.0, 2.0)) * 0.38;
    float pGlow = exp(-pr * 18.0) * 0.22;
    vec3 pCol = uPointer.z < 0.0 ? uPalette[4] : uPalette[2];
    col += pCol * (pRing + pGlow) * clamp(abs(uPointer.z), 0.0, 1.2);
  }

  // Expanding audio-beat shockwave ring
  if (uPulse.z > 0.005) {
    float sr = length(worldPos - uPulse.xy);
    float ring = exp(-pow((sr - uPulse.w) * 22.0, 2.0));
    float innerFade = smoothstep(0.0, 0.06, sr);
    vec3 pulseCol = mix(uPalette[2], uPalette[4], 0.55);
    col += pulseCol * ring * innerFade * uPulse.z * 0.62;
  }

  fragColor = vec4(col, 1.0);
}
`;

const FIELD_HEATMAP_FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTrailTex;
uniform vec2 uScale;
uniform float uTime;
uniform float uGravity;
uniform float uTurbulence;
uniform int uAttractorCount;
uniform vec4 uAttractors[8];
uniform vec4 uPointer;
uniform vec3 uPalette[5];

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

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec2 worldPos = (vUv * 2.0 - 1.0) * uScale;

  // Gravitational potential phi = sum(-G*m / sqrt(r^2 + eps))
  float phi = 0.0;
  vec2 grad = vec2(0.0);
  float wellMarkers = 0.0;

  for (int i = 0; i < 8; i++) {
    if (i >= uAttractorCount) break;
    vec4 att = uAttractors[i];
    vec2 diff = worldPos - att.xy;
    float d2 = dot(diff, diff);
    float invR = inversesqrt(d2 + 0.032);
    phi += uGravity * att.z * invR;
    grad += -diff * (uGravity * att.z * invR * invR * invR);
    wellMarkers += exp(-pow((sqrt(d2) - 0.035) * 70.0, 2.0));
  }

  if (abs(uPointer.z) > 0.005) {
    vec2 pDiff = worldPos - uPointer.xy;
    float pd2 = dot(pDiff, pDiff);
    float pInvR = inversesqrt(pd2 + 0.045);
    phi += uGravity * uPointer.z * 1.1 * pInvR;
  }

  // Add subtle turbulence streamfunction contribution
  float stream = valueNoise(worldPos * 2.1 + vec2(uTime * 0.22, -uTime * 0.17));
  phi += (stream - 0.5) * uTurbulence * 0.65;

  // Normalize potential into vibrant heatmap range
  float absPhi = abs(phi);
  float heatT = 1.0 - exp(-absPhi * 0.42);
  vec3 baseCol = samplePalette(clamp(heatT, 0.0, 1.0)) * (0.28 + 0.68 * heatT);

  // Crisp anti-aliased equipotential contour lines
  float freq = 3.2;
  float v = phi * freq;
  float fw = max(fwidth(v), 0.015);
  float line = 1.0 - smoothstep(0.0, fw * 1.35, abs(fract(v - 0.5) - 0.5));
  float majorV = phi * (freq * 0.25);
  float majorFw = max(fwidth(majorV), 0.01);
  float majorLine = 1.0 - smoothstep(0.0, majorFw * 1.5, abs(fract(majorV - 0.5) - 0.5));

  vec3 contourCol = phi >= 0.0 ? mix(uPalette[3], vec3(1.0), 0.45) : mix(uPalette[1], vec3(0.85, 0.95, 1.0), 0.45);
  vec3 col = baseCol + contourCol * (line * 0.42 + majorLine * 0.52);

  // Subtle gradient magnitude glow + attractor crosshairs + ghostly particle overlay
  float gradGlow = clamp(length(grad) * 0.06, 0.0, 0.35);
  col += uPalette[4] * (gradGlow * 0.4 + wellMarkers * 0.85);
  col += texture(uTrailTex, vUv).rgb * 0.32;

  fragColor = vec4(col, 1.0);
}
`;

// ============================================================================
// ParticleEngine Class
// ============================================================================

export class ParticleEngine {
  constructor(glCtx) {
    this.glCtx = glCtx;
    this.gl = glCtx.gl;
    this.tier = glCtx.tier || 'medium';

    const gl = this.gl;
    this.width = Math.max(2, gl.drawingBufferWidth || 512);
    this.height = Math.max(2, gl.drawingBufferHeight || 512);
    this.scaleX = 1.0;
    this.scaleY = 1.0;
    this._updateAspect();

    // Determine GPU float state support vs CPU fallback
    const rgbaFmt = glCtx.formats && glCtx.formats.rgba;
    const hasFloatFormat = Boolean(
      glCtx.supportsFloatFBO &&
      rgbaFmt &&
      (rgbaFmt.type === gl.FLOAT || rgbaFmt.type === gl.HALF_FLOAT)
    );
    this.useGPUState = hasFloatFormat;

    if (this.useGPUState) {
      if (this.tier === 'high') {
        this.texW = 256;
        this.texH = 256;
      } else if (this.tier === 'medium') {
        this.texW = 128;
        this.texH = 128;
      } else {
        this.texW = 96;
        this.texH = 96;
      }
      this.particleCount = this.texW * this.texH;
      // Prefer RGBA32F for sub-pixel orbital stability if framebuffer-complete
      const can32F = probeRGBA32F(gl);
      this.stateFormat = can32F
        ? { internalFormat: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT }
        : rgbaFmt;
    } else {
      this.texW = 64;
      this.texH = 64;
      this.particleCount = CPU_PARTICLE_COUNT;
      this.cpuData = new Float32Array(this.particleCount * 4);
    }

    // Visual trail format & safe filter
    this.visualFormat = rgbaFmt || {
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
    };
    const isFloatVisual =
      this.visualFormat.type === gl.FLOAT || this.visualFormat.type === gl.HALF_FLOAT;
    this.visualFilter = !isFloatVisual || glCtx.linearFiltering ? gl.LINEAR : gl.NEAREST;

    // Pre-allocated uniform arrays (zero per-frame GC)
    this.paletteFlat = new Float32Array(15);
    this.attractorUniformData = new Float32Array(MAX_ATTRACTORS * 4);

    // Simulation state
    this.attractors = [];
    this.binaryOrbitEnabled = true;
    this.simTime = 0;
    this.seedCounter = 1.0;
    this.energy = 0.35;
    this.pointer = {
      wx: 0,
      wy: 0,
      vx: 0,
      vy: 0,
      strength: 0,
      swirl: 0.4,
      mode: 'attract',
    };
    this.pulseState = {
      wx: 0,
      wy: 0,
      intensity: 0,
      radius: 0,
    };

    // Shared fullscreen quad
    this.quad = createQuadRenderer(gl);

    // Compile programs
    this.trailFadeProg = createProgram(gl, FULLSCREEN_VERT, TRAIL_FADE_FRAG);
    this.compositeProg = createProgram(gl, FULLSCREEN_VERT, BEAUTY_COMPOSITE_FRAG);
    this.fieldProg = createProgram(gl, FULLSCREEN_VERT, FIELD_HEATMAP_FRAG);

    if (this.useGPUState) {
      this.seedProg = createProgram(gl, FULLSCREEN_VERT, SEED_GALAXY_FRAG);
      this.physicsProg = createProgram(gl, FULLSCREEN_VERT, PHYSICS_STEP_FRAG);
      this.pointProg = createProgram(gl, PARTICLE_POINT_GPU_VERT, PARTICLE_POINT_FRAG);
      this.emptyVAO = gl.createVertexArray();
      this.stateFBO = createDoubleFBO(gl, this.texW, this.texH, this.stateFormat, gl.NEAREST);
    } else {
      this.pointProg = createProgram(gl, PARTICLE_POINT_CPU_VERT, PARTICLE_POINT_FRAG);
      this.cpuVAO = gl.createVertexArray();
      this.cpuVBO = gl.createBuffer();
      gl.bindVertexArray(this.cpuVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cpuVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.cpuData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }

    // Cache array uniform locations safely across drivers
    this.locs = {
      physAttractors: this.physicsProg ? getUniformLoc(gl, this.physicsProg, 'uAttractors') : null,
      pointPalette: getUniformLoc(gl, this.pointProg, 'uPalette'),
      compAttractors: getUniformLoc(gl, this.compositeProg, 'uAttractors'),
      compPalette: getUniformLoc(gl, this.compositeProg, 'uPalette'),
      fieldAttractors: getUniformLoc(gl, this.fieldProg, 'uAttractors'),
      fieldPalette: getUniformLoc(gl, this.fieldProg, 'uPalette'),
    };

    // Trail double-FBO
    this.trailFBO = createDoubleFBO(gl, this.width, this.height, this.visualFormat, this.visualFilter);
    this._clearTrailFBO();
  }

  _updateAspect() {
    const aspect = clamp(this.width / Math.max(1, this.height), 0.25, 4.0);
    if (aspect >= 1.0) {
      this.scaleX = aspect;
      this.scaleY = 1.0;
    } else {
      this.scaleX = 1.0;
      this.scaleY = 1.0 / aspect;
    }
  }

  _normToWorld(nx, ny) {
    return {
      wx: (nx * 2.0 - 1.0) * this.scaleX,
      wy: (1.0 - ny * 2.0) * this.scaleY,
    };
  }

  _clearTrailFBO() {
    const gl = this.gl;
    if (!this.trailFBO) return;
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.trailFBO.read.fbo);
    gl.viewport(0, 0, this.trailFBO.width, this.trailFBO.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.trailFBO.write.fbo);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _packAttractors() {
    const count = Math.min(this.attractors.length, MAX_ATTRACTORS);
    for (let i = 0; i < count; i++) {
      const att = this.attractors[i];
      let wx;
      let wy;
      if (att.orbital && this.binaryOrbitEnabled) {
        const ang = att.baseAngle + this.simTime * 0.32;
        const minSpan = Math.min(this.scaleX, this.scaleY);
        wx = Math.cos(ang) * att.orbitRadius * minSpan;
        wy = Math.sin(ang) * att.orbitRadius * minSpan;
      } else {
        const p = this._normToWorld(att.x, att.y);
        wx = p.wx;
        wy = p.wy;
      }
      this.attractorUniformData[i * 4] = wx;
      this.attractorUniformData[i * 4 + 1] = wy;
      this.attractorUniformData[i * 4 + 2] = att.strength;
      this.attractorUniformData[i * 4 + 3] = att.swirl;
    }
    return count;
  }

  _seedParticles(calmMode = false) {
    this.seedCounter += 1.37;
    if (this.useGPUState) {
      const gl = this.gl;
      gl.disable(gl.BLEND);
      this.seedProg.use();
      gl.uniform1f(getUniformLoc(gl, this.seedProg, 'uSeed'), this.seedCounter);
      gl.uniform1f(getUniformLoc(gl, this.seedProg, 'uMode'), calmMode ? 1.0 : 0.0);
      gl.uniform2f(getUniformLoc(gl, this.seedProg, 'uScale'), this.scaleX, this.scaleY);
      this.quad.blit(this.stateFBO.read, false);
      this.quad.blit(this.stateFBO.write, false);
    } else {
      const minSpan = Math.min(this.scaleX, this.scaleY);
      const data = this.cpuData;
      for (let i = 0; i < this.particleCount; i++) {
        const h1 = Math.random();
        const h2 = Math.random();
        const h3 = Math.random();
        let px;
        let py;
        let vx;
        let vy;
        if (calmMode) {
          const angle = h1 * Math.PI * 2;
          const radius = (0.18 + Math.sqrt(h2) * 0.72) * minSpan;
          px = Math.cos(angle) * radius;
          py = Math.sin(angle) * radius;
          const spd = 0.24 / Math.sqrt(radius + 0.25);
          vx = -Math.sin(angle) * spd;
          vy = Math.cos(angle) * spd;
        } else {
          const armPick = h3 < 0.44 ? 0 : h3 < 0.88 ? Math.PI : Math.PI * 0.5;
          const isHalo = h3 >= 0.88;
          const rNorm = Math.pow(h1, isHalo ? 0.55 : 0.78);
          const radius = (0.045 + rNorm * 0.84) * minSpan;
          const spread = (Math.random() + Math.random() - 1.0) * (isHalo ? 1.85 : 0.14 + rNorm * 0.42);
          const angle = armPick + 4.65 * Math.pow(rNorm, 0.72) + spread;
          px = Math.cos(angle) * radius * 1.08;
          py = Math.sin(angle) * radius * 0.94;
          const dist = Math.max(Math.hypot(px, py), 0.04);
          const spd = Math.sqrt(1.65 / (dist + 0.16)) * (0.82 + 0.26 * h2);
          vx = (-py / dist) * spd + (Math.random() - 0.5) * 0.12;
          vy = (px / dist) * spd + (Math.random() - 0.5) * 0.12;
        }
        const idx = i * 4;
        data[idx] = px;
        data[idx + 1] = py;
        data[idx + 2] = vx;
        data[idx + 3] = vy;
      }
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cpuVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.cpuData);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
  }

  _stepCPU(dt, gravity, damping, swirl, turbulence, attCount) {
    const data = this.cpuData;
    const atts = this.attractorUniformData;
    const damp = Math.pow(clamp(damping, 0.9, 0.9995), dt * 60.0);
    const ptr = this.pointer;
    const pls = this.pulseState;
    const limX = this.scaleX * 1.24;
    const limY = this.scaleY * 1.24;
    const t = this.simTime;

    for (let i = 0; i < this.particleCount; i++) {
      const idx = i * 4;
      let px = data[idx];
      let py = data[idx + 1];
      let vx = data[idx + 2];
      let vy = data[idx + 3];
      let ax = 0;
      let ay = 0;

      for (let a = 0; a < attCount; a++) {
        const dx = atts[a * 4] - px;
        const dy = atts[a * 4 + 1] - py;
        const st = atts[a * 4 + 2];
        const sw = atts[a * 4 + 3];
        const d2 = dx * dx + dy * dy;
        const eps = 0.026;
        const invR = 1.0 / Math.sqrt(d2 + eps);
        const dirX = dx * invR;
        const dirY = dy * invR;
        const gF = clamp((gravity * st * 0.85) / (d2 + eps * 1.45), -10.0, 10.0);
        const sF = clamp(((swirl * 0.72 + sw * 0.65) * Math.abs(st)) / (Math.sqrt(d2 + eps) + 0.16), -7.0, 7.0);
        ax += dirX * gF - dirY * sF;
        ay += dirY * gF + dirX * sF;
      }

      if (attCount === 0) {
        const r2 = px * px + py * py;
        const invR = 1.0 / Math.sqrt(r2 + 0.06);
        const dirX = -px * invR;
        const dirY = -py * invR;
        ax += dirX * (gravity * 0.35 / (r2 + 0.18)) - dirY * (swirl * 0.45);
        ay += dirY * (gravity * 0.35 / (r2 + 0.18)) + dirX * (swirl * 0.45);
      }

      if (Math.abs(ptr.strength) > 0.001) {
        const dx = ptr.wx - px;
        const dy = ptr.wy - py;
        const d2 = dx * dx + dy * dy;
        const invR = 1.0 / Math.sqrt(d2 + 0.032);
        const dirX = dx * invR;
        const dirY = dy * invR;
        const pF = clamp((gravity * 1.35 * ptr.strength) / (d2 + 0.055), -14.0, 14.0);
        const pS = clamp((ptr.swirl * 1.4) / (Math.sqrt(d2 + 0.032) + 0.15), -9.0, 9.0);
        const falloff = Math.exp(-d2 * 7.5);
        ax += dirX * pF - dirY * pS + ptr.vx * falloff * 9.0;
        ay += dirY * pF + dirX * pS + ptr.vy * falloff * 9.0;
      }

      if (pls.intensity > 0.002) {
        const dx = px - pls.wx;
        const dy = py - pls.wy;
        const dist = Math.hypot(dx, dy) + 1e-4;
        const band = Math.exp(-Math.pow((dist - pls.radius) * 7.5, 2));
        const kick = pls.intensity * band * 11.5;
        const dirX = dx / dist;
        const dirY = dy / dist;
        ax += dirX * kick - dirY * (kick * 0.55);
        ay += dirY * kick + dirX * (kick * 0.55);
      }

      if (turbulence > 0.001) {
        ax += Math.sin(py * 3.1 + t * 0.7) * Math.cos(px * 2.3 - t * 0.5) * turbulence * 0.9;
        ay += Math.cos(px * 3.1 - t * 0.6) * Math.sin(py * 2.3 + t * 0.4) * turbulence * 0.9;
      }

      const nx = px / this.scaleX;
      const ny = py / this.scaleY;
      const edgeDist = Math.hypot(nx, ny);
      if (edgeDist > 0.92) {
        const pull = (edgeDist - 0.92) * 2.4;
        const r = Math.hypot(px, py) + 1e-4;
        ax -= (px / r) * pull;
        ay -= (py / r) * pull;
      }

      vx = (vx + ax * dt) * damp;
      vy = (vy + ay * dt) * damp;
      const spd = Math.hypot(vx, vy);
      if (spd > 3.4) {
        vx *= 3.4 / spd;
        vy *= 3.4 / spd;
      }
      px += vx * dt;
      py += vy * dt;

      if (px < -limX) { px = -limX; vx = Math.abs(vx) * 0.55; }
      else if (px > limX) { px = limX; vx = -Math.abs(vx) * 0.55; }
      if (py < -limY) { py = -limY; vy = Math.abs(vy) * 0.55; }
      else if (py > limY) { py = limY; vy = -Math.abs(vy) * 0.55; }

      data[idx] = px;
      data[idx + 1] = py;
      data[idx + 2] = vx;
      data[idx + 3] = vy;
    }

    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cpuVBO);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.cpuData);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  _drawParticles(targetFBO, debugMode, pointScale, intensity) {
    const gl = this.gl;
    const fboHandle = targetFBO ? targetFBO.fbo : null;
    const vpW = targetFBO ? targetFBO.width : gl.drawingBufferWidth;
    const vpH = targetFBO ? targetFBO.height : gl.drawingBufferHeight;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fboHandle);
    gl.viewport(0, 0, vpW, vpH);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    this.pointProg.use();
    if (this.useGPUState) {
      this.stateFBO.read.attach(0);
      gl.uniform1i(getUniformLoc(gl, this.pointProg, 'uStateTex'), 0);
      gl.uniform1i(getUniformLoc(gl, this.pointProg, 'uTexWidth'), this.texW);
    }
    gl.uniform2f(getUniformLoc(gl, this.pointProg, 'uScale'), this.scaleX, this.scaleY);
    gl.uniform1f(getUniformLoc(gl, this.pointProg, 'uPointScale'), pointScale);
    gl.uniform1f(getUniformLoc(gl, this.pointProg, 'uPulseEnergy'), this.pulseState.intensity);
    gl.uniform1i(getUniformLoc(gl, this.pointProg, 'uDebugMode'), debugMode);
    gl.uniform1f(getUniformLoc(gl, this.pointProg, 'uIntensity'), intensity);
    if (this.locs.pointPalette) {
      gl.uniform3fv(this.locs.pointPalette, this.paletteFlat);
    }

    gl.bindVertexArray(this.useGPUState ? this.emptyVAO : this.cpuVAO);
    gl.drawArrays(gl.POINTS, 0, this.particleCount);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  resize(w, h) {
    const nw = Math.max(2, Math.floor(w || 2));
    const nh = Math.max(2, Math.floor(h || 2));
    if (nw === this.width && nh === this.height) return;
    this.width = nw;
    this.height = nh;
    this._updateAspect();

    if (this.trailFBO) {
      this.trailFBO.dispose();
    }
    this.trailFBO = createDoubleFBO(
      this.gl,
      this.width,
      this.height,
      this.visualFormat,
      this.visualFilter
    );
    this._clearTrailFBO();
  }

  addAttractor(normX, normY, mode = 'attract') {
    const m = ATTRACTOR_PRESETS[mode] ? mode : 'attract';
    const preset = ATTRACTOR_PRESETS[m];
    if (this.attractors.length >= MAX_ATTRACTORS) {
      this.attractors.shift();
    }
    this.attractors.push({
      x: clamp(normX, 0.04, 0.96),
      y: clamp(normY, 0.04, 0.96),
      mode: m,
      strength: preset.strength,
      swirl: preset.swirl,
      orbital: false,
    });
    this.energy = Math.min(1.0, this.energy + 0.16);
  }

  clearAttractors() {
    this.attractors = [];
    this.binaryOrbitEnabled = false;
  }

  getAttractors() {
    return this.attractors.map((a) => ({
      x: a.x,
      y: a.y,
      mode: a.mode,
      strength: a.strength,
      swirl: a.swirl,
    }));
  }

  splat(x, y, dx, dy, colorRGB, radius, options = {}) {
    const { wx, wy } = this._normToWorld(x, y);
    const dvx = (dx || 0) * 2.0 * this.scaleX;
    const dvy = -(dy || 0) * 2.0 * this.scaleY;
    const mode = options?.attractorMode || options?.mode || this.pointer.mode || 'attract';
    const preset = ATTRACTOR_PRESETS[mode] || ATTRACTOR_PRESETS.attract;
    const isDown = options?.isDown !== false;
    const gain = isDown ? 1.25 : 0.42;

    this.pointer.wx = wx;
    this.pointer.wy = wy;
    this.pointer.vx = clamp(dvx * (isDown ? 26.0 : 12.0), -3.2, 3.2);
    this.pointer.vy = clamp(dvy * (isDown ? 26.0 : 12.0), -3.2, 3.2);
    this.pointer.strength = preset.strength * gain;
    this.pointer.swirl = preset.swirl * gain;
    this.pointer.mode = mode;

    const dragMag = Math.hypot(dx || 0, dy || 0);
    this.energy = Math.min(1.0, this.energy + clamp(dragMag * (isDown ? 6.0 : 2.5) + (isDown ? 0.05 : 0.01), 0.01, 0.25));
  }

  pulse(x = 0.5, y = 0.5, intensity = 1.0, paletteColors) {
    const { wx, wy } = this._normToWorld(x, y);
    this.pulseState.wx = wx;
    this.pulseState.wy = wy;
    this.pulseState.intensity = clamp(Math.max(this.pulseState.intensity, intensity), 0.15, 1.8);
    this.pulseState.radius = 0.02;
    this.energy = Math.min(1.0, this.energy + clamp(intensity * 0.28, 0.08, 0.42));
    if (paletteColors) {
      fillPaletteFlat(this.paletteFlat, paletteColors);
    }
  }

  clear() {
    this.attractors = [];
    this.binaryOrbitEnabled = false;
    this.pointer.strength = 0;
    this.pulseState.intensity = 0;
    this._clearTrailFBO();
    this._seedParticles(true);
    this.energy = 0.18;
  }

  seedInitial(paletteColors) {
    this._clearTrailFBO();
    this.binaryOrbitEnabled = true;
    // Dual binary orbital core attractors for iconic swirling spiral galaxy
    this.attractors = [
      {
        x: 0.42,
        y: 0.5,
        mode: 'attract',
        strength: 1.05,
        swirl: 0.36,
        orbital: true,
        baseAngle: 0.0,
        orbitRadius: 0.19,
      },
      {
        x: 0.58,
        y: 0.5,
        mode: 'attract',
        strength: 0.95,
        swirl: 0.36,
        orbital: true,
        baseAngle: Math.PI,
        orbitRadius: 0.19,
      },
    ];
    this.pointer.strength = 0;
    this.pulseState.wx = 0;
    this.pulseState.wy = 0;
    this.pulseState.intensity = 0.45;
    this.pulseState.radius = 0.08;
    this._seedParticles(false);
    this.energy = 0.52;

    // Warm-start trails with 4 brief evolution ticks so frame 1 is instantly radiant
    const dummyState = {
      palette: 'bioluminescent',
      debugPass: 'beauty',
      sim: {
        particleGravity: 1.15,
        particleDamping: 0.992,
        particleSwirl: 0.45,
        particleTrail: 0.92,
        particleTurbulence: 0.35,
        particleAttractorMode: 'attract',
      },
    };
    fillPaletteFlat(this.paletteFlat, paletteColors, 'bioluminescent');
    for (let i = 0; i < 4; i++) {
      this.step(0.016, this.simTime + 0.016, dummyState, null, this.paletteFlat);
      this._renderTrailTick(0.016, dummyState);
    }
  }

  _renderTrailTick(dt, state) {
    const gl = this.gl;
    const trailParam = state?.sim?.particleTrail ?? 0.92;
    const fade = Math.pow(clamp(trailParam, 0.55, 0.988), dt * 60.0);

    gl.disable(gl.BLEND);
    this.trailFadeProg.use();
    this.trailFBO.read.attach(0);
    gl.uniform1i(getUniformLoc(gl, this.trailFadeProg, 'uTrailTex'), 0);
    gl.uniform2f(
      getUniformLoc(gl, this.trailFadeProg, 'uTexelSize'),
      1.0 / this.trailFBO.width,
      1.0 / this.trailFBO.height
    );
    gl.uniform1f(getUniformLoc(gl, this.trailFadeProg, 'uFade'), fade);
    this.quad.blit(this.trailFBO.write, false);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    // Scale point size & brightness inversely with particle count so every tier looks lush
    const dprScale = clamp(Math.min(this.width, this.height) / 720, 0.72, 1.65);
    const densityGain = Math.sqrt(16384 / this.particleCount);
    const pointScale = dprScale * clamp(densityGain * 0.9, 0.78, 1.5);
    const intensity = clamp(0.24 * densityGain, 0.14, 0.44);

    this._drawParticles(this.trailFBO.write, 0, pointScale, intensity);
    this.trailFBO.swap();
  }

  step(dt, time, state, modValues, paletteColors) {
    const safeDt = clamp(dt || 0.016, 0.001, 0.045);
    this.simTime += safeDt;
    this.lastDt = safeDt;

    const sim = state?.sim || {};
    const gravity = modValues?.particleGravity ?? sim.particleGravity ?? 1.15;
    const swirl = modValues?.particleSwirl ?? sim.particleSwirl ?? 0.45;
    const damping = sim.particleDamping ?? 0.992;
    const turbulence = sim.particleTurbulence ?? 0.35;
    this.pointer.mode = sim.particleAttractorMode || 'attract';

    fillPaletteFlat(this.paletteFlat, paletteColors, state?.palette);

    const attCount = this._packAttractors();

    if (this.useGPUState) {
      const gl = this.gl;
      gl.disable(gl.BLEND);
      this.physicsProg.use();
      this.stateFBO.read.attach(0);
      gl.uniform1i(getUniformLoc(gl, this.physicsProg, 'uStateTex'), 0);
      gl.uniform1f(getUniformLoc(gl, this.physicsProg, 'uDt'), safeDt);
      gl.uniform1f(getUniformLoc(gl, this.physicsProg, 'uTime'), this.simTime);
      gl.uniform1f(getUniformLoc(gl, this.physicsProg, 'uGravity'), gravity);
      gl.uniform1f(getUniformLoc(gl, this.physicsProg, 'uDamping'), damping);
      gl.uniform1f(getUniformLoc(gl, this.physicsProg, 'uSwirl'), swirl);
      gl.uniform1f(getUniformLoc(gl, this.physicsProg, 'uTurbulence'), turbulence);
      gl.uniform2f(getUniformLoc(gl, this.physicsProg, 'uScale'), this.scaleX, this.scaleY);
      gl.uniform1i(getUniformLoc(gl, this.physicsProg, 'uAttractorCount'), attCount);
      if (this.locs.physAttractors) {
        gl.uniform4fv(this.locs.physAttractors, this.attractorUniformData);
      }
      gl.uniform4f(
        getUniformLoc(gl, this.physicsProg, 'uPointer'),
        this.pointer.wx,
        this.pointer.wy,
        this.pointer.strength,
        this.pointer.swirl
      );
      gl.uniform2f(
        getUniformLoc(gl, this.physicsProg, 'uPointerVel'),
        this.pointer.vx,
        this.pointer.vy
      );
      gl.uniform4f(
        getUniformLoc(gl, this.physicsProg, 'uPulse'),
        this.pulseState.wx,
        this.pulseState.wy,
        this.pulseState.intensity,
        this.pulseState.radius
      );

      this.quad.blit(this.stateFBO.write, false);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.stateFBO.swap();
    } else {
      this._stepCPU(safeDt, gravity, damping, swirl, turbulence, attCount);
    }

    // Decay transient pointer & beat shockwave smoothly
    const ptrDecay = Math.exp(-safeDt * 6.5);
    this.pointer.strength *= ptrDecay;
    this.pointer.vx *= ptrDecay;
    this.pointer.vy *= ptrDecay;

    if (this.pulseState.intensity > 0.001) {
      this.pulseState.radius += safeDt * 1.45;
      this.pulseState.intensity *= Math.exp(-safeDt * 2.85);
      if (this.pulseState.intensity < 0.002) {
        this.pulseState.intensity = 0;
      }
    }

    // Smooth energy telemetry for modulation matrix
    const baseline = clamp(
      0.16 + Math.abs(gravity) * 0.14 + Math.abs(swirl) * 0.12 + turbulence * 0.15 + this.pulseState.intensity * 0.4,
      0.08,
      1.0
    );
    this.energy += (baseline - this.energy) * Math.min(1.0, safeDt * 3.5);
  }

  render(targetFBO, state, modValues, paletteColors) {
    const gl = this.gl;
    const debugKey = state?.debugPass || 'beauty';
    const debugMode = DEBUG_MODE_MAP[debugKey] ?? 0;
    const dt = this.lastDt || 0.016;

    fillPaletteFlat(this.paletteFlat, paletteColors, state?.palette);
    const attCount = this._packAttractors();

    // Always advance trail buffer when in beauty or field so switching passes is instant
    if (debugMode === 0 || debugMode === 1) {
      this._renderTrailTick(dt, state);
    }

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    if (debugMode === 0) {
      // Beauty: luminous starlight trails + black hole accretion halos + shockwave ring
      this.compositeProg.use();
      this.trailFBO.read.attach(0);
      gl.uniform1i(getUniformLoc(gl, this.compositeProg, 'uTrailTex'), 0);
      gl.uniform2f(getUniformLoc(gl, this.compositeProg, 'uScale'), this.scaleX, this.scaleY);
      gl.uniform1f(getUniformLoc(gl, this.compositeProg, 'uTime'), this.simTime);
      gl.uniform1i(getUniformLoc(gl, this.compositeProg, 'uAttractorCount'), attCount);
      if (this.locs.compAttractors) {
        gl.uniform4fv(this.locs.compAttractors, this.attractorUniformData);
      }
      gl.uniform4f(
        getUniformLoc(gl, this.compositeProg, 'uPointer'),
        this.pointer.wx,
        this.pointer.wy,
        this.pointer.strength,
        this.pointer.swirl
      );
      gl.uniform4f(
        getUniformLoc(gl, this.compositeProg, 'uPulse'),
        this.pulseState.wx,
        this.pulseState.wy,
        this.pulseState.intensity,
        this.pulseState.radius
      );
      if (this.locs.compPalette) {
        gl.uniform3fv(this.locs.compPalette, this.paletteFlat);
      }
      this.quad.blit(targetFBO, false);
    } else if (debugMode === 1) {
      // Field: gravitational potential heatmap + anti-aliased equipotential contour lines
      const sim = state?.sim || {};
      const gravity = modValues?.particleGravity ?? sim.particleGravity ?? 1.15;
      const turbulence = sim.particleTurbulence ?? 0.35;

      this.fieldProg.use();
      this.trailFBO.read.attach(0);
      gl.uniform1i(getUniformLoc(gl, this.fieldProg, 'uTrailTex'), 0);
      gl.uniform2f(getUniformLoc(gl, this.fieldProg, 'uScale'), this.scaleX, this.scaleY);
      gl.uniform1f(getUniformLoc(gl, this.fieldProg, 'uTime'), this.simTime);
      gl.uniform1f(getUniformLoc(gl, this.fieldProg, 'uGravity'), gravity);
      gl.uniform1f(getUniformLoc(gl, this.fieldProg, 'uTurbulence'), turbulence);
      gl.uniform1i(getUniformLoc(gl, this.fieldProg, 'uAttractorCount'), attCount);
      if (this.locs.fieldAttractors) {
        gl.uniform4fv(this.locs.fieldAttractors, this.attractorUniformData);
      }
      gl.uniform4f(
        getUniformLoc(gl, this.fieldProg, 'uPointer'),
        this.pointer.wx,
        this.pointer.wy,
        this.pointer.strength,
        this.pointer.swirl
      );
      if (this.locs.fieldPalette) {
        gl.uniform3fv(this.locs.fieldPalette, this.paletteFlat);
      }
      this.quad.blit(targetFBO, false);
    } else {
      // Normals (velocity direction wheel) or Raw (crisp un-trailed particle cloud)
      const fboHandle = targetFBO ? targetFBO.fbo : null;
      const vpW = targetFBO ? targetFBO.width : gl.drawingBufferWidth;
      const vpH = targetFBO ? targetFBO.height : gl.drawingBufferHeight;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboHandle);
      gl.viewport(0, 0, vpW, vpH);
      gl.clearColor(0.012, 0.014, 0.022, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const dprScale = clamp(Math.min(vpW, vpH) / 720, 0.72, 1.65);
      const densityGain = Math.sqrt(16384 / this.particleCount);
      const pointScale = dprScale * clamp(densityGain * 0.9, 0.8, 1.55);
      const intensity = clamp(0.32 * densityGain, 0.18, 0.58);
      this._drawParticles(targetFBO, debugMode, pointScale, intensity);
    }
  }

  getEnergy() {
    return clamp(this.energy, 0.0, 1.0);
  }

  getStats() {
    if (!this.useGPUState) {
      return { label: 'N-Body CPU', resolution: '4K pts' };
    }
    const k = this.particleCount >= 10000
      ? `${Math.round(this.particleCount / 1000)}K pts`
      : `${(this.particleCount / 1000).toFixed(1)}K pts`;
    return { label: 'N-Body GPU', resolution: k };
  }

  dispose() {
    const gl = this.gl;
    if (this.seedProg) this.seedProg.dispose();
    if (this.physicsProg) this.physicsProg.dispose();
    if (this.trailFadeProg) this.trailFadeProg.dispose();
    if (this.pointProg) this.pointProg.dispose();
    if (this.compositeProg) this.compositeProg.dispose();
    if (this.fieldProg) this.fieldProg.dispose();
    if (this.stateFBO) this.stateFBO.dispose();
    if (this.trailFBO) this.trailFBO.dispose();
    if (this.quad?.dispose) this.quad.dispose();
    if (this.emptyVAO) gl.deleteVertexArray(this.emptyVAO);
    if (this.cpuVAO) gl.deleteVertexArray(this.cpuVAO);
    if (this.cpuVBO) gl.deleteBuffer(this.cpuVBO);
  }
}
