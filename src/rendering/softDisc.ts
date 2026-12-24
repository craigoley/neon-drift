import * as THREE from 'three';

/**
 * A flat disc whose vertex colours fade from white in the middle to black at the rim. Drawn
 * additively, that is a soft pool of light with no hard edge and no texture. The material
 * needs `vertexColors: true`.
 */
export function softDisc(radius: number, segments: number, rings: number): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(0, radius, segments, rings);
  const pos = geo.getAttribute('position');
  const colours = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const inward = Math.max(0, 1 - Math.hypot(pos.getX(i), pos.getY(i)) / radius);
    colours.fill(inward * inward, i * 3, i * 3 + 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geo;
}
