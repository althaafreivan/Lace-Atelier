#version 300 es
precision highp float;

uniform sampler2D uHeightTex;
uniform sampler2D uMaskTex;
uniform vec2 uTexelSize;
uniform float uNormalStrength;
uniform int uDirectX; // 0 = OpenGL, 1 = DirectX
uniform float uAoStrength;
uniform float uAoRadiusPx;
uniform bool uWrapX;
uniform bool uWrapY;
uniform int uHalfDrop;

in vec2 vUv;
layout(location = 0) out vec4 outNormal;
layout(location = 1) out vec4 outAo;

float sampleHeight(vec2 uv) {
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
  if (uWrapX) s.x = fract(s.x);
  else s.x = clamp(s.x, 0.0, 1.0);
  return texture(uHeightTex, s).r;
}

void main() {
  float tl = sampleHeight(vUv + vec2(-uTexelSize.x,  uTexelSize.y));
  float tc = sampleHeight(vUv + vec2(          0.0,  uTexelSize.y));
  float tr = sampleHeight(vUv + vec2( uTexelSize.x,  uTexelSize.y));
  float ml = sampleHeight(vUv + vec2(-uTexelSize.x,           0.0));
  float mc = sampleHeight(vUv);
  float mr = sampleHeight(vUv + vec2( uTexelSize.x,           0.0));
  float bl = sampleHeight(vUv + vec2(-uTexelSize.x, -uTexelSize.y));
  float bc = sampleHeight(vUv + vec2(          0.0, -uTexelSize.y));
  float br = sampleHeight(vUv + vec2( uTexelSize.x, -uTexelSize.y));

  // Scharr 3x3 gradient (v = +1 top, v = -1 bottom -> top-minus-bottom for dH/dv)
  float gx = (-3.0 * bl + 3.0 * br - 10.0 * ml + 10.0 * mr - 3.0 * tl + 3.0 * tr) / 32.0;
  float gy = (-3.0 * bl - 10.0 * bc - 3.0 * br + 3.0 * tl + 10.0 * tc + 3.0 * tr) / 32.0;

  float ySign = (uDirectX == 1) ? 1.0 : -1.0;
  vec3 n = normalize(vec3(-gx * uNormalStrength, ySign * gy * uNormalStrength, 1.0));
  outNormal = vec4(n * 0.5 + 0.5, 1.0);

  // 16-sample two-ring Pseudo-AO
  const float TWO_PI = 6.28318530718;
  float accumOcc = 0.0;
  for (int i = 0; i < 8; i++) {
    float ang = (float(i) / 8.0) * TWO_PI;
    vec2 dir = vec2(cos(ang), sin(ang)) * uTexelSize;
    float hOuter = sampleHeight(vUv + dir * uAoRadiusPx);
    float hInner = sampleHeight(vUv + dir * (uAoRadiusPx * 0.5));
    accumOcc += max(0.0, hOuter - mc) + max(0.0, hInner - mc);
  }
  float occ = clamp((accumOcc / 16.0) * 3.2 * uAoStrength, 0.0, 0.92);
  float alpha = texture(uMaskTex, vUv).a;
  float ao = mix(1.0, 1.0 - occ, step(0.01, alpha));
  outAo = vec4(ao, ao, ao, 1.0);
}
