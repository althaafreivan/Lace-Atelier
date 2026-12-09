#version 300 es
precision highp float;

uniform sampler2D uColorTex;
uniform sampler2D uExteriorJfa;
uniform float uDilationPx;
uniform vec3 uBaseColorTint;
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
  vec4 col = texture(uColorTex, vUv);
  if (col.a >= 0.01) {
    vec3 unpremul = col.rgb / max(col.a, 0.01);
    fragColor = vec4(clamp(unpremul * uBaseColorTint, 0.0, 1.0), 1.0);
    return;
  }

  vec2 seed = decodeSeed(texture(uExteriorJfa, vUv));
  if (seed.x >= 0.0) {
    vec2 d = abs(vUv - seed);
    if (uWrapX) d.x = min(d.x, 1.0 - d.x);
    if (uWrapY) d.y = min(d.y, 1.0 - d.y);
    d *= vec2(uAspectX, uAspectY);
    float distPx = length(d);
    if (distPx <= uDilationPx) {
      vec4 seedCol = texture(uColorTex, seed);
      vec3 unpremul = seedCol.rgb / max(seedCol.a, 0.01);
      fragColor = vec4(clamp(unpremul * uBaseColorTint, 0.0, 1.0), 1.0);
      return;
    }
  }

  fragColor = vec4(uBaseColorTint, 1.0);
}
