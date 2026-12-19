#version 300 es
precision highp float;

uniform sampler2D uTex;
uniform int uChannelMode; // 0 = RGBA copy, 1 = AAA1 grayscale from alpha, 2 = Roughness map
uniform int uMaterialMode; // 0 = sheer-lace, 1 = opaque-brocade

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
    if (uMaterialMode == 1) {
      float motifMask = smoothstep(0.03, 0.08, c.a);
      float matteBase = clamp(0.78 + (uRoughnessBase - 0.72) * 0.25, 0.55, 0.96);
      float satinEmbroidery = clamp(0.32 - h * 0.06 + (uRoughnessBase - 0.72) * 0.20, 0.14, 0.55);
      float rough = mix(matteBase, satinEmbroidery, motifMask);
      fragColor = vec4(rough, rough, rough, 1.0);
      return;
    }
    float rough = clamp(uRoughnessBase + (1.0 - h) * 0.22 - 0.08, 0.08, 1.0);
    fragColor = vec4(rough, rough, rough, 1.0);
    return;
  }
  fragColor = vec4(c.rgb, 1.0);
}
