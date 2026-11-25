import {
  FULLSCREEN_VERT,
  createProgram,
  createFBO,
  createDoubleFBO,
  createQuadRenderer,
  getPaletteColors,
  getPaletteFlatArray
} from './webgl-utils.js';

// Builds the common GLSL ES 3.00 header with compile-time flags for byte-encoded
// signed storage (RGBA8 fallback) and manual bilinear sampling (no linear float filter).
function buildGlslHeader(useByteEncode, useManualFilter) {
  const lines = [
    '#version 300 es',
    'precision highp float;',
    'precision highp sampler2D;'
  ];

  if (useByteEncode) {
    lines.push('#define USE_BYTE_ENCODE 1');
  } else {
    lines.push('#define USE_BYTE_ENCODE 0');
  }

  if (useManualFilter) {
    lines.push('#define MANUAL_FILTERING 1');
  } else {
    lines.push('#define MANUAL_FILTERING 0');
  }

  // Exact byte 128/255 bias ensures zero encodes and decodes with zero drift in UNORM8.
  lines.push(`
const float ZERO_BIAS = 128.0 / 255.0;
const float VEL_RANGE = 8.0;
const float SCALAR_RANGE = 16.0;
const float DYE_RANGE = 2.5;

vec2 encodeVel(vec2 v) {
#if USE_BYTE_ENCODE
  return clamp(v / VEL_RANGE * 0.5 + ZERO_BIAS, 0.0, 1.0);
#else
  return v;
#endif
}

vec2 decodeVel(vec2 t) {
#if USE_BYTE_ENCODE
  return (t - ZERO_BIAS) * (2.0 * VEL_RANGE);
#else
  return t;
#endif
}

float encodeScalar(float s) {
#if USE_BYTE_ENCODE
  return clamp(s / SCALAR_RANGE * 0.5 + ZERO_BIAS, 0.0, 1.0);
#else
  return s;
#endif
}

float decodeScalar(float t) {
#if USE_BYTE_ENCODE
  return (t - ZERO_BIAS) * (2.0 * SCALAR_RANGE);
#else
  return t;
#endif
}

vec3 encodeDye(vec3 c) {
#if USE_BYTE_ENCODE
  return clamp(c / DYE_RANGE, 0.0, 1.0);
#else
  return c;
#endif
}

vec3 decodeDye(vec3 t) {
#if USE_BYTE_ENCODE
  return t * DYE_RANGE;
#else
  return t;
#endif
}

vec4 sampleField(sampler2D sam, vec2 uv, vec2 texelSize) {
#if MANUAL_FILTERING
  vec2 st = uv / texelSize - 0.5;
  vec2 iuv = floor(st);
  vec2 fuv = fract(st);
  vec4 a = texture(sam, (iuv + vec2(0.5, 0.5)) * texelSize);
  vec4 b = texture(sam, (iuv + vec2(1.5, 0.5)) * texelSize);
  vec4 c = texture(sam, (iuv + vec2(0.5, 1.5)) * texelSize);
  vec4 d = texture(sam, (iuv + vec2(1.5, 1.5)) * texelSize);
  return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
#else
  return texture(sam, uv);
#endif
}
`);

  return lines.join('\n');
}

// Shared smooth 5-stop palette interpolation helper for GLSL display shaders.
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

// Builds all Navier-Stokes fragment shader sources configured for the active GPU mode.
function buildFluidShaders(useByteEncode, useManualFilter) {
  const header = buildGlslHeader(useByteEncode, useManualFilter);

  const copyFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform vec2 uTexelSize;

void main() {
  fragColor = sampleField(uTexture, vUv, uTexelSize);
}
`;

  // Clears or scales a field; uMode: 0 = raw fill uValue, 1 = scale signed scalar,
  // 2 = scale signed vec2, 3 = scale dye RGB.
  const clearFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTexture;
uniform float uScale;
uniform vec4 uFill;
uniform int uMode;

void main() {
  if (uMode == 0) {
    fragColor = uFill;
    return;
  }
  vec4 raw = texture(uTexture, vUv);
  if (uMode == 1) {
    float s = decodeScalar(raw.x) * uScale;
    fragColor = vec4(encodeScalar(s), 0.0, 0.0, 1.0);
    return;
  }
  if (uMode == 2) {
    vec2 v = decodeVel(raw.xy) * uScale;
    fragColor = vec4(encodeVel(v), 0.0, 1.0);
    return;
  }
  vec3 c = decodeDye(raw.rgb) * uScale;
  fragColor = vec4(encodeDye(c), 1.0);
}
`;

  // Multi-mode splat shader:
  // uTargetType: 0 = velocity (signed vec2), 1 = dye (HDR RGB), 2 = obstacle mask (0..1)
  // uSplatMode:  0 = directional Gaussian splat, 1 = radial vortex shockwave ring
  const splatFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTarget;
uniform sampler2D uObstacle;
uniform vec2 uPoint;
uniform vec3 uColor;
uniform vec2 uForce;
uniform float uRadius;
uniform float uAspect;
uniform float uIntensity;
uniform float uSpinSign;
uniform int uTargetType;
uniform int uSplatMode;
uniform float uObstacleValue;

void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspect;
  float dist2 = dot(p, p);
  float r = sqrt(dist2);

  if (uTargetType == 2) {
    float existing = texture(uTarget, vUv).x;
    float edgeSoft = max(uRadius * 0.22, 0.004);
    float mask = 1.0 - smoothstep(uRadius - edgeSoft, uRadius + edgeSoft, r);
    float nextVal = mix(existing, uObstacleValue, mask);
    fragColor = vec4(clamp(nextVal, 0.0, 1.0), 0.0, 0.0, 1.0);
    return;
  }

  float obs = texture(uObstacle, vUv).x;
  float fluidMask = 1.0 - smoothstep(0.35, 0.65, obs);

  float safeRad = max(uRadius, 0.002);
  float shape = 0.0;
  vec2 velImpulse = vec2(0.0);

  if (uSplatMode == 0) {
    shape = exp(-dist2 / (safeRad * safeRad));
    velImpulse = uForce * shape;
  } else {
    float ringCenter = safeRad * 0.55;
    float ringWidth = max(safeRad * 0.34, 0.006);
    float ringDiff = (r - ringCenter) / ringWidth;
    shape = exp(-(ringDiff * ringDiff));
    float coreGlow = exp(-dist2 / (safeRad * safeRad * 0.65)) * 0.45;
    vec2 radDir = p / (r + 0.0005);
    vec2 tangDir = vec2(-radDir.y, radDir.x) * uSpinSign;
    velImpulse = (radDir * 0.9 + tangDir * 1.15) * shape * uIntensity;
    shape = max(shape, coreGlow);
  }

  vec4 baseRaw = texture(uTarget, vUv);

  if (uTargetType == 0) {
    vec2 baseVel = decodeVel(baseRaw.xy);
    vec2 nextVel = (baseVel + velImpulse) * fluidMask;
    float maxSpeed = 28.0;
#if USE_BYTE_ENCODE
    maxSpeed = VEL_RANGE * 0.95;
#endif
    float spd = length(nextVel);
    if (spd > maxSpeed) {
      nextVel = nextVel * (maxSpeed / spd);
    }
    fragColor = vec4(encodeVel(nextVel), 0.0, 1.0);
    return;
  }

  vec3 baseDye = decodeDye(baseRaw.rgb);
  vec3 addedDye = uColor * shape * uIntensity * fluidMask;
  vec3 nextDye = baseDye + addedDye;
  // Soft HDR shoulder prevents runaway white-out while retaining vivid luminous bloom.
  nextDye = min(nextDye, vec3(3.2));
  fragColor = vec4(encodeDye(nextDye), 1.0);
}
`;

  // Computes scalar 2D vorticity (curl = dVy/dx - dVx/dy).
  const curlFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uObstacle;
uniform vec2 uTexelSize;

void main() {
  float obs = texture(uObstacle, vUv).x;
  if (obs > 0.5) {
    fragColor = vec4(encodeScalar(0.0), 0.0, 0.0, 1.0);
    return;
  }

  float vL = decodeVel(texture(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).xy).y;
  float vR = decodeVel(texture(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).xy).y;
  float vB = decodeVel(texture(uVelocity, vUv - vec2(0.0, uTexelSize.y)).xy).x;
  float vT = decodeVel(texture(uVelocity, vUv + vec2(0.0, uTexelSize.y)).xy).x;

  float vorticity = 0.5 * ((vR - vL) - (vT - vB));
  fragColor = vec4(encodeScalar(vorticity), 0.0, 0.0, 1.0);
}
`;

  // Applies vorticity confinement force and subtle divergence-free ambient flow drift.
  const vorticityFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform sampler2D uObstacle;
uniform vec2 uTexelSize;
uniform float uCurlStrength;
uniform float uDt;
uniform float uTime;
uniform float uAmbientDrift;

void main() {
  float obs = texture(uObstacle, vUv).x;
  float fluidMask = 1.0 - smoothstep(0.42, 0.58, obs);
  if (fluidMask <= 0.001) {
    fragColor = vec4(encodeVel(vec2(0.0)), 0.0, 1.0);
    return;
  }

  float cL = decodeScalar(texture(uCurl, vUv - vec2(uTexelSize.x, 0.0)).x);
  float cR = decodeScalar(texture(uCurl, vUv + vec2(uTexelSize.x, 0.0)).x);
  float cB = decodeScalar(texture(uCurl, vUv - vec2(0.0, uTexelSize.y)).x);
  float cT = decodeScalar(texture(uCurl, vUv + vec2(0.0, uTexelSize.y)).x);
  float cC = decodeScalar(texture(uCurl, vUv).x);

  // N x omega for 2D vorticity confinement: (d|w|/dy, -d|w|/dx) normalized * curl * strength.
  vec2 grad = vec2(abs(cR) - abs(cL), abs(cT) - abs(cB));
  float gradLen = length(grad) + 0.0001;
  vec2 normGrad = grad / gradLen;
  vec2 force = vec2(normGrad.y, -normGrad.x) * cC * uCurlStrength;

  // Subtle incompressible stream-function ambient drift keeps vortices gracefully alive.
  if (uAmbientDrift > 0.0001) {
    float px = vUv.x * 6.2831853 + uTime * 0.23;
    float py = vUv.y * 6.2831853 - uTime * 0.19;
    vec2 ambient = vec2(
      cos(py) * sin(px * 0.5 + uTime * 0.17) + 0.5 * sin(py * 2.0 - uTime * 0.31),
      -sin(px) * cos(py * 0.5 - uTime * 0.14) + 0.5 * cos(px * 2.0 + uTime * 0.27)
    );
    // Fade ambient drift smoothly near viewport edges.
    vec2 edge = smoothstep(vec2(0.0), vec2(0.12), vUv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - vUv);
    force += ambient * uAmbientDrift * edge.x * edge.y;
  }

  vec2 vel = decodeVel(texture(uVelocity, vUv).xy);
  vel += force * uDt;
  vel *= fluidMask;

  float maxSpeed = 28.0;
#if USE_BYTE_ENCODE
  maxSpeed = VEL_RANGE * 0.95;
#endif
  float spd = length(vel);
  if (spd > maxSpeed) {
    vel = vel * (maxSpeed / spd);
  }

  fragColor = vec4(encodeVel(vel), 0.0, 1.0);
}
`;

  // Computes velocity divergence with solid wall and obstacle no-slip reflection.
  const divergenceFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uObstacle;
uniform vec2 uTexelSize;

void main() {
  float obsC = texture(uObstacle, vUv).x;
  if (obsC > 0.5) {
    fragColor = vec4(encodeScalar(0.0), 0.0, 0.0, 1.0);
    return;
  }

  vec2 uvL = vUv - vec2(uTexelSize.x, 0.0);
  vec2 uvR = vUv + vec2(uTexelSize.x, 0.0);
  vec2 uvB = vUv - vec2(0.0, uTexelSize.y);
  vec2 uvT = vUv + vec2(0.0, uTexelSize.y);

  vec2 velC = decodeVel(texture(uVelocity, vUv).xy);
  float vL = decodeVel(texture(uVelocity, uvL).xy).x;
  float vR = decodeVel(texture(uVelocity, uvR).xy).x;
  float vB = decodeVel(texture(uVelocity, uvB).xy).y;
  float vT = decodeVel(texture(uVelocity, uvT).xy).y;

  if (uvL.x < 0.0 || texture(uObstacle, uvL).x > 0.5) {
    vL = -velC.x;
  }
  if (uvR.x > 1.0 || texture(uObstacle, uvR).x > 0.5) {
    vR = -velC.x;
  }
  if (uvB.y < 0.0 || texture(uObstacle, uvB).x > 0.5) {
    vB = -velC.y;
  }
  if (uvT.y > 1.0 || texture(uObstacle, uvT).x > 0.5) {
    vT = -velC.y;
  }

  float div = 0.5 * ((vR - vL) + (vT - vB));
  fragColor = vec4(encodeScalar(div), 0.0, 0.0, 1.0);
}
`;

  // Jacobi Poisson pressure solver with Neumann boundary condition at solid obstacles.
  const pressureFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform sampler2D uObstacle;
uniform vec2 uTexelSize;

void main() {
  float obsC = texture(uObstacle, vUv).x;
  if (obsC > 0.5) {
    fragColor = vec4(encodeScalar(0.0), 0.0, 0.0, 1.0);
    return;
  }

  vec2 uvL = vUv - vec2(uTexelSize.x, 0.0);
  vec2 uvR = vUv + vec2(uTexelSize.x, 0.0);
  vec2 uvB = vUv - vec2(0.0, uTexelSize.y);
  vec2 uvT = vUv + vec2(0.0, uTexelSize.y);

  float pC = decodeScalar(texture(uPressure, vUv).x);
  float pL = decodeScalar(texture(uPressure, uvL).x);
  float pR = decodeScalar(texture(uPressure, uvR).x);
  float pB = decodeScalar(texture(uPressure, uvB).x);
  float pT = decodeScalar(texture(uPressure, uvT).x);

  if (texture(uObstacle, uvL).x > 0.5) {
    pL = pC;
  }
  if (texture(uObstacle, uvR).x > 0.5) {
    pR = pC;
  }
  if (texture(uObstacle, uvB).x > 0.5) {
    pB = pC;
  }
  if (texture(uObstacle, uvT).x > 0.5) {
    pT = pC;
  }

  float div = decodeScalar(texture(uDivergence, vUv).x);
  float nextP = (pL + pR + pB + pT - div) * 0.25;
  fragColor = vec4(encodeScalar(nextP), 0.0, 0.0, 1.0);
}
`;

  // Subtracts pressure gradient from velocity field to enforce divergence-free flow.
  const gradSubFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPressure;
uniform sampler2D uVelocity;
uniform sampler2D uObstacle;
uniform vec2 uTexelSize;

void main() {
  float obsC = texture(uObstacle, vUv).x;
  if (obsC > 0.5) {
    fragColor = vec4(encodeVel(vec2(0.0)), 0.0, 1.0);
    return;
  }

  vec2 uvL = vUv - vec2(uTexelSize.x, 0.0);
  vec2 uvR = vUv + vec2(uTexelSize.x, 0.0);
  vec2 uvB = vUv - vec2(0.0, uTexelSize.y);
  vec2 uvT = vUv + vec2(0.0, uTexelSize.y);

  float pC = decodeScalar(texture(uPressure, vUv).x);
  float pL = decodeScalar(texture(uPressure, uvL).x);
  float pR = decodeScalar(texture(uPressure, uvR).x);
  float pB = decodeScalar(texture(uPressure, uvB).x);
  float pT = decodeScalar(texture(uPressure, uvT).x);

  if (texture(uObstacle, uvL).x > 0.5) {
    pL = pC;
  }
  if (texture(uObstacle, uvR).x > 0.5) {
    pR = pC;
  }
  if (texture(uObstacle, uvB).x > 0.5) {
    pB = pC;
  }
  if (texture(uObstacle, uvT).x > 0.5) {
    pT = pC;
  }

  vec2 vel = decodeVel(texture(uVelocity, vUv).xy);
  vel -= 0.5 * vec2(pR - pL, pT - pB);
  fragColor = vec4(encodeVel(vel), 0.0, 1.0);
}
`;

  // Semi-Lagrangian advection for both velocity (uIsVelocity == 1) and dye (0).
  const advectFrag = `${header}
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform sampler2D uObstacle;
uniform vec2 uVelTexelSize;
uniform vec2 uSrcTexelSize;
uniform vec2 uAdvectScale;
uniform float uDt;
uniform float uDecay;
uniform int uIsVelocity;

void main() {
  float obs = texture(uObstacle, vUv).x;
  if (uIsVelocity == 1) {
    if (obs > 0.5) {
      fragColor = vec4(encodeVel(vec2(0.0)), 0.0, 1.0);
      return;
    }
    vec2 vel = decodeVel(sampleField(uVelocity, vUv, uVelTexelSize).xy);
    vec2 backUv = clamp(vUv - vel * uAdvectScale * uDt, vec2(0.001), vec2(0.999));
    float backObs = texture(uObstacle, backUv).x;
    vec2 traced = decodeVel(sampleField(uSource, backUv, uSrcTexelSize).xy);
    traced *= (1.0 - smoothstep(0.4, 0.6, backObs));
    vec2 result = traced * uDecay;
    fragColor = vec4(encodeVel(result), 0.0, 1.0);
    return;
  }

  vec2 vel = decodeVel(sampleField(uVelocity, vUv, uVelTexelSize).xy);
  vec2 backUv = clamp(vUv - vel * uAdvectScale * uDt, vec2(0.0005), vec2(0.9995));
  vec3 tracedDye = decodeDye(sampleField(uSource, backUv, uSrcTexelSize).rgb);
  float obsAtten = mix(1.0, 0.84, smoothstep(0.45, 0.65, obs));
  vec3 resultDye = tracedDye * uDecay * obsAtten;
  // Gently prevent lingering denormal dust near zero.
  resultDye = max(resultDye - vec3(0.00015), vec3(0.0));
  fragColor = vec4(encodeDye(resultDye), 1.0);
}
`;

  // Iridescent Specular Fluid Display Shader supporting beauty, field, normals, and raw debug views.
  const displayFrag = `${header}
${GLSL_PALETTE_HELPER}

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uDye;
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
uniform sampler2D uObstacle;
uniform vec2 uDyeTexelSize;
uniform vec2 uSimTexelSize;
uniform float uSpecular;
uniform float uTime;
uniform int uDebugMode;

float dyeLum(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 hsvToRgb(vec3 c) {
  vec4 k = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + k.xyz) * 6.0 - k.www);
  return c.z * mix(k.xxx, clamp(p - k.xxx, 0.0, 1.0), c.y);
}

void main() {
  vec3 dyeC = decodeDye(sampleField(uDye, vUv, uDyeTexelSize).rgb);
  vec2 vel = decodeVel(sampleField(uVelocity, vUv, uSimTexelSize).xy);
  float curlVal = decodeScalar(sampleField(uCurl, vUv, uSimTexelSize).x);
  float presVal = decodeScalar(sampleField(uPressure, vUv, uSimTexelSize).x);
  float divVal = decodeScalar(sampleField(uDivergence, vUv, uSimTexelSize).x);
  float obsC = sampleField(uObstacle, vUv, uSimTexelSize).x;

  // Compute smooth fluid surface normal from dye luminance + vorticity crest.
  vec2 stepUv = uDyeTexelSize * 1.5;
  float hL = dyeLum(decodeDye(sampleField(uDye, vUv - vec2(stepUv.x, 0.0), uDyeTexelSize).rgb));
  float hR = dyeLum(decodeDye(sampleField(uDye, vUv + vec2(stepUv.x, 0.0), uDyeTexelSize).rgb));
  float hB = dyeLum(decodeDye(sampleField(uDye, vUv - vec2(0.0, stepUv.y), uDyeTexelSize).rgb));
  float hT = dyeLum(decodeDye(sampleField(uDye, vUv + vec2(0.0, stepUv.y), uDyeTexelSize).rgb));

  float slopeScale = 3.2 + uSpecular * 2.2;
  vec3 normal = normalize(vec3((hL - hR) * slopeScale, (hB - hT) * slopeScale, 1.0));

  // Debug Pass 1: Velocity vector direction & speed magnitude false-color heatmap.
  if (uDebugMode == 1) {
    float speed = length(vel);
    float angle = atan(vel.y, vel.x) / 6.2831853 + 0.5;
    vec3 dirColor = hsvToRgb(vec3(fract(angle), 0.85, 1.0));
    vec3 palMag = samplePalette(clamp(speed * 0.22, 0.0, 1.0));
    float energy = 1.0 - exp(-speed * 0.65);
    float contour = 0.85 + 0.15 * sin(speed * 18.0 - uTime * 3.0);
    vec3 col = mix(uPalette[0] * 0.2, mix(dirColor, palMag, 0.45) * contour, energy);
    if (obsC > 0.45) {
      float hatch = step(0.5, fract((vUv.x + vUv.y) * 48.0));
      col = mix(vec3(0.12, 0.14, 0.18), uPalette[3] * 0.55, hatch * 0.35);
    }
    fragColor = vec4(col, 1.0);
    return;
  }

  // Debug Pass 2: RGB surface normals overlaid with vorticity curl filaments.
  if (uDebugMode == 2) {
    vec3 nCol = normal * 0.5 + 0.5;
    float curlMag = clamp(abs(curlVal) * 0.25, 0.0, 1.0);
    vec3 curlTint = curlVal >= 0.0 ? vec3(0.15, 0.95, 1.0) : vec3(1.0, 0.2, 0.65);
    vec3 col = mix(nCol * 0.72, curlTint * 1.25, curlMag * 0.68);
    if (obsC > 0.45) {
      col = vec3(0.08, 0.1, 0.14) + vec3(0.25, 0.6, 0.9) * smoothstep(0.45, 0.62, obsC) * (1.0 - smoothstep(0.62, 0.82, obsC));
    }
    fragColor = vec4(col, 1.0);
    return;
  }

  // Debug Pass 3: Scientific pressure & divergence field with iso-pressure contours.
  if (uDebugMode == 3) {
    float pNorm = clamp(presVal * 0.35, -1.0, 1.0);
    vec3 negCol = vec3(0.05, 0.42, 0.98);
    vec3 posCol = vec3(1.0, 0.48, 0.12);
    vec3 baseP = pNorm >= 0.0 ? mix(vec3(0.03, 0.04, 0.07), posCol, pNorm) : mix(vec3(0.03, 0.04, 0.07), negCol, -pNorm);
    float isoLine = 1.0 - smoothstep(0.0, 0.09, abs(fract(presVal * 2.4) - 0.5));
    float divGlow = clamp(abs(divVal) * 0.8, 0.0, 1.0);
    vec3 col = baseP + vec3(0.9, 0.96, 1.0) * isoLine * 0.28 + vec3(0.2, 1.0, 0.6) * divGlow * 0.55;
    if (obsC > 0.45) {
      col = vec3(0.14, 0.16, 0.22);
    }
    fragColor = vec4(col, 1.0);
    return;
  }

  // Beauty Pass (0): Deep liquid obsidian base + iridescent specular fluid + sculptural obstacles.
  float lum = dyeLum(dyeC);
  float speed = length(vel);
  float curlAmt = abs(curlVal);
  float fluidPresence = smoothstep(0.015, 0.35, lum);

  // Subtle deep ambient backdrop tinted by palette shadow stop so shadows feel rich.
  float radVignette = length(vUv - 0.5);
  vec3 bgBase = uPalette[0] * 0.16 + vec3(0.010, 0.013, 0.022);
  bgBase *= (1.12 - radVignette * 0.38);

  // Blend splatted RGB dye with subtle palette iridescence driven by flow shear and luminance.
  float iridPhase = clamp(lum * 0.58 + speed * 0.09 + curlAmt * 0.06, 0.0, 1.0);
  vec3 palTone = samplePalette(iridPhase);
  vec3 richFluid = mix(dyeC, palTone * (lum * 1.35 + 0.12), 0.26);

  // Multi-directional Blinn-Phong specular sheen + Fresnel grazing rim tinting.
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 keyLight = normalize(vec3(0.46 + 0.12 * cos(uTime * 0.3), 0.68 + 0.10 * sin(uTime * 0.25), 0.86));
  vec3 rimLight = normalize(vec3(-0.68, -0.38, 0.62));

  vec3 halfKey = normalize(keyLight + viewDir);
  vec3 halfRim = normalize(rimLight + viewDir);

  float diffKey = max(dot(normal, keyLight), 0.0);
  float specTight = pow(max(dot(normal, halfKey), 0.0001), 44.0);
  float specBroad = pow(max(dot(normal, halfKey), 0.0001), 10.0);
  float specRim = pow(max(dot(normal, halfRim), 0.0001), 22.0);
  float fresnel = pow(clamp(1.0 - max(normal.z, 0.0), 0.0001, 1.0), 2.6);

  vec3 iridRimColor = samplePalette(fract(0.55 + fresnel * 0.42 + curlAmt * 0.04 + uTime * 0.015));
  vec3 keyTint = mix(vec3(1.0), uPalette[4], 0.38);
  vec3 rimTint = mix(uPalette[3], uPalette[2], 0.4);

  vec3 litFluid = richFluid * (0.76 + 0.36 * diffKey);
  litFluid += keyTint * (specTight * 1.15 + specBroad * 0.26) * uSpecular * fluidPresence;
  litFluid += rimTint * specRim * 0.55 * uSpecular * fluidPresence;
  litFluid += iridRimColor * fresnel * (0.45 + 0.55 * uSpecular) * fluidPresence;

  // Subtle velocity-shear plasma shimmer along vigorous vortex filaments.
  float shearGlow = smoothstep(0.35, 2.2, curlAmt) * fluidPresence;
  litFluid += uPalette[4] * shearGlow * 0.22;

  vec3 finalCol = bgBase + litFluid;

  // Sculptural obsidian obstacle rendering with luminous shear-reactive bevel rim.
  if (obsC > 0.01) {
    vec2 oStep = uSimTexelSize * 1.4;
    float oL = sampleField(uObstacle, vUv - vec2(oStep.x, 0.0), uSimTexelSize).x;
    float oR = sampleField(uObstacle, vUv + vec2(oStep.x, 0.0), uSimTexelSize).x;
    float oB = sampleField(uObstacle, vUv - vec2(0.0, oStep.y), uSimTexelSize).x;
    float oT = sampleField(uObstacle, vUv + vec2(0.0, oStep.y), uSimTexelSize).x;

    vec2 oGrad = vec2(oL - oR, oB - oT);
    float edgeStrength = clamp(length(oGrad) * 3.6, 0.0, 1.0);
    vec3 oNorm = normalize(vec3(oGrad * 4.5, 1.0));
    float oSpec = pow(max(dot(oNorm, halfKey), 0.0001), 32.0);

    vec3 obsBody = mix(vec3(0.025, 0.032, 0.048), uPalette[1] * 0.22, 0.45) + uPalette[4] * oSpec * 0.45;
    float shearBoost = 0.75 + clamp(speed * 0.55 + lum * 0.4, 0.0, 1.4);
    vec3 obsRimGlow = mix(uPalette[3], uPalette[4], 0.5) * edgeStrength * shearBoost * 1.35;

    float bodyMask = smoothstep(0.35, 0.62, obsC);
    finalCol = mix(finalCol, obsBody, bodyMask) + obsRimGlow;
  }

  fragColor = vec4(max(finalCol, vec3(0.0)), 1.0);
}
`;

  return {
    copyFrag,
    clearFrag,
    splatFrag,
    curlFrag,
    vorticityFrag,
    divergenceFrag,
    pressureFrag,
    gradSubFrag,
    advectFrag,
    displayFrag
  };
}

// Safely resolves a uniform location, supporting both `name` and `name[0]` array keys.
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

// Normalizes paletteColors input (Float32Array(15), 5x[r,g,b] array, or undefined)
// into a Float32Array(15) for uniform3fv upload and an array of 5 [r,g,b] stops.
function resolvePaletteData(paletteColors, paletteId, scratchFloatArray) {
  if (paletteColors instanceof Float32Array && paletteColors.length >= 15) {
    const stops = [];
    for (let i = 0; i < 5; i++) {
      const base = i * 3;
      stops.push([paletteColors[base], paletteColors[base + 1], paletteColors[base + 2]]);
    }
    return { flat: paletteColors, stops };
  }

  if (Array.isArray(paletteColors) && paletteColors.length >= 5 && Array.isArray(paletteColors[0])) {
    for (let i = 0; i < 5; i++) {
      const stop = paletteColors[i];
      const base = i * 3;
      scratchFloatArray[base] = stop[0];
      scratchFloatArray[base + 1] = stop[1];
      scratchFloatArray[base + 2] = stop[2];
    }
    return { flat: scratchFloatArray, stops: paletteColors };
  }

  // Fallback to palette registry using active paletteId.
  const safeId = paletteId || 'bioluminescent';
  const flat = getPaletteFlatArray(safeId);
  const stops = getPaletteColors(safeId);
  return { flat, stops };
}

// Maps debugPass string ('beauty' | 'field' | 'normals' | 'raw') to shader integer ID.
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

// Computes aspect-ratio-preserving texture dimensions clamped safely to GPU limits.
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
      width: Math.max(32, Math.min(longSide, cap)),
      height: Math.max(32, Math.min(shortSide, cap))
    };
  }
  return {
    width: Math.max(32, Math.min(shortSide, cap)),
    height: Math.max(32, Math.min(longSide, cap))
  };
}

/**
 * Real-time GPU 2D Eulerian Navier-Stokes Fluid Dynamics Solver with
 * vorticity confinement, Jacobi pressure projection, solid sculptural obstacles,
 * and iridescent specular surface rendering.
 */
export class FluidEngine {
  constructor(glCtx) {
    this.glCtx = glCtx;
    this.gl = glCtx.gl;
    this.tier = glCtx.tier || 'medium';
    this.supportsFloatFBO = Boolean(glCtx.supportsFloatFBO);
    this.linearFiltering = Boolean(glCtx.linearFiltering);
    this.maxTextureSize = glCtx.maxTextureSize || 2048;

    const useByteEncode = !this.supportsFloatFBO;
    const useManualFilter = !this.linearFiltering;
    this.useByteEncode = useByteEncode;
    this.filter = this.linearFiltering ? this.gl.LINEAR : this.gl.NEAREST;

    this.quad = createQuadRenderer(this.gl);

    const sources = buildFluidShaders(useByteEncode, useManualFilter);
    this.programs = {
      copy: createProgram(this.gl, FULLSCREEN_VERT, sources.copyFrag),
      clear: createProgram(this.gl, FULLSCREEN_VERT, sources.clearFrag),
      splat: createProgram(this.gl, FULLSCREEN_VERT, sources.splatFrag),
      curl: createProgram(this.gl, FULLSCREEN_VERT, sources.curlFrag),
      vorticity: createProgram(this.gl, FULLSCREEN_VERT, sources.vorticityFrag),
      divergence: createProgram(this.gl, FULLSCREEN_VERT, sources.divergenceFrag),
      pressure: createProgram(this.gl, FULLSCREEN_VERT, sources.pressureFrag),
      gradSub: createProgram(this.gl, FULLSCREEN_VERT, sources.gradSubFrag),
      advect: createProgram(this.gl, FULLSCREEN_VERT, sources.advectFrag),
      display: createProgram(this.gl, FULLSCREEN_VERT, sources.displayFrag)
    };

    this.paletteUniformLoc = resolveUniform(this.gl, this.programs.display, 'uPalette');
    this._paletteScratch = new Float32Array(15);

    this.viewportWidth = Math.max(this.gl.drawingBufferWidth || 1280, 1);
    this.viewportHeight = Math.max(this.gl.drawingBufferHeight || 720, 1);
    this.aspect = this.viewportWidth / this.viewportHeight;

    this.simWidth = 0;
    this.simHeight = 0;
    this.dyeWidth = 0;
    this.dyeHeight = 0;

    this.velocity = null;
    this.dye = null;
    this.divergence = null;
    this.curl = null;
    this.pressure = null;
    this.obstacle = null;

    this._energy = 0.45;
    this._time = 0.0;
    this._pulseIndex = 0;
    this._ambientTimer = 0.0;
    this._cleared = false;
    this._paintObstacles = false;
    this._lastPaletteId = 'bioluminescent';
    this._lastSplatRadius = 0.28;
    this._lastCurl = 32.0;
    this._lastDissipation = 0.985;
    this._lastVelDissipation = 0.982;
    this._lastPressureIters = 20;

    this._initFBOs(this.viewportWidth, this.viewportHeight);
    this.clear();
  }

  // Resolves base simulation and dye resolutions for the active GPU performance tier.
  _getTierResolutions() {
    if (this.tier === 'high') {
      return { simBase: 256, dyeBase: 1024 };
    }
    if (this.tier === 'low') {
      return { simBase: 128, dyeBase: 512 };
    }
    return { simBase: 192, dyeBase: 512 };
  }

  // Ensures consistent 2D full-screen pass WebGL state so sibling engines cannot leak blend/depth state.
  _prepareGLState() {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
  }

  // Unbinds texture slots to guarantee zero WebGL framebuffer/texture feedback-loop warnings.
  _unbindTextures(slotCount) {
    const gl = this.gl;
    for (let slot = slotCount - 1; slot >= 0; slot--) {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  // Copies an existing FBO into a target FBO using the copy shader.
  _copyFBO(srcFBO, dstFBO) {
    const gl = this.gl;
    const prog = this.programs.copy;
    prog.use();
    srcFBO.attach(0);
    gl.uniform1i(prog.uniforms.uTexture, 0);
    gl.uniform2f(prog.uniforms.uTexelSize, 1.0 / srcFBO.width, 1.0 / srcFBO.height);
    this.quad.blit(dstFBO);
    this._unbindTextures(1);
  }

  // Resizes a DoubleFBO while preserving its current field contents.
  _resizeDoubleFBO(oldDouble, width, height, fmtObj, filter) {
    const nextDouble = createDoubleFBO(this.gl, width, height, fmtObj, filter);
    if (oldDouble) {
      this._copyFBO(oldDouble.read, nextDouble.write);
      nextDouble.swap();
      oldDouble.dispose();
    }
    return nextDouble;
  }

  // Allocates or resizes all Navier-Stokes simulation render targets.
  _initFBOs(width, height) {
    const gl = this.gl;
    const formats = this.glCtx.formats;
    const tierRes = this._getTierResolutions();

    const simDim = computeAspectResolution(tierRes.simBase, width, height, this.maxTextureSize);
    const dyeDim = computeAspectResolution(tierRes.dyeBase, width, height, this.maxTextureSize);

    const isSameSim = (simDim.width === this.simWidth && simDim.height === this.simHeight);
    const isSameDye = (dyeDim.width === this.dyeWidth && dyeDim.height === this.dyeHeight);
    if (isSameSim && isSameDye && this.velocity !== null) {
      return;
    }

    this._prepareGLState();

    this.simWidth = simDim.width;
    this.simHeight = simDim.height;
    this.dyeWidth = dyeDim.width;
    this.dyeHeight = dyeDim.height;

    const velFormat = formats.rg || formats.rgba;
    const dyeFormat = formats.rgba;
    const scalarFormat = formats.r || formats.rgba;

    this.velocity = this._resizeDoubleFBO(this.velocity, this.simWidth, this.simHeight, velFormat, this.filter);
    this.dye = this._resizeDoubleFBO(this.dye, this.dyeWidth, this.dyeHeight, dyeFormat, this.filter);
    this.pressure = this._resizeDoubleFBO(this.pressure, this.simWidth, this.simHeight, scalarFormat, gl.NEAREST);
    this.obstacle = this._resizeDoubleFBO(this.obstacle, this.simWidth, this.simHeight, scalarFormat, this.filter);

    if (this.divergence) {
      this.divergence.dispose();
    }
    if (this.curl) {
      this.curl.dispose();
    }
    this.divergence = createFBO(gl, this.simWidth, this.simHeight, scalarFormat, gl.NEAREST);
    this.curl = createFBO(gl, this.simWidth, this.simHeight, scalarFormat, gl.NEAREST);
  }

  // Clears a single FBO directly via gl.clearColor without binding any texture samplers.
  _fillFBO(targetFBO, r, g, b, a) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO.fbo);
    gl.viewport(0, 0, targetFBO.width, targetFBO.height);
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // Resizes simulation and dye buffers while keeping aspect ratio aligned with the viewport.
  resize(w, h) {
    this.viewportWidth = Math.max(w || 1, 1);
    this.viewportHeight = Math.max(h || 1, 1);
    this.aspect = this.viewportWidth / this.viewportHeight;
    this._initFBOs(this.viewportWidth, this.viewportHeight);
  }

  // Clears velocity, dye, pressure, curl, divergence, and obstacle fields cleanly.
  clear() {
    this._prepareGLState();

    const zeroSigned = this.useByteEncode ? (128.0 / 255.0) : 0.0;

    this._fillFBO(this.velocity.read, zeroSigned, zeroSigned, 0.0, 1.0);
    this._fillFBO(this.velocity.write, zeroSigned, zeroSigned, 0.0, 1.0);
    this._fillFBO(this.pressure.read, zeroSigned, 0.0, 0.0, 1.0);
    this._fillFBO(this.pressure.write, zeroSigned, 0.0, 0.0, 1.0);
    this._fillFBO(this.divergence, zeroSigned, 0.0, 0.0, 1.0);
    this._fillFBO(this.curl, zeroSigned, 0.0, 0.0, 1.0);
    this._fillFBO(this.dye.read, 0.0, 0.0, 0.0, 1.0);
    this._fillFBO(this.dye.write, 0.0, 0.0, 0.0, 1.0);
    this._fillFBO(this.obstacle.read, 0.0, 0.0, 0.0, 1.0);
    this._fillFBO(this.obstacle.write, 0.0, 0.0, 0.0, 1.0);

    this._energy = 0.0;
    this._cleared = true;
  }

  // Executes a single splat pass into velocity, dye, or obstacle DoubleFBO.
  _applySplatPass(doubleFBO, params) {
    const gl = this.gl;
    const prog = this.programs.splat;
    prog.use();

    doubleFBO.read.attach(0);
    gl.uniform1i(prog.uniforms.uTarget, 0);

    // Avoid feedback loop when painting directly into the obstacle FBO.
    if (params.targetType === 2) {
      this.curl.attach(1);
    } else {
      this.obstacle.read.attach(1);
    }
    gl.uniform1i(prog.uniforms.uObstacle, 1);

    gl.uniform2f(prog.uniforms.uPoint, params.x, params.y);
    gl.uniform3f(prog.uniforms.uColor, params.r, params.g, params.b);
    gl.uniform2f(prog.uniforms.uForce, params.fx, params.fy);
    gl.uniform1f(prog.uniforms.uRadius, params.radius);
    gl.uniform1f(prog.uniforms.uAspect, this.aspect);
    gl.uniform1f(prog.uniforms.uIntensity, params.intensity);
    gl.uniform1f(prog.uniforms.uSpinSign, params.spinSign);
    gl.uniform1i(prog.uniforms.uTargetType, params.targetType);
    gl.uniform1i(prog.uniforms.uSplatMode, params.splatMode);
    gl.uniform1f(prog.uniforms.uObstacleValue, params.obstacleValue);

    this.quad.blit(doubleFBO.write);
    doubleFBO.swap();
    this._unbindTextures(2);
  }

  // Injects interactive velocity + dye splat or paints/erases a sculptural obstacle barrier.
  // Coordinates x, y are normalized [0, 1] with y running top-to-bottom.
  splat(x, y, dx, dy, colorRGB, radius, options) {
    this._prepareGLState();

    const opts = options || {};
    const glX = Math.max(0.0, Math.min(1.0, x));
    const glY = 1.0 - Math.max(0.0, Math.min(1.0, y));
    const glDx = Number.isFinite(dx) ? dx : 0.0;
    const glDy = Number.isFinite(dy) ? -dy : 0.0;

    const isEraseObstacle = Boolean(opts.eraseObstacle || opts.erase || opts.button === 2);
    let isPaintObstacle = this._paintObstacles;
    if (typeof opts.paintObstacles === 'boolean') {
      isPaintObstacle = opts.paintObstacles;
    } else if (typeof opts.paintObstacle === 'boolean') {
      isPaintObstacle = opts.paintObstacle;
    }

    if (isPaintObstacle || isEraseObstacle) {
      const obsRadius = Math.max(0.018, Math.min(0.12, (radius || this._lastSplatRadius || 0.28) * 0.14));
      this._applySplatPass(this.obstacle, {
        x: glX,
        y: glY,
        r: 0.0,
        g: 0.0,
        b: 0.0,
        fx: 0.0,
        fy: 0.0,
        radius: obsRadius,
        intensity: 1.0,
        spinSign: 1.0,
        targetType: 2,
        splatMode: 0,
        obstacleValue: isEraseObstacle ? 0.0 : 1.0
      });
      return;
    }

    this._cleared = false;

    // Resolve radius into normalized height-space Gaussian sigma.
    const rawRadius = (typeof radius === 'number' && radius > 0) ? radius : this._lastSplatRadius;
    const splatRadius = Math.max(0.015, Math.min(0.20, rawRadius * 0.16));

    // Scale pointer motion into responsive fluid velocity with soft saturation.
    let fx = glDx * 26.0 * this.aspect;
    let fy = glDy * 26.0;
    const deltaMag = Math.hypot(fx, fy);

    // Give stationary taps a graceful gentle swirling bloom so taps always feel alive.
    if (deltaMag < 0.06) {
      const tapAngle = this._time * 3.1 + this._pulseIndex * 1.9;
      fx = Math.cos(tapAngle) * 1.2;
      fy = Math.sin(tapAngle) * 1.2;
    } else if (deltaMag > 16.0) {
      const clampScale = 16.0 / deltaMag;
      fx *= clampScale;
      fy *= clampScale;
    }

    // Resolve luminous splat color from caller or active palette.
    let r = 0.2;
    let g = 0.85;
    let b = 1.0;
    if (Array.isArray(colorRGB) && colorRGB.length >= 3) {
      r = colorRGB[0];
      g = colorRGB[1];
      b = colorRGB[2];
    } else {
      const stops = getPaletteColors(this._lastPaletteId);
      const stopIdx = 1 + (this._pulseIndex % 4);
      const stop = stops[stopIdx] || stops[2];
      r = stop[0];
      g = stop[1];
      b = stop[2];
    }

    const dyeBoost = 1.25;
    this._applySplatPass(this.velocity, {
      x: glX,
      y: glY,
      r: 0.0,
      g: 0.0,
      b: 0.0,
      fx,
      fy,
      radius: splatRadius * 1.15,
      intensity: 1.0,
      spinSign: 1.0,
      targetType: 0,
      splatMode: 0,
      obstacleValue: 0.0
    });

    this._applySplatPass(this.dye, {
      x: glX,
      y: glY,
      r: r * dyeBoost,
      g: g * dyeBoost,
      b: b * dyeBoost,
      fx: 0.0,
      fy: 0.0,
      radius: splatRadius,
      intensity: 0.92,
      spinSign: 1.0,
      targetType: 1,
      splatMode: 0,
      obstacleValue: 0.0
    });

    const impulseEnergy = Math.min(0.42, 0.06 + deltaMag * 0.035);
    this._energy = Math.min(1.0, this._energy + impulseEnergy);
  }

  // Injects a radial shockwave vortex burst synced to audio sequencer beats.
  pulse(x, y, intensity, paletteColors) {
    this._prepareGLState();
    this._cleared = false;

    const glX = Math.max(0.05, Math.min(0.95, Number.isFinite(x) ? x : 0.5));
    const glY = 1.0 - Math.max(0.05, Math.min(0.95, Number.isFinite(y) ? y : 0.5));
    const safeIntensity = Math.max(0.15, Math.min(2.0, Number.isFinite(intensity) ? intensity : 0.85));

    const paletteData = resolvePaletteData(paletteColors, this._lastPaletteId, this._paletteScratch);
    const stopIndex = 1 + (this._pulseIndex % 4);
    const chosenStop = paletteData.stops[stopIndex] || paletteData.stops[3];
    const spinSign = (this._pulseIndex % 2 === 0) ? 1.0 : -1.0;
    this._pulseIndex += 1;

    const ringRadius = 0.065 + safeIntensity * 0.055;
    const velPower = 3.2 * safeIntensity;
    const dyePower = 0.95 * safeIntensity;

    this._applySplatPass(this.velocity, {
      x: glX,
      y: glY,
      r: 0.0,
      g: 0.0,
      b: 0.0,
      fx: 0.0,
      fy: 0.0,
      radius: ringRadius * 1.2,
      intensity: velPower,
      spinSign,
      targetType: 0,
      splatMode: 1,
      obstacleValue: 0.0
    });

    this._applySplatPass(this.dye, {
      x: glX,
      y: glY,
      r: chosenStop[0] * 1.35,
      g: chosenStop[1] * 1.35,
      b: chosenStop[2] * 1.35,
      fx: 0.0,
      fy: 0.0,
      radius: ringRadius,
      intensity: dyePower,
      spinSign,
      targetType: 1,
      splatMode: 1,
      obstacleValue: 0.0
    });

    this._energy = Math.min(1.0, this._energy + 0.26 * safeIntensity);
  }

  // Runs one internal PDE Navier-Stokes solver step using explicit parameters.
  _runSolverStep(dt, time, curlStrength, dyeDissipation, velDissipation, pressureIters, ambientDrift) {
    const gl = this.gl;
    this._prepareGLState();

    const simTexelX = 1.0 / this.simWidth;
    const simTexelY = 1.0 / this.simHeight;
    const dyeTexelX = 1.0 / this.dyeWidth;
    const dyeTexelY = 1.0 / this.dyeHeight;

    // 1. Curl pass: compute scalar vorticity.
    const curlProg = this.programs.curl;
    curlProg.use();
    this.velocity.read.attach(0);
    this.obstacle.read.attach(1);
    gl.uniform1i(curlProg.uniforms.uVelocity, 0);
    gl.uniform1i(curlProg.uniforms.uObstacle, 1);
    gl.uniform2f(curlProg.uniforms.uTexelSize, simTexelX, simTexelY);
    this.quad.blit(this.curl);

    // 2. Vorticity confinement + subtle ambient curl drift.
    const vortProg = this.programs.vorticity;
    vortProg.use();
    this.velocity.read.attach(0);
    this.curl.attach(1);
    this.obstacle.read.attach(2);
    gl.uniform1i(vortProg.uniforms.uVelocity, 0);
    gl.uniform1i(vortProg.uniforms.uCurl, 1);
    gl.uniform1i(vortProg.uniforms.uObstacle, 2);
    gl.uniform2f(vortProg.uniforms.uTexelSize, simTexelX, simTexelY);
    gl.uniform1f(vortProg.uniforms.uCurlStrength, curlStrength);
    gl.uniform1f(vortProg.uniforms.uDt, dt);
    gl.uniform1f(vortProg.uniforms.uTime, time);
    gl.uniform1f(vortProg.uniforms.uAmbientDrift, ambientDrift);
    this.quad.blit(this.velocity.write);
    this.velocity.swap();

    // 3. Divergence pass with solid wall & obstacle reflection.
    const divProg = this.programs.divergence;
    divProg.use();
    this.velocity.read.attach(0);
    this.obstacle.read.attach(1);
    gl.uniform1i(divProg.uniforms.uVelocity, 0);
    gl.uniform1i(divProg.uniforms.uObstacle, 1);
    gl.uniform2f(divProg.uniforms.uTexelSize, simTexelX, simTexelY);
    this.quad.blit(this.divergence);

    // 4. Warm-start pressure by decaying previous pressure field to accelerate Jacobi convergence.
    const clearProg = this.programs.clear;
    clearProg.use();
    this.pressure.read.attach(0);
    gl.uniform1i(clearProg.uniforms.uTexture, 0);
    gl.uniform1i(clearProg.uniforms.uMode, 1);
    gl.uniform1f(clearProg.uniforms.uScale, 0.8);
    this.quad.blit(this.pressure.write);
    this.pressure.swap();

    // 5. Jacobi pressure projection iterations.
    const presProg = this.programs.pressure;
    presProg.use();
    this.divergence.attach(1);
    this.obstacle.read.attach(2);
    gl.uniform1i(presProg.uniforms.uDivergence, 1);
    gl.uniform1i(presProg.uniforms.uObstacle, 2);
    gl.uniform2f(presProg.uniforms.uTexelSize, simTexelX, simTexelY);

    for (let i = 0; i < pressureIters; i++) {
      this.pressure.read.attach(0);
      gl.uniform1i(presProg.uniforms.uPressure, 0);
      this.quad.blit(this.pressure.write);
      this.pressure.swap();
    }

    // 6. Subtract pressure gradient from velocity.
    const gradProg = this.programs.gradSub;
    gradProg.use();
    this.pressure.read.attach(0);
    this.velocity.read.attach(1);
    this.obstacle.read.attach(2);
    gl.uniform1i(gradProg.uniforms.uPressure, 0);
    gl.uniform1i(gradProg.uniforms.uVelocity, 1);
    gl.uniform1i(gradProg.uniforms.uObstacle, 2);
    gl.uniform2f(gradProg.uniforms.uTexelSize, simTexelX, simTexelY);
    this.quad.blit(this.velocity.write);
    this.velocity.swap();

    // 7. Semi-Lagrangian advection of velocity.
    const advectProg = this.programs.advect;
    advectProg.use();
    const velDecay = Math.pow(Math.max(0.80, Math.min(0.9995, velDissipation)), dt * 60.0);
    const dyeDecay = Math.pow(Math.max(0.85, Math.min(0.9998, dyeDissipation)), dt * 60.0);

    // Velocity is stored in normalized height-units/sec; divide x by aspect to map into UV space.
    const advectScaleX = 0.25 / Math.max(this.aspect, 0.25);
    const advectScaleY = 0.25;

    this.velocity.read.attach(0);
    this.velocity.read.attach(1);
    this.obstacle.read.attach(2);
    gl.uniform1i(advectProg.uniforms.uVelocity, 0);
    gl.uniform1i(advectProg.uniforms.uSource, 1);
    gl.uniform1i(advectProg.uniforms.uObstacle, 2);
    gl.uniform2f(advectProg.uniforms.uVelTexelSize, simTexelX, simTexelY);
    gl.uniform2f(advectProg.uniforms.uSrcTexelSize, simTexelX, simTexelY);
    gl.uniform2f(advectProg.uniforms.uAdvectScale, advectScaleX, advectScaleY);
    gl.uniform1f(advectProg.uniforms.uDt, dt);
    gl.uniform1f(advectProg.uniforms.uDecay, velDecay);
    gl.uniform1i(advectProg.uniforms.uIsVelocity, 1);
    this.quad.blit(this.velocity.write);
    this.velocity.swap();

    // 8. Semi-Lagrangian advection of high-resolution dye.
    this.velocity.read.attach(0);
    this.dye.read.attach(1);
    this.obstacle.read.attach(2);
    gl.uniform1i(advectProg.uniforms.uVelocity, 0);
    gl.uniform1i(advectProg.uniforms.uSource, 1);
    gl.uniform1i(advectProg.uniforms.uObstacle, 2);
    gl.uniform2f(advectProg.uniforms.uVelTexelSize, simTexelX, simTexelY);
    gl.uniform2f(advectProg.uniforms.uSrcTexelSize, dyeTexelX, dyeTexelY);
    gl.uniform2f(advectProg.uniforms.uAdvectScale, advectScaleX, advectScaleY);
    gl.uniform1f(advectProg.uniforms.uDt, dt);
    gl.uniform1f(advectProg.uniforms.uDecay, dyeDecay);
    gl.uniform1i(advectProg.uniforms.uIsVelocity, 0);
    this.quad.blit(this.dye.write);
    this.dye.swap();
    this._unbindTextures(3);
  }

  // Seeds 5 lush counter-rotating vortex splats + colliding jets and runs warm-up steps
  // so Frame 1 immediately bursts with luminous swirling hydrodynamics.
  seedInitial(paletteColors) {
    this.clear();
    this._cleared = false;

    const paletteData = resolvePaletteData(paletteColors, this._lastPaletteId, this._paletteScratch);
    const stops = paletteData.stops;
    const seedVortices = [
      { x: 0.30, y: 0.42, fx: 5.8, fy: -3.6, r: 0.095, stop: stops[1], spin: 1.0 },
      { x: 0.70, y: 0.58, fx: -5.8, fy: 3.6, r: 0.095, stop: stops[2], spin: -1.0 },
      { x: 0.48, y: 0.28, fx: 3.4, fy: 5.4, r: 0.088, stop: stops[3], spin: 1.0 },
      { x: 0.52, y: 0.72, fx: -3.4, fy: -5.4, r: 0.088, stop: stops[4], spin: -1.0 },
      { x: 0.50, y: 0.50, fx: 0.0, fy: 0.0, r: 0.115, stop: stops[3], spin: 1.0, ring: true }
    ];

    for (let i = 0; i < seedVortices.length; i++) {
      const v = seedVortices[i];
      const glY = 1.0 - v.y;
      const mode = v.ring ? 1 : 0;

      this._applySplatPass(this.velocity, {
        x: v.x,
        y: glY,
        r: 0.0,
        g: 0.0,
        b: 0.0,
        fx: v.fx,
        fy: -v.fy,
        radius: v.r * 1.25,
        intensity: v.ring ? 3.8 : 1.0,
        spinSign: v.spin,
        targetType: 0,
        splatMode: mode,
        obstacleValue: 0.0
      });

      this._applySplatPass(this.dye, {
        x: v.x,
        y: glY,
        r: v.stop[0] * 1.45,
        g: v.stop[1] * 1.45,
        b: v.stop[2] * 1.45,
        fx: 0.0,
        fy: 0.0,
        radius: v.r,
        intensity: 1.15,
        spinSign: v.spin,
        targetType: 1,
        splatMode: mode,
        obstacleValue: 0.0
      });
    }

    // Run 6 immediate warm-up substeps so plumes curl into organic vortices before frame 1 renders.
    const warmupIters = this.tier === 'low' ? 10 : 16;
    for (let stepIdx = 0; stepIdx < 6; stepIdx++) {
      this._runSolverStep(0.016, stepIdx * 0.016, 36.0, 0.996, 0.992, warmupIters, 0.65);
    }

    this._energy = 0.72;
  }

  // Advances the Navier-Stokes fluid solver by dt seconds using live modulated parameters.
  step(dt, time, state, modValues, paletteColors) {
    const safeDt = Math.max(0.001, Math.min(0.033, Number.isFinite(dt) ? dt : 0.016));
    const safeTime = Number.isFinite(time) ? time : (this._time + safeDt);
    this._time = safeTime;

    const sim = (state && state.sim) ? state.sim : {};
    const mods = modValues || {};

    if (state && state.palette) {
      this._lastPaletteId = state.palette;
    }
    this._paintObstacles = Boolean(sim.fluidPaintObstacles);
    if (typeof sim.fluidSplatRadius === 'number') {
      this._lastSplatRadius = sim.fluidSplatRadius;
    }

    // Read modulated values with safe fallback to base state parameters.
    const curlRaw = (typeof mods.fluidCurl === 'number') ? mods.fluidCurl : (sim.fluidCurl ?? 32.0);
    const dyeDissRaw = (typeof mods.fluidDissipation === 'number') ? mods.fluidDissipation : (sim.fluidDissipation ?? 0.985);
    const velDissRaw = (typeof sim.fluidVelocityDissipation === 'number') ? sim.fluidVelocityDissipation : 0.982;
    const itersRaw = (typeof sim.fluidPressureIters === 'number') ? sim.fluidPressureIters : 20;

    const curlStrength = Math.max(0.0, Math.min(100.0, curlRaw));
    const dyeDissipation = Math.max(0.88, Math.min(0.9995, dyeDissRaw));
    const velDissipation = Math.max(0.85, Math.min(0.9992, velDissRaw));
    const maxTierIters = (this.tier === 'low') ? 18 : 40;
    const pressureIters = Math.max(4, Math.min(maxTierIters, Math.round(itersRaw)));

    this._lastCurl = curlStrength;
    this._lastDissipation = dyeDissipation;
    this._lastVelDissipation = velDissipation;
    this._lastPressureIters = pressureIters;

    // Gentle living ambient emission when fluid has settled (unless user explicitly cleared canvas).
    if (!this._cleared) {
      this._ambientTimer += safeDt;
      const shouldBreathe = (this._energy < 0.22 && this._ambientTimer > 0.35);
      if (shouldBreathe) {
        this._ambientTimer = 0.0;
        const paletteData = resolvePaletteData(paletteColors, this._lastPaletteId, this._paletteScratch);
        const orbitAngle = safeTime * 0.42;
        const px = 0.5 + Math.cos(orbitAngle) * 0.24;
        const py = 0.5 + Math.sin(orbitAngle * 1.37) * 0.22;
        const tangentFx = -Math.sin(orbitAngle) * 2.2;
        const tangentFy = Math.cos(orbitAngle * 1.37) * 2.2;
        const stopIdx = 1 + (Math.floor(safeTime * 0.6) % 4);
        const color = paletteData.stops[stopIdx] || paletteData.stops[2];

        this._applySplatPass(this.velocity, {
          x: px,
          y: py,
          r: 0.0,
          g: 0.0,
          b: 0.0,
          fx: tangentFx,
          fy: tangentFy,
          radius: 0.075,
          intensity: 1.0,
          spinSign: 1.0,
          targetType: 0,
          splatMode: 0,
          obstacleValue: 0.0
        });

        this._applySplatPass(this.dye, {
          x: px,
          y: py,
          r: color[0] * 0.55,
          g: color[1] * 0.55,
          b: color[2] * 0.55,
          fx: 0.0,
          fy: 0.0,
          radius: 0.06,
          intensity: 0.65,
          spinSign: 1.0,
          targetType: 1,
          splatMode: 0,
          obstacleValue: 0.0
        });

        this._energy = Math.min(1.0, this._energy + 0.08);
      }
    }

    const ambientDrift = this._cleared ? 0.0 : (0.55 + curlStrength * 0.012);
    this._runSolverStep(
      safeDt,
      safeTime,
      curlStrength,
      dyeDissipation,
      velDissipation,
      pressureIters,
      ambientDrift
    );

    // Update smooth kinetic energy estimate without expensive GPU readbacks.
    const energyDecay = Math.pow(Math.max(0.86, Math.min(0.996, velDissipation)), safeDt * 52.0);
    const curlSustain = this._cleared ? 0.0 : (curlStrength * 0.0014 * safeDt);
    this._energy = Math.max(0.0, Math.min(1.0, this._energy * energyDecay + curlSustain));
  }

  // Renders the iridescent specular fluid or selected diagnostic pass to targetFBO.
  render(targetFBO, state, modValues, paletteColors) {
    const gl = this.gl;
    this._prepareGLState();

    const sim = (state && state.sim) ? state.sim : {};
    const paletteId = (state && state.palette) ? state.palette : this._lastPaletteId;
    this._lastPaletteId = paletteId;

    const paletteData = resolvePaletteData(paletteColors, paletteId, this._paletteScratch);
    const specular = (typeof sim.fluidSpecular === 'number') ? Math.max(0.0, Math.min(2.0, sim.fluidSpecular)) : 0.72;
    const debugMode = debugPassToInt(state ? state.debugPass : 'beauty');

    const prog = this.programs.display;
    prog.use();

    this.dye.read.attach(0);
    this.velocity.read.attach(1);
    this.curl.attach(2);
    this.pressure.read.attach(3);
    this.divergence.attach(4);
    this.obstacle.read.attach(5);

    gl.uniform1i(prog.uniforms.uDye, 0);
    gl.uniform1i(prog.uniforms.uVelocity, 1);
    gl.uniform1i(prog.uniforms.uCurl, 2);
    gl.uniform1i(prog.uniforms.uPressure, 3);
    gl.uniform1i(prog.uniforms.uDivergence, 4);
    gl.uniform1i(prog.uniforms.uObstacle, 5);

    gl.uniform2f(prog.uniforms.uDyeTexelSize, 1.0 / this.dyeWidth, 1.0 / this.dyeHeight);
    gl.uniform2f(prog.uniforms.uSimTexelSize, 1.0 / this.simWidth, 1.0 / this.simHeight);
    gl.uniform1f(prog.uniforms.uSpecular, specular);
    gl.uniform1f(prog.uniforms.uTime, this._time);
    gl.uniform1i(prog.uniforms.uDebugMode, debugMode);

    if (this.paletteUniformLoc !== null) {
      gl.uniform3fv(this.paletteUniformLoc, paletteData.flat);
    }

    this.quad.blit(targetFBO);
    this._unbindTextures(6);
  }

  // Returns normalized fluid kinetic energy in [0, 1] for the modulation matrix.
  getEnergy() {
    return Math.max(0.0, Math.min(1.0, this._energy));
  }

  // Returns telemetry badge metadata for the HUD readout.
  getStats() {
    return {
      label: 'Navier-Stokes',
      resolution: `${this.simWidth}x${this.simHeight}`
    };
  }

  // Releases all WebGL buffers, textures, framebuffers, and shader programs.
  dispose() {
    if (this.velocity) {
      this.velocity.dispose();
      this.velocity = null;
    }
    if (this.dye) {
      this.dye.dispose();
      this.dye = null;
    }
    if (this.divergence) {
      this.divergence.dispose();
      this.divergence = null;
    }
    if (this.curl) {
      this.curl.dispose();
      this.curl = null;
    }
    if (this.pressure) {
      this.pressure.dispose();
      this.pressure = null;
    }
    if (this.obstacle) {
      this.obstacle.dispose();
      this.obstacle = null;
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
