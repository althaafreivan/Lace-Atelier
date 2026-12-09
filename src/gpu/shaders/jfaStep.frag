#version 300 es
precision highp float;

uniform sampler2D uPrevJfa;
uniform vec2 uTexelSize;
uniform float uStepPx;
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
  float qx = b.r * 256.0 + b.g;
  float qy = b.b * 256.0 + b.a;
  return vec2(qx, qy) / 65534.0;
}

vec4 encodeSeed(vec2 seed) {
  if (uUsePacked8 == 0) {
    return vec4(seed, 0.0, 1.0);
  }
  if (seed.x < 0.0 || seed.y < 0.0) {
    return vec4(1.0, 1.0, 1.0, 1.0);
  }
  float qx = floor(clamp(seed.x, 0.0, 1.0) * 65534.0 + 0.5);
  float qy = floor(clamp(seed.y, 0.0, 1.0) * 65534.0 + 0.5);
  float rx = floor(qx / 256.0);
  float gx = qx - rx * 256.0;
  float by = floor(qy / 256.0);
  float ay = qy - by * 256.0;
  return vec4(rx, gx, by, ay) / 255.0;
}

void main() {
  vec2 stepUV = uTexelSize * uStepPx;
  vec2 bestSeed = vec2(-1.0);
  float bestDistSq = 1e20;

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 sampleUV = vUv + vec2(float(dx), float(dy)) * stepUV;
      if (uWrapX) sampleUV.x = fract(sampleUV.x);
      if (uWrapY) sampleUV.y = fract(sampleUV.y);
      if ((!uWrapX && (sampleUV.x < 0.0 || sampleUV.x > 1.0)) ||
          (!uWrapY && (sampleUV.y < 0.0 || sampleUV.y > 1.0))) {
        continue;
      }

      vec2 seed = decodeSeed(texture(uPrevJfa, sampleUV));
      if (seed.x < 0.0) continue;

      vec2 d = abs(vUv - seed);
      if (uWrapX) d.x = min(d.x, 1.0 - d.x);
      if (uWrapY) d.y = min(d.y, 1.0 - d.y);
      d *= vec2(uAspectX, uAspectY);
      float distSq = dot(d, d);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSeed = seed;
      }
    }
  }

  fragColor = encodeSeed(bestSeed);
}
