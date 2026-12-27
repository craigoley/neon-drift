/**
 * THE AMBER CAVE at the bottom of a tunnel: a great crystal spire straight ahead of where the car
 * arrives, crystals to steer around, stalactites overhead, a ring of thick columns far out, and a
 * cyan ring around the way back. It stands on the EXISTING ground (the pure ZenCavernLayout), so the
 * surface the car drives on is untouched; the rock and its glowing veins are painted by ZenSky.
 * Built ONCE (bounded), shown only while the car is there.
 */

import * as THREE from 'three';
import { ZEN, ZEN_MOTES, ZEN_TUNNEL_CAVERN } from '../utils/constants';
import { lerp } from '../utils/math';
import { cavernLayout, type CavernLayout } from './ZenCavernLayout';
import { ZenMotes } from './ZenMotes';
import { NeonMaterial, NeonShape } from './ZenNeon';
import { tunnelReturnPortal } from './ZenTunnelPayoff';
import { deflectPoint } from './ZenWorld';

/** Steps of this share of a range never fall into a pattern. */
const GOLDEN = 0.618034;

/** The size of the standing part of column `i`, as a share of the full size. */
const grown = (i: number): number => lerp(ZEN_TUNNEL_CAVERN.shellGrown[0], ZEN_TUNNEL_CAVERN.shellGrown[1], (i * GOLDEN) % 1);

export class ZenCavern {
  /** Placed at the foot of the spire; what it holds is relative to that. */
  private readonly group = new THREE.Group();
  private readonly crystals: THREE.Mesh<THREE.BufferGeometry, NeonMaterial>[];
  readonly layout: CavernLayout;
  /** What the car slides around. */
  readonly solids: ReadonlyArray<{ x: number; z: number; radius: number }>;
  private readonly motes = new ZenMotes(ZEN_MOTES.caveColor);

  constructor(scene: THREE.Scene, seed: number) {
    const C = ZEN_TUNNEL_CAVERN;
    const portal = tunnelReturnPortal(seed);
    this.layout = cavernLayout(seed, portal);
    const { center, monuments, shell, stalactites } = this.layout;
    const spire = { x: center.x, z: center.z, radius: C.centerpieceBaseRadius * (C.centerpieceShootOut + C.centerpieceShootRadius) };
    this.solids = [spire, ...monuments, ...shell.map((p, i) => ({ x: p.x, z: p.z, radius: p.radius * grown(i) }))];
    const at = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x - center.x, y - center.baseY, z - center.z);
    const [gold, amber, pale] = C.amberPalette.map(() => new NeonShape());
    const byHue = [gold, amber, pale];

    // The spire, with smaller crystals around its foot.
    gold.crystal(at(center.x, center.baseY - C.bury, center.z), C.centerpieceBaseRadius, C.centerpieceHeight, C.centerpieceSegments, 0, C.crystalWaist, 1);
    for (let i = 0; i < C.centerpieceShoots; i++) {
      const a = (2 * Math.PI * i) / C.centerpieceShoots;
      const out = C.centerpieceBaseRadius * C.centerpieceShootOut;
      const foot = at(center.x + Math.cos(a) * out, center.baseY - C.bury, center.z + Math.sin(a) * out);
      const height = C.centerpieceHeight * C.centerpieceShootHeight * (1 + (i % 3) / 2);
      byHue[i % 3].crystal(foot, C.centerpieceBaseRadius * C.centerpieceShootRadius, height, C.monumentSegments, a, C.crystalWaist, C.edgeGlow);
    }
    gold.add(halo(C.centerpieceHaloRadius), new THREE.Matrix4().makeTranslation(0, 1, 0), 1);

    for (const m of monuments) byHue[m.hue].crystal(at(m.x, m.baseY - C.bury, m.z), m.radius, m.height, C.monumentSegments, m.rot, C.crystalWaist, C.edgeGlow);
    for (const s of stalactites) byHue[s.hue].crystal(at(s.x, s.baseY + s.height, s.z), s.radius, -s.height, C.monumentSegments, s.rot, C.crystalWaist, C.edgeGlow);
    // The columns: one crystal stands, one hangs over it. In some the two have grown together.
    for (const [i, p] of shell.entries()) {
      amber.crystal(at(p.x, p.baseY - C.bury, p.z), p.radius * grown(i), p.height * grown(i), C.shellPillarSegments, p.rot, C.crystalWaist / 2, C.edgeGlow);
      amber.crystal(at(p.x, p.baseY + p.height * C.shellHang[0], p.z), p.radius, -p.height * C.shellHang[1], C.shellPillarSegments, p.rot, C.crystalWaist / 2, C.edgeGlow);
    }

    // The way back: a ring of cyan light with uprights around the portal.
    const back = new NeonShape().add(halo(C.portalMarkerRadius), new THREE.Matrix4().setPosition(at(portal.x, center.baseY + 1, portal.z)), 1);
    for (let i = 0; i < C.portalMarkerUprights; i++) {
      const a = (2 * Math.PI * i) / C.portalMarkerUprights;
      const x = portal.x + Math.cos(a) * C.portalMarkerRadius;
      const z = portal.z + Math.sin(a) * C.portalMarkerRadius;
      back.rod(at(x, center.baseY, z), at(x, center.baseY + C.portalMarkerHeight, z), C.portalMarkerTube, 1);
    }

    this.crystals = byHue.map((shape, i) => new THREE.Mesh(shape.build(), new NeonMaterial(C.amberPalette[i], C.gem, false)));
    this.group.add(...this.crystals, new THREE.Mesh(back.build(), new NeonMaterial(C.portalMarkerColor, 0, false)));
    for (const child of this.group.children) child.frustumCulled = false;
    this.group.position.set(center.x, center.baseY, center.z);
    this.group.visible = false; // shown only while inside the tunnel space
    this.motes.points.visible = false;
    scene.add(this.group, this.motes.points);
  }

  /** Show / hide the cavern (driven by ZenRenderer.setTunnelSecret). */
  setActive(active: boolean): void {
    this.group.visible = active;
    this.motes.points.visible = active;
  }

  /** `lit`: how brightly the crystals shine, 0 to 1. */
  update(x: number, y: number, z: number, lit = 0): void {
    if (!this.group.visible) return;
    this.motes.update(x, y, z);
    for (const crystals of this.crystals) crystals.material.lit = lit;
  }

  /** The crystals are solid, like the buildings outside: the car slides around them. */
  resolve(x: number, z: number): { x: number; z: number } {
    if (!this.group.visible) return { x, z };
    let at = { x, z };
    for (const solid of this.solids) at = deflectPoint(at.x, at.z, solid.x, solid.z, solid.radius + ZEN.deflectCarRadius);
    return at;
  }

  /** Read-only child count (the bounded-growth canary for the validation sweep). */
  get meshCount(): number {
    return this.group.children.length;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.motes.dispose();
    for (const child of this.group.children as THREE.Mesh<THREE.BufferGeometry, NeonMaterial>[]) {
      child.geometry.dispose();
      child.material.dispose();
    }
  }
}

/** A ring of light that lies on the ground. */
function halo(radius: number): THREE.BufferGeometry {
  return new THREE.TorusGeometry(radius, ZEN_TUNNEL_CAVERN.portalMarkerTube, 4, ZEN_TUNNEL_CAVERN.portalMarkerSegments).rotateX(Math.PI / 2);
}
