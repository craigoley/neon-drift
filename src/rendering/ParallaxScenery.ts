/**
 * Roadside parallax scenery: world-specific near silhouettes, mid light-poles and
 * far city blocks stream past in a fixed window.
 *
 * Each world has a near-layer mesh sized for the whole window. The window can
 * straddle a world boundary, so at most two near meshes draw at once. Mid and
 * far each have one mesh. The active prop count stays constant as slots stream.
 */

import * as THREE from 'three';
import { BIOME_CYCLE, SCENERY, type SceneryLayer } from '../utils/constants';
import { parallaxRenderZ } from '../utils/parallax';
import { roadsideWorldAt, slotTrackDistance } from '../utils/roadsideWorld';

/** The 12 triangles of a unit box (indices into its 8 corners), for emitting box faces. */
const BOX_TRIS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 2, 1], [0, 3, 2], // -z
  [4, 5, 6], [4, 6, 7], // +z
  [0, 4, 7], [0, 7, 3], // -x
  [1, 2, 6], [1, 6, 5], // +x
  [0, 1, 5], [0, 5, 4], // -y
  [3, 7, 6], [3, 6, 2], // +y
];

/** Append an axis-aligned box (centre c, half-sizes h) in `color` to the buffers. */
function pushBox(
  pos: number[], col: number[],
  cx: number, cy: number, cz: number,
  hx: number, hy: number, hz: number,
  color: THREE.Color,
): void {
  const corners = [
    [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz],
    [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
    [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz],
    [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz],
  ];
  for (const tri of BOX_TRIS) {
    for (const idx of tri) {
      pos.push(corners[idx][0], corners[idx][1], corners[idx][2]);
      col.push(color.r, color.g, color.b);
    }
  }
}

/** Append a single triangle (a, b, c) in `color`. */
function pushTri(
  pos: number[], col: number[],
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  color: THREE.Color,
): void {
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  for (let i = 0; i < 3; i++) col.push(color.r, color.g, color.b);
}

/** Build a vertex-coloured BufferGeometry from accumulated positions/colours. */
function geometryFrom(pos: number[], col: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/** Today's plain box pillar (LOW fallback) — anchored base at y = 0, muted body.
 *  EXPORTED so Zen free-roam (src/zen) can REUSE the same prop meshes for its 2D
 *  chunk-streamed world without re-deriving the art (proves the pipeline before new
 *  art). Zen builds its own instanced meshes from these + fancyGeometry. */
export function plainGeometry(layer: SceneryLayer, body: THREE.Color): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  pushBox(pos, col, 0, layer.height / 2, 0, layer.width / 2, layer.height / 2, layer.width / 2, body);
  return geometryFrom(pos, col);
}

/** Append a flat strip that faces +z, from point to point, `halfWidths` thick each way. */
function pushStrip(
  pos: number[], col: number[],
  points: ReadonlyArray<readonly [number, number]>,
  halfWidths: readonly number[],
  color: THREE.Color,
): void {
  // The strip's two sides: each point pushed out at right angles to the way it runs.
  const sides = points.map(([x, y], i) => {
    const [px, py] = points[Math.max(0, i - 1)];
    const [nx, ny] = points[Math.min(points.length - 1, i + 1)];
    const len = Math.hypot(nx - px, ny - py);
    const ox = (-(ny - py) / len) * halfWidths[i];
    const oy = ((nx - px) / len) * halfWidths[i];
    return [x + ox, y + oy, x - ox, y - oy] as const;
  });
  for (let i = 0; i + 1 < sides.length; i++) {
    const [alx, aly, arx, ary] = sides[i];
    const [blx, bly, brx, bry] = sides[i + 1];
    pushTri(pos, col, alx, aly, 0, arx, ary, 0, brx, bry, 0, color);
    pushTri(pos, col, alx, aly, 0, brx, bry, 0, blx, bly, 0, color);
  }
}

/** Near layer: an outrun PALM silhouette, a leaning trunk and a crown of drooping fronds,
 *  all in the muted body colour (a recognisable shape, not a glowing thing). It is flat
 *  and faces the road as the prop approaches. */
function palmGeometry(layer: SceneryLayer, body: THREE.Color): THREE.BufferGeometry {
  const P = SCENERY.detail.palm;
  const pos: number[] = [];
  const col: number[] = [];
  const trunkH = layer.height * P.trunkHeightFrac;

  const trunk: [number, number][] = [];
  const trunkWidths: number[] = [];
  for (let i = 0; i <= P.trunkPieces; i++) {
    const t = i / P.trunkPieces;
    trunk.push([P.trunkLean * t * t, trunkH * t]);
    trunkWidths.push(P.trunkBaseHalfWidth + (P.trunkTopHalfWidth - P.trunkBaseHalfWidth) * t);
  }
  pushStrip(pos, col, trunk, trunkWidths, body);

  const length = layer.height * P.frondLenFrac;
  for (const [dx, dy] of P.fronds) {
    const frond: [number, number][] = [];
    const frondWidths: number[] = [];
    for (let i = 0; i <= P.frondPieces; i++) {
      const t = i / P.frondPieces;
      frond.push([P.trunkLean + dx * length * t, trunkH + (dy * t - P.frondDroop * t * t) * length]);
      frondWidths.push(P.frondHalfWidth * Math.sin(Math.PI * (P.frondRoot + (1 - P.frondRoot) * t))); // a leaf's outline
    }
    pushStrip(pos, col, frond, frondWidths, body);
  }
  return geometryFrom(pos, col);
}

/** Mid layer — a thin light-pole + a SMALL bright lamp cap (the only bright bit). */
function poleGeometry(layer: SceneryLayer, body: THREE.Color): THREE.BufferGeometry {
  const Q = SCENERY.detail.pole;
  const pos: number[] = [];
  const col: number[] = [];
  const shaftH = layer.height * Q.shaftHeightFrac;
  const sw = (layer.width * Q.shaftWidthFrac) / 2;
  pushBox(pos, col, 0, shaftH / 2, 0, sw, shaftH / 2, sw, body);
  const cap = new THREE.Color(Q.capColor);
  const cw = (layer.width * Q.capWidthFrac) / 2;
  pushBox(pos, col, 0, shaftH + Q.capHeight / 2, 0, cw, Q.capHeight / 2, cw, cap);
  return geometryFrom(pos, col);
}

/** Far layer — a city block + a few DIM window dots (subtle; it's background haze). */
function blockGeometry(layer: SceneryLayer, body: THREE.Color): THREE.BufferGeometry {
  const B = SCENERY.detail.block;
  const pos: number[] = [];
  const col: number[] = [];
  const hw = layer.width / 2;
  pushBox(pos, col, 0, layer.height / 2, 0, hw, layer.height / 2, hw, body);
  const win = new THREE.Color(B.windowColor);
  const s = B.windowSize / 2;
  const zf = hw + B.windowZOffset;
  for (const [xf, yf] of B.windows) {
    const x = xf * hw;
    const y = yf * layer.height;
    pushTri(pos, col, x - s, y - s, zf, x + s, y - s, zf, x + s, y + s, zf, win);
    pushTri(pos, col, x - s, y - s, zf, x + s, y + s, zf, x - s, y + s, zf, win);
  }
  return geometryFrom(pos, col);
}

/** Build the HIGH 'fancy' geometry for a layer kind. EXPORTED for Zen reuse (see
 *  plainGeometry) — same palm/pole/block silhouettes, independent of the 1D streaming. */
export function fancyGeometry(layer: SceneryLayer, body: THREE.Color): THREE.BufferGeometry {
  switch (layer.kind) {
    case 'pylon':
      return palmGeometry(layer, body);
    case 'pole':
      return poleGeometry(layer, body);
    default:
      return blockGeometry(layer, body);
  }
}

/** Build the near roadside silhouette for a racing world. */
export function worldPropGeometry(world: number, layer: SceneryLayer, body: THREE.Color): THREE.BufferGeometry {
  const shape = SCENERY.nearShapes[world];
  if (shape === 'palm') return palmGeometry(layer, body);

  const pos: number[] = [];
  const col: number[] = [];
  for (const strip of SCENERY.detail[shape]) {
    pushStrip(
      pos, col,
      strip.map(([x, y]) => [x, y * layer.height] as const),
      strip.map(([, , halfWidth]) => halfWidth),
      body,
    );
  }
  return geometryFrom(pos, col);
}

export class ParallaxScenery {
  private readonly layers: {
    layer: SceneryLayer;
    batches: { mesh: THREE.InstancedMesh; fancy: THREE.BufferGeometry }[];
    plain: THREE.BufferGeometry;
    material: THREE.MeshBasicMaterial;
  }[] = [];
  private readonly dummy = new THREE.Object3D();
  private neon = true;
  /** Total instances across all layers — constant; exposed for the debug funnel. */
  readonly activeCount: number;

  constructor(scene: THREE.Scene) {
    let total = 0;
    for (const layer of SCENERY.layers) {
      const body = new THREE.Color(layer.color);
      const near = layer.kind === 'pylon';
      const geometries = near
        ? SCENERY.nearShapes.map((_, world) => worldPropGeometry(world, layer, body))
        : [fancyGeometry(layer, body)];
      const plain = plainGeometry(layer, body);
      // vertexColors: the muted body + small bright accents are baked per-vertex; the
      // material's low opacity keeps the WHOLE prop (accents included) subordinate.
      const material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: layer.opacity,
        fog: true,
      });
      const batches = geometries.map((fancy) => {
        const mesh = new THREE.InstancedMesh(fancy, material, layer.count * 2);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // The instances move through the streaming window every frame.
        mesh.frustumCulled = false;
        if (near) {
          mesh.count = 0;
          mesh.visible = false;
        }
        scene.add(mesh);
        return { mesh, fancy };
      });
      this.layers.push({ layer, batches, plain, material });
      total += layer.count * 2;
    }
    this.activeCount = total;
  }

  /** Quality lever (#95/#98): HIGH = the detailed silhouettes; LOW swaps every layer back
   *  to the plain box pillar (today's look — no extra geometry/fill). */
  setNeon(on: boolean): void {
    if (on === this.neon) return;
    this.neon = on;
    for (const { batches, plain } of this.layers) {
      for (const { mesh, fancy } of batches) mesh.geometry = on ? fancy : plain;
    }
  }

  /** Reposition every prop into its streaming slot for the given travelled distance.
   *  `roadCenter` is the road's lateral centre at the player's distance — props are
   *  anchored to the ROAD (not the camera) so they never slide onto it at the edges. */
  update(distance: number, roadCenter: number, startBiome = 0, world?: number): void {
    const worldOffset = startBiome * BIOME_CYCLE.span;
    for (const { layer, batches } of this.layers) {
      const near = layer.kind === 'pylon';
      for (const { mesh } of batches) mesh.count = 0;
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < layer.count; i++) {
          const batch = near
            ? world ?? roadsideWorldAt(slotTrackDistance(distance, layer.parallax, layer.gap, i, SCENERY.behind) + worldOffset)
            : 0;
          const { mesh } = batches[batch];
          this.placeProp(mesh, mesh.count++, layer, i, side, distance, roadCenter);
        }
      }
      for (const { mesh } of batches) {
        mesh.visible = mesh.count > 0;
        if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private placeProp(
    mesh: THREE.InstancedMesh,
    n: number,
    layer: SceneryLayer,
    index: number,
    side: number,
    distance: number,
    roadCenter: number,
  ): void {
    // parallaxRenderZ returns camera-relative z already (negative = ahead).
    const z = parallaxRenderZ(distance, layer.parallax, layer.gap, index, SCENERY.behind);
    this.dummy.position.set(roadCenter + side * layer.offsetX, SCENERY.baseY, z);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(n, this.dummy.matrix);
  }

  /** Free GPU resources (parity with the other renderers; called on teardown). */
  dispose(): void {
    for (const { batches, plain, material } of this.layers) {
      for (const { mesh, fancy } of batches) {
        mesh.removeFromParent();
        mesh.dispose();
        fancy.dispose();
      }
      plain.dispose();
      material.dispose();
    }
  }
}
