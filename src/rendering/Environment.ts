/**
 * Procedural synthwave backdrop: an endless ground grid, a banded
 * horizon sun, and low-poly wireframe mountains. No external assets. Reads only
 * the player distance + camera position; never mutates game state.
 *
 * The sun and mountains use `fog: false` so they stay crisp on the horizon while
 * the grid fades into the exponential fog (hiding the road's spawn horizon).
 */

import * as THREE from 'three';
import { ENV, HORIZON_SCRIM, PALETTE, SUN, type BiomeGradientStop } from '../utils/constants';
import { hashNoise } from '../utils/rng';
import { GroundGrid } from './GroundGrid';

export class Environment {
  readonly group = new THREE.Group();
  private readonly grid = new GroundGrid();
  private readonly backdrop = new THREE.Group();
  /** Mountain line material — held so a biome change can recolour it. */
  private mountainMat!: THREE.LineBasicMaterial;

  // Sun canvas state, kept for the optional scanline drift (Phase 3).
  private readonly sunCtx: CanvasRenderingContext2D;
  private readonly sunTexture: THREE.CanvasTexture;
  // Rebuilt when a biome changes the gradient stops (see setPalette).
  private sunGradient: CanvasGradient;
  private sunScroll = 0;
  // Time since the drifting scanlines were last re-rasterised, for throttling
  // the canvas redraw + texture upload below the frame rate.
  private sunRepaintAccum = 0;

  constructor(scene: THREE.Scene, seed: number) {
    this.group.add(this.grid.mesh);

    // Build the sun's canvas + texture up front so the optional scanline drift
    // can repaint it each frame. drawSun() does the actual painting.
    const canvas = document.createElement('canvas');
    canvas.width = SUN.textureSize;
    canvas.height = SUN.textureSize;
    this.sunCtx = canvas.getContext('2d')!;
    this.sunTexture = new THREE.CanvasTexture(canvas);
    this.sunTexture.colorSpace = THREE.SRGBColorSpace;
    const grad = this.sunCtx.createLinearGradient(0, 0, 0, SUN.textureSize);
    for (const stop of SUN.gradient) grad.addColorStop(stop.at, stop.color);
    this.sunGradient = grad;

    this.backdrop.add(this.makeSun());
    this.backdrop.add(this.makeMountains(seed));
    // F7 contrast aid: a calm dark band over the horizon ridge, behind the spawn zone.
    if (HORIZON_SCRIM.opacity > 0) this.backdrop.add(this.makeHorizonScrim());
    this.group.add(this.backdrop);

    scene.add(this.group);
  }

  /**
   * Retrosun mesh: a vertical gradient disc (warm top → deep-purple base) with
   * graduated horizontal scanline bands, painted into a CanvasTexture. The disc
   * is a pure background layer (no depth interaction + negative render order) so
   * all gameplay geometry always draws on top of it.
   */
  private makeSun(): THREE.Mesh {
    this.drawSun(0);
    const mat = new THREE.MeshBasicMaterial({
      map: this.sunTexture,
      transparent: true,
      fog: false,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SUN.radius * 2, SUN.radius * 2), mat);
    mesh.position.y = SUN.y;
    mesh.renderOrder = SUN.renderOrder;
    return mesh;
  }

  /**
   * F7 (audit #191) horizon scrim: a semi-transparent dark band across the horizon,
   * drawn as a pure BACKGROUND layer (depthTest/Write off, renderOrder above the
   * mountains but below all gameplay). It calms the busy EQ-ridge / grid-convergence
   * band that the first orange obstacle spawns against — a VISUAL contrast aid only.
   * It can never occlude an obstacle (gameplay renders on top) and sits below the sun.
   */
  private makeHorizonScrim(): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({
      color: HORIZON_SCRIM.color,
      transparent: true,
      opacity: HORIZON_SCRIM.opacity,
      fog: false,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(HORIZON_SCRIM.width, HORIZON_SCRIM.height), mat);
    mesh.position.set(0, HORIZON_SCRIM.centerY, HORIZON_SCRIM.localZ);
    mesh.renderOrder = HORIZON_SCRIM.renderOrder;
    return mesh;
  }

  /**
   * Map a band index u to a canvas y coordinate. With curve > 1 the gaps widen
   * at the top and bunch toward the bottom.
   */
  private bandY(u: number): number {
    const size = SUN.textureSize;
    const yStart = size * SUN.bandStartFraction;
    const span = size - yStart;
    const q = Math.min(Math.max(u / SUN.bandCount, 0), 1);
    return yStart + (1 - Math.pow(1 - q, SUN.bandThinningCurve)) * span;
  }

  /**
   * Paint the gradient disc and carve its scanline bands at the given scroll
   * phase (0..1 of one band-spacing). Bands begin partway down the disc and
   * tighten toward the bottom via a power curve, so the lower edge reads as
   * dense scanlines meeting the horizon — the classic sunset look.
   */
  private drawSun(phase: number): void {
    const size = SUN.textureSize;
    const ctx = this.sunCtx;
    ctx.clearRect(0, 0, size, size);

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = this.sunGradient;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i <= SUN.bandCount; i++) {
      const u = i + phase;
      const y = this.bandY(u);
      const thickness = (this.bandY(u + 1) - y) * SUN.bandThicknessRatio;
      if (thickness <= SUN.bandMinThickness) continue;
      ctx.fillRect(0, y - thickness / 2, size, thickness);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Low-poly wireframe mountain silhouette across the horizon (seeded). */
  private makeMountains(seed: number): THREE.LineSegments {
    const positions: number[] = [];
    const step = ENV.mountainSpread / ENV.mountainCount;
    let prevX = -ENV.mountainSpread / 2;
    let prevY = ENV.mountainBaseY;
    for (let i = 1; i <= ENV.mountainCount; i++) {
      const x = -ENV.mountainSpread / 2 + i * step;
      const peak = (hashNoise(seed, i) * 0.5 + 0.5) * ENV.mountainMaxHeight;
      // Triangle: prev base -> peak, peak -> next base, as line segments.
      const midX = (prevX + x) / 2;
      positions.push(prevX, prevY, 0, midX, peak, 0);
      positions.push(midX, peak, 0, x, ENV.mountainBaseY, 0);
      prevX = x;
      prevY = ENV.mountainBaseY;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    // Background layer: drawn first (most-negative render order) with no depth
    // interaction, so the mountains sit behind the sun AND behind every gameplay
    // element — they can never overlap the car or traffic, only the far horizon.
    const mat = new THREE.LineBasicMaterial({
      color: PALETTE.cyan,
      fog: false,
      depthWrite: false,
      depthTest: false,
      // Faint so the waveform silhouette doesn't fight the sun's bands at the
      // horizon — it reads as a distant ridge, not a competing bright line.
      transparent: true,
      opacity: ENV.mountainOpacity,
    });
    this.mountainMat = mat;
    const lines = new THREE.LineSegments(geo, mat);
    lines.position.set(0, ENV.mountainBaseY, -ENV.distance * ENV.mountainDepthFactor);
    lines.renderOrder = ENV.mountainRenderOrder;
    return lines;
  }

  /**
   * Apply a (blended) biome palette: rebuild the sun's gradient stops on the
   * EXISTING canvas texture, recolour the grid, and tint the mountains.
   * Called only when the biome blend advances (throttled by BiomeView), never
   * per-frame at rest. Allocates a CanvasGradient per call (bounded by that
   * throttle).
   */
  setPalette(
    stops: ReadonlyArray<BiomeGradientStop>,
    gridLine: THREE.Color,
    mountain: THREE.Color,
  ): void {
    const grad = this.sunCtx.createLinearGradient(0, 0, 0, SUN.textureSize);
    for (const s of stops) grad.addColorStop(s.at, s.color);
    this.sunGradient = grad;
    this.drawSun(this.sunScroll);
    this.sunTexture.needsUpdate = true;

    this.grid.setColor(gridLine);
    this.mountainMat.color.copy(mountain);
  }

  /** Scroll the grid toward the camera and keep the backdrop on the horizon. */
  update(distance: number, cameraX: number, cameraZ: number, dt: number): void {
    this.grid.update(distance, cameraX);
    this.backdrop.position.set(cameraX, 0, cameraZ - ENV.distance);

    // Phase 3: drift the scanlines slowly downward. Costs nothing when disabled
    // (scrollSpeed 0). The phase advances on real time every frame, but the
    // canvas is only re-rasterised + re-uploaded at scrollRepaintHz — the drift
    // is slow enough that this is visually identical to a per-frame repaint
    // while keeping the GPU texture upload cheap on mobile.
    if ((SUN.scrollSpeed as number) !== 0) {
      this.sunScroll = (this.sunScroll + SUN.scrollSpeed * dt) % 1;
      this.sunRepaintAccum += dt;
      if (this.sunRepaintAccum >= 1 / SUN.scrollRepaintHz) {
        this.sunRepaintAccum = 0;
        this.drawSun(this.sunScroll);
        this.sunTexture.needsUpdate = true;
      }
    }
  }
}
