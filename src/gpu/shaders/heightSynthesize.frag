#version 300 es
precision highp float;

uniform sampler2D uMaskTex;
uniform sampler2D uInteriorJfa;
uniform float uBevelRadiusPx;
uniform float uWeaveScale;
uniform float uWeaveIntensity;
uniform float uAspectX;
uniform float uAspectY;
uniform bool uWrapX;
uniform bool uWrapY;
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

void main() {
  vec4 mask = texture(uMaskTex, vUv);
  float alpha = mask.a;
  if (alpha < 0.004) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Un-premultiply Canvas2D elevation and roundness safely
  float invA = 1.0 / max(alpha, 0.004);
  float elevation = clamp(mask.g * invA, 0.0, 1.0);
  float roundness = clamp(mask.b * invA, 0.0, 1.0);

  vec2 seed = decodeSeed(texture(uInteriorJfa, vUv));
  float distPx = uBevelRadiusPx;
  if (seed.x >= 0.0) {
    vec2 d = abs(vUv - seed);
    if (uWrapX) d.x = min(d.x, 1.0 - d.x);
    if (uWrapY) d.y = min(d.y, 1.0 - d.y);
    d *= vec2(uAspectX, uAspectY);
    distPx = length(d);
  }

  float r = max(0.5, uBevelRadiusPx);
  float t = clamp(distPx / r, 0.0, 1.0);
  float hBevel = sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)));

  // Periodic seamless anisotropic thread micro-weave (integer frequencies -> zero seam at U=0/1)
  const float TWO_PI = 6.28318530718;
  float fx = max(4.0, floor(uWeaveScale + 0.5));
  float fy = max(4.0, floor(uWeaveScale * (uAspectY / max(1.0, uAspectX)) + 0.5));
  float warp = sin(TWO_PI * fx * vUv.x) * cos(TWO_PI * fy * 0.5 * vUv.y);
  float weft = cos(TWO_PI * fy * vUv.y) * sin(TWO_PI * fx * 0.5 * vUv.x + 1.5707963);
  float weaveNoise = 0.5 * (0.65 * warp + 0.35 * weft); // in [-0.5, 0.5]

  float height = alpha * (elevation * mix(1.0, hBevel, roundness) + uWeaveIntensity * weaveNoise * hBevel);
  height = clamp(height, 0.0, 1.0);

  fragColor = vec4(height, height, height, 1.0);
}
