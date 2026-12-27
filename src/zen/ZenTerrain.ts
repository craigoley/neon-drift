/**
 * ZEN FREE-ROAM terrain (PR3a) — the three.js heightmap surface, drawn as the synthwave
 * NEON WIREFRAME draped over the rolling hills (the iconic grid look, now with relief).
 *
 * One windowed surface spanning the active chunk window, its vertices sampled
 * from the continuous heightAt(x, z). Chunks SEAM automatically because the height comes
 * from world coords, not per-chunk state. Perf choice: ONE mesh (a single draw call)
 * rebuilt only on chunk-boundary CROSSINGS — rather than N per-chunk meshes (N draw
 * calls). Between crossings the surface is static and world-correct; the far edge sits
 * in heavy fog, so the recenter at a crossing is invisible (same trick as the props).
 *
 * The shader draws the lines, so they keep an even weight at every screen density. Only the
 * lines are visible: what lies behind or below the surface shows through between them.
 *
 * RAMP TINT: vertices on a ramp/dune lerp the grid colour toward rampTintColor by their
 * ramp height, so a launch spot reads as an inviting glowing dune you can aim for.
 */

import * as THREE from 'three';
import { GRID, ZEN, ZEN_GRID, ZEN_BIOMES, ZEN_SECRET_BIOME, ZEN_TUNNEL_SECRET_BIOME } from '../utils/constants';
import { clamp, mixHex } from '../utils/math';
import { NEON_LINE } from '../rendering/glsl';
import { worldToChunk } from './ZenWorld';
import { heightAt, rampContribution } from './ZenHeight';
import { biomeAt, createZenBiomeState } from './ZenBiome';

const VERTEX = /* glsl */ `
  attribute vec2 cell;
  varying vec2 vCell;
  varying vec3 vColor;
  #include <fog_pars_vertex>
  void main() {
    vCell = cell;
    vColor = color;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float lineHalfWidth;
  uniform float opacity;
  uniform float fadeStart;
  uniform float fadeEnd;
  varying vec2 vCell;
  varying vec3 vColor;
  #include <fog_pars_fragment>
  ${NEON_LINE}

  // Lines closer together than a few pixels cannot be told apart, so they fade out.
  float lines(float at, float pixel) {
    float toLine = abs(fract(at + 0.5) - 0.5);
    return neonLine(toLine, lineHalfWidth, pixel) * (1.0 - smoothstep(fadeStart, fadeEnd, pixel));
  }

  void main() {
    vec2 pixel = fwidth(vCell);
    float lit = max(lines(vCell.x, pixel.x), lines(vCell.y, pixel.y));
    gl_FragColor = vec4(vColor, lit * opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class ZenTerrain {
  private seed: number;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  /** Lattice heights + ramp amounts (0..1) reused each rebuild (no per-rebuild allocation). */
  private readonly heights: Float32Array;
  private readonly rampAmt: Float32Array;
  /** Per-lattice BIOME grid colour (blended gridLine), packed RGB, filled each rebuild. */
  private readonly gridRGB: Float32Array;
  /** Per-biome gridLine colours pre-parsed once (the base grid colour varies by region). */
  private readonly gridLineHex: number[];
  /** Reused biome-state scratch for the per-vertex region sample (no per-vertex alloc). */
  private readonly bstate = createZenBiomeState();
  /** Ramp-tint colour as plain RGB (no per-vertex Color allocation). */
  private readonly tint = new THREE.Color(ZEN.rampTintColor);
  /** Cells per side of the windowed grid = (2R+1) chunks × segments-per-chunk. */
  private readonly gridN: number;
  private readonly segSize: number;
  private carCx = NaN;
  private carCz = NaN;
  /** Inside a SECRET area: force the grid floor to the secret-void gridLine (the dominant visual
   *  must change, not just the backdrop) — so the place reads as the violet void floor-to-sky. */
  private secret = false;
  /** Inside the TUNNEL-PAYOFF space: force the grid floor to the deep-amber gridLine. */
  private tunnelSecret = false;

  constructor(scene: THREE.Scene, seed: number) {
    this.seed = seed;
    const window = 2 * ZEN.chunkRadius + 1;
    this.gridN = window * ZEN.terrainSegmentsPerChunk;
    this.segSize = ZEN.chunkSize / ZEN.terrainSegmentsPerChunk;

    const N = this.gridN;
    const vertCount = (N + 1) * (N + 1);
    this.positions = new Float32Array(vertCount * 3);
    this.colors = new Float32Array(vertCount * 3);
    this.heights = new Float32Array((N + 1) * (N + 1));
    this.rampAmt = new Float32Array((N + 1) * (N + 1));
    this.gridRGB = new Float32Array((N + 1) * (N + 1) * 3);
    this.gridLineHex = ZEN_BIOMES.map((b) => b.gridLine);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    // Where each vertex sits in the grid, counted in cells from the window's corner. The shader
    // draws a line at every whole number; world coordinates would be too big to be exact.
    const cells = new Float32Array(vertCount * 2);
    const index: number[] = [];
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const at = j * (N + 1) + i;
        cells[at * 2] = i;
        cells[at * 2 + 1] = j;
        if (i < N && j < N) index.push(at, at + N + 1, at + 1, at + 1, at + N + 1, at + N + 2);
      }
    }
    this.geo.setAttribute('cell', new THREE.BufferAttribute(cells, 2));
    this.geo.setIndex(index);

    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        lineHalfWidth: { value: ZEN_GRID.lineHalfWidth / this.segSize },
        opacity: { value: ZEN_GRID.opacity },
        fadeStart: { value: GRID.fadeStart },
        fadeEnd: { value: GRID.fadeEnd },
      },
      vertexColors: true, // grid colour, tinting toward rampTintColor on ramp surfaces
      side: THREE.DoubleSide, // a tunnel runs below the surface: seen from there, it is the roof
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    // The window spans far beyond the geometry's origin-based bounds; skip frustum cull
    // (it's bounded around the camera and fades into fog at the edge).
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** Enter / leave a SECRET area — forces the grid floor colour to (or off) the secret void.
   *  Invalidates the cached chunk so the NEXT update() rebuilds with the new colours (the secret
   *  warp teleports far → a chunk crossing rebuilds anyway, but this guarantees the recolour). */
  setSecret(active: boolean): void {
    if (active === this.secret) return;
    this.secret = active;
    this.carCx = NaN; // force a recolour rebuild on the next update
  }

  /** Enter / leave the TUNNEL-PAYOFF space — forces the grid floor to (or off) the deep-amber gridLine
   *  (parallel to setSecret; the two never overlap — you're in at most one hidden space). */
  setTunnelSecret(active: boolean): void {
    if (active === this.tunnelSecret) return;
    this.tunnelSecret = active;
    this.carCx = NaN; // force a recolour rebuild on the next update
  }

  /** Recenter + rebuild the surface when the car crosses into a new chunk (cheap rest of
   *  the time — a chunk-coord compare). */
  /** Re-key the world seed (tunnel-payoff warp: render the cavern region from its FIXED seed, then the
   *  session seed again on exit). Forces a rebuild on the next update so the grid re-streams from it. */
  setSeed(seed: number): void {
    this.seed = seed;
    this.carCx = NaN; // invalidate → next update rebuilds from the new seed
    this.carCz = NaN;
  }

  update(carX: number, carZ: number): void {
    const cx = worldToChunk(carX, ZEN.chunkSize);
    const cz = worldToChunk(carZ, ZEN.chunkSize);
    if (cx === this.carCx && cz === this.carCz) return;
    this.carCx = cx;
    this.carCz = cz;
    this.rebuild(cx, cz);
  }

  private rebuild(cx: number, cz: number): void {
    const N = this.gridN;
    const stride = N + 1;
    const seg = this.segSize;
    const originX = (cx - ZEN.chunkRadius) * ZEN.chunkSize;
    const originZ = (cz - ZEN.chunkRadius) * ZEN.chunkSize;

    // Sample the continuous height + ramp amount + BIOME grid colour at every lattice
    // point once. The biome grid colour is the blended gridLine of the region at THIS
    // vertex — so the grid floor's hue varies across space (a region recolour at most one
    // chunk behind the car ~80u, invisible against the ~2800u region size + the fog edge).
    const h = this.heights;
    const ra = this.rampAmt;
    const grgb = this.gridRGB;
    const glh = this.gridLineHex;
    for (let j = 0; j <= N; j++) {
      const wz = originZ + j * seg;
      for (let i = 0; i <= N; i++) {
        const wx = originX + i * seg;
        const idx = j * stride + i;
        h[idx] = heightAt(this.seed, wx, wz);
        ra[idx] = clamp(rampContribution(this.seed, wx, wz) / ZEN.rampHeight, 0, 1);
        // Hidden space: the whole floor is the forced gridLine (tunnel-payoff amber, or secret violet);
        // else the blended biome gridLine.
        let c: number;
        if (this.tunnelSecret) {
          c = ZEN_TUNNEL_SECRET_BIOME.gridLine;
        } else if (this.secret) {
          c = ZEN_SECRET_BIOME.gridLine;
        } else {
          biomeAt(this.seed, wx, wz, this.bstate);
          c = mixHex(glh[this.bstate.from], glh[this.bstate.to], this.bstate.blend);
        }
        grgb[idx * 3] = ((c >> 16) & 0xff) / 255;
        grgb[idx * 3 + 1] = ((c >> 8) & 0xff) / 255;
        grgb[idx * 3 + 2] = (c & 0xff) / 255;
      }
    }

    // One vertex per lattice point: position + biome grid colour, glowing toward the ramp tint
    // on a ramp dune.
    const pos = this.positions;
    const col = this.colors;
    const { r: tr, g: tg, b: tb } = this.tint;
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const idx = j * stride + i;
        const p = idx * 3;
        pos[p] = i * seg;
        pos[p + 1] = h[idx];
        pos[p + 2] = j * seg;
        const a = ra[idx];
        col[p] = grgb[p] + (tr - grgb[p]) * a;
        col[p + 1] = grgb[p + 1] + (tg - grgb[p + 1]) * a;
        col[p + 2] = grgb[p + 2] + (tb - grgb[p + 2]) * a;
      }
    }
    // The hidden places are too far out for exact positions on the graphics card.
    this.mesh.position.set(originX, 0, originZ);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  /** Vertex count of the surface (perf funnel). */
  get vertexCount(): number {
    return this.positions.length / 3;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
