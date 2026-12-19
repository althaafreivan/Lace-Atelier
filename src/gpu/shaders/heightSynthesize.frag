#version 300 es
precision highp float;

uniform sampler2D uMaskTex;
uniform sampler2D uInteriorJfa;
uniform float uBevelRadiusPx;
uniform float uWeaveScale;
uniform float uWeaveIntensity;
uniform vec2 uTexelSize;
uniform float uAspectX;
uniform float uAspectY;
uniform bool uWrapX;
uniform bool uWrapY;
uniform int uHalfDrop;
uniform int uUsePacked8;

in vec2 vUv;
out vec4 fragColor;

vec2 decodeSeed(vec4 raw) {
  if (uUsePacked8 == 0) {
    return raw.xy;
  }
  vec4 b = floor(raw * 255.0 + 0.5);
  if (b.r >= 254.5 && b.g >= 254.5) {
    return vec2(-1.0);
  }
  return vec2(b.r * 256.0 + b.g, b.b * 256.0 + b.a) / 65534.0;
}

vec2 wrapSampleUV(vec2 uv) {
  vec2 s = uv;
  if (uWrapY) {
    float rowShift = floor(s.y);
    if (uHalfDrop == 1 && mod(abs(rowShift), 2.0) >= 0.5) {
      s.x += 0.5;
    }
    s.y = fract(s.y);
  } else {
    s.y = clamp(s.y, 0.0, 1.0);
  }
  if (uWrapX) {
    s.x = fract(s.x);
  } else {
    s.x = clamp(s.x, 0.0, 1.0);
  }
  return s;
}

vec2 wrappedDelta(vec2 a, vec2 b, vec2 aspect) {
  if (uWrapX && uWrapY && uHalfDrop == 1) {
    float dx0 = abs(a.x - b.x);
    dx0 = min(dx0, 1.0 - dx0);
    float dy0 = abs(a.y - b.y);
    vec2 d0 = vec2(dx0, dy0) * aspect;

    float dx1 = fract(a.x - b.x + 0.5);
    dx1 = min(dx1, 1.0 - dx1);
    float dy1 = 1.0 - dy0;
    vec2 d1 = vec2(dx1, dy1) * aspect;

    return (dot(d1, d1) < dot(d0, d0)) ? d1 : d0;
  }

  vec2 d = abs(a - b);
  if (uWrapX) d.x = min(d.x, 1.0 - d.x);
  if (uWrapY) d.y = min(d.y, 1.0 - d.y);
  return d * aspect;
}

float sampleDistPx(vec2 uv) {
  vec2 wrapped = wrapSampleUV(uv);
  vec2 seed = decodeSeed(texture(uInteriorJfa, wrapped));
  if (seed.x < 0.0) {
    return uBevelRadiusPx;
  }
  vec2 d = wrappedDelta(wrapped, seed, vec2(uAspectX, uAspectY));
  return length(d);
}

void main() {
  vec4 mask = texture(uMaskTex, vUv);
  float alpha = mask.a;
  if (alpha <= 0.004) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Straight-alpha safety: read elevation and roundness directly without / alpha (Fix B-10)
  float elevation = clamp(mask.g, 0.0, 1.0);
  float roundness = clamp(mask.b, 0.0, 1.0);

  float distPx = sampleDistPx(vUv);
  float r = max(0.5, uBevelRadiusPx);
  float d = clamp(distPx / r, 0.0, 1.0);
  // Parabolic thread cross-section profile
  float hRound = sqrt(max(0.0, 1.0 - (1.0 - d) * (1.0 - d)));

  // Local JFA distance gradient -> thread tangent vector
  float distL = sampleDistPx(vUv - vec2(uTexelSize.x, 0.0));
  float distR = sampleDistPx(vUv + vec2(uTexelSize.x, 0.0));
  float distD = sampleDistPx(vUv - vec2(0.0, uTexelSize.y));
  float distU = sampleDistPx(vUv + vec2(0.0, uTexelSize.y));
  vec2 grad = vec2(distR - distL, distU - distD);
  float gradLen = length(grad);
  vec2 g = (gradLen > 1e-4) ? (grad / gradLen) : vec2(0.0, 1.0);
  vec2 t = vec2(-g.y, g.x);

  // Tangent-aligned fiber micro-twist modulated +/-8% on motif & cordonnet (elevation > 0.4)
  const float TWO_PI = 6.28318530718;
  vec2 p = vec2(vUv.x, vUv.y * (uAspectY / max(1.0, uAspectX)));
  float fAlong = max(4.0, floor(uWeaveScale + 0.5));
  float fAcross = max(4.0, floor(uWeaveScale * 0.55 + 0.5));
  float twist = 0.5 + 0.5 * sin(TWO_PI * (dot(p, t) * fAlong + dot(p, g) * fAcross));
  float twistGate = smoothstep(0.35, 0.50, elevation);
  float twistWeight = clamp(uWeaveIntensity / 0.18, 0.0, 2.0) * 0.08 * twistGate;

  // max() layer blending to avoid flat clipping at intersections
  float hProfile = elevation * mix(1.0, hRound, roundness);
  float hFlatBase = elevation * (1.0 - roundness) * 0.5;
  float hBase = max(hProfile, hFlatBase);
  float hTwisted = hBase * (1.0 - twistWeight) + (twist * 2.0 - 1.0) * (twistWeight * hBase * hRound);
  float hMerged = max(hBase * (1.0 - twistWeight * 2.0), hTwisted);
  float height = clamp(alpha * hMerged, 0.0, 1.0);

  fragColor = vec4(height, height, height, 1.0);
}
