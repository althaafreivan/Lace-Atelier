#version 300 es
precision highp float;

uniform sampler2D uTex;
uniform int uChannelMode; // 0 = RGBA copy, 1 = AAA1 grayscale from alpha, 2 = Roughness map

uniform float uRoughnessBase;
uniform sampler2D uHeightTex;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec4 c = texture(uTex, vUv);
  if (uChannelMode == 1) {
    fragColor = vec4(c.aaa, 1.0);
    return;
  }
  if (uChannelMode == 2) {
    float h = texture(uHeightTex, vUv).r;
    float rough = clamp(uRoughnessBase + (1.0 - h) * 0.22 - 0.08, 0.08, 1.0);
    fragColor = vec4(rough, rough, rough, 1.0);
    return;
  }
  fragColor = vec4(c.rgb, 1.0);
}
