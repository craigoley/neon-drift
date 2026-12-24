/** GLSL shared by the road and ground shaders. */

/**
 * `neonLine`: brightness of a line `offset` away. `pixel` is the size of a screen pixel in
 * the same units (from `fwidth`). A line never gets thinner than about a pixel: past that
 * point it fades instead, so the far road and grid do not shimmer.
 */
export const NEON_LINE = /* glsl */ `
  float neonLine(float offset, float halfW, float pixel) {
    float w = max(halfW, pixel * 0.5);
    return (1.0 - smoothstep(w - pixel * 0.5, w + pixel * 0.5, abs(offset))) * sqrt(halfW / w);
  }
`;
