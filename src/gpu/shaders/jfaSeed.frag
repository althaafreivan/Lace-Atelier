#version 300 es
precision highp float;

uniform sampler2D uMaskTex;
uniform int uMode;       // 0 = Interior SDF (seed empty pixels), 1 = Exterior SDF (seed thread pixels)
uniform int uUsePacked8; // 0 = RGBA16F float coords, 1 = RGBA8 16-bit packed coords

in vec2 vUv;
out vec4 fragColor;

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
  float alpha = texture(uMaskTex, vUv).a;
  bool isSeed = (uMode == 0) ? (alpha < 0.5) : (alpha >= 0.5);
  vec2 seed = isSeed ? vUv : vec2(-1.0);
  fragColor = encodeSeed(seed);
}
