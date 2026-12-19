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
uniform int uHalfDrop;
uniform int uMaterialMode; // 0 = sheer-lace, 1 = opaque-brocade
uniform vec3 uBrocadeBaseColor;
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

void main() {
  vec4 col = texture(uColorTex, vUv);

  // Straight-alpha safety: never divide RGB by alpha (Fix B-10)
  if (uMaterialMode == 1) {
    vec3 threadCol = clamp(col.rgb * uBaseColorTint, 0.0, 1.0);
    fragColor = vec4(mix(uBrocadeBaseColor, threadCol, clamp(col.a, 0.0, 1.0)), 1.0);
    return;
  }

  if (col.a > 0.004) {
    fragColor = vec4(clamp(col.rgb * uBaseColorTint, 0.0, 1.0), 1.0);
    return;
  }

  vec2 seed = decodeSeed(texture(uExteriorJfa, vUv));
  if (seed.x >= 0.0) {
    vec2 d = wrappedDelta(vUv, seed, vec2(uAspectX, uAspectY));
    float distPx = length(d);
    if (distPx <= uDilationPx) {
      vec4 seedCol = texture(uColorTex, seed);
      fragColor = vec4(clamp(seedCol.rgb * uBaseColorTint, 0.0, 1.0), 1.0);
      return;
    }
  }

  fragColor = vec4(uBaseColorTint, 1.0);
}
