/** The hidden places and the sky slide: what the car meets there. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ZEN, ZEN_SLIDE, ZEN_VOID } from '../../utils/constants';
import { heightAt } from '../ZenHeight';
import { ZenScenery } from '../ZenScenery';
import { arrivalPose, findReturnPortal } from '../ZenSecret';
import { buildSlideMesh, slideColor } from '../ZenSkySlide';
import { ZenSlidePath } from '../ZenSlidePath';
import { voidHeart, ZenVoid } from '../ZenVoid';
import { chunkProps } from '../ZenWorld';

const SEED = ZEN.worldSeed;

describe('The Void', () => {
  const portal = findReturnPortal(SEED);

  it('has its heart straight ahead of the car when it arrives', () => {
    const pose = arrivalPose(portal);
    const heart = voidHeart(SEED, portal);
    const dx = heart.x - pose.x;
    const dz = heart.z - pose.z;
    expect((dx * Math.sin(pose.heading) - dz * Math.cos(pose.heading)) / Math.hypot(dx, dz)).toBeGreaterThan(0.999);
    expect(heart.y).toBe(heightAt(SEED, heart.x, heart.z));
  });

  it('floats high enough that the car drives under the heart', () => {
    const scene = new THREE.Scene();
    const place = new ZenVoid(scene, SEED, portal);
    place.setActive(true);
    const { x, y, z } = voidHeart(SEED, portal);
    place.update(x, y, z);
    scene.updateMatrixWorld(true);
    // Everything drawn right over the car, apart from the thin lines on the ground.
    const point = new THREE.Vector3();
    let lowest = Infinity;
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || part instanceof THREE.InstancedMesh || !part.visible) return;
      const corners = part.geometry.getAttribute('position');
      for (let i = 0; i < corners.count; i++) {
        point.fromBufferAttribute(corners, i).applyMatrix4(part.matrixWorld);
        if (Math.hypot(point.x - x, point.z - z) < 20 && point.y > y + 2) lowest = Math.min(lowest, point.y);
      }
    });
    expect(lowest).toBeLessThan(Infinity);
    expect(lowest - y).toBeGreaterThan(ZEN.camHeight * 1.5);
  });

  it('keeps splinters around the car wherever it goes, high over the road', () => {
    const scene = new THREE.Scene();
    const place = new ZenVoid(scene, SEED, portal);
    place.setActive(true);
    const shards = scene.children[0].children.find((c) => c instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    const at = new THREE.Vector3();
    for (const x of [portal.x, portal.x + 12345, -777]) {
      place.update(x, 0, portal.z);
      let near = 0;
      for (let i = 0; i < shards.count; i++) {
        shards.getMatrixAt(i, matrix);
        at.setFromMatrixPosition(matrix);
        expect(Math.max(Math.abs(at.x), Math.abs(at.z))).toBeLessThanOrEqual(ZEN_VOID.shardField / 2);
        expect(at.y).toBeGreaterThanOrEqual(ZEN_VOID.shardLow);
        if (Math.hypot(at.x, at.z) < ZEN_VOID.shardField / 3) near++;
      }
      expect(near).toBeGreaterThan(5);
      expect(shards.position.x).toBe(x);
    }
  });
});

describe('the city in a hidden place', () => {
  it('is gone: not drawn and not in the way', () => {
    const scene = new THREE.Scene();
    const scenery = new ZenScenery(scene, SEED);
    const drawn = (): number => scene.children.filter((mesh) => mesh.visible).length;
    const prop = Array.from({ length: 40 }, (_, i) => chunkProps(SEED, i, 3, 3)).flat()[0];
    scenery.update(prop.x, prop.z);
    expect(scenery.resolve(prop.x, prop.z)).not.toEqual({ x: prop.x, z: prop.z });
    const before = drawn();
    expect(before).toBeGreaterThan(0);
    scenery.setHidden(true);
    expect(drawn()).toBe(0);
    expect(scenery.resolve(prop.x, prop.z)).toEqual({ x: prop.x, z: prop.z });
    scenery.setHidden(false);
    expect(drawn()).toBe(before);
    expect(scenery.resolve(prop.x, prop.z)).not.toEqual({ x: prop.x, z: prop.z });
  });
});

describe('the sky slide', () => {
  it('has its road under the path the car rides, all the way', () => {
    const path = new ZenSlidePath({ x: 640000, y: 50, z: -480000 }, 0.7);
    const mesh = buildSlideMesh(path);
    mesh.material.side = THREE.DoubleSide;
    mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const room = ZEN_SLIDE.tubeHalfWidth - ZEN_SLIDE.tubeMargin; // as far as the player can steer
    for (let u = 0.002; u < 1; u += 0.002) {
      const { x, y, z } = path.pointAt(u);
      const t = path.tangentAt(u);
      const flat = Math.hypot(t.x, t.z);
      for (const side of [-room, 0, room]) {
        ray.set(new THREE.Vector3(x + (t.z / flat) * side, y + ZEN_SLIDE.tubeHeadroom / 4, z - (t.x / flat) * side), down);
        const road = Math.min(...ray.intersectObject(mesh).map((hit) => Math.abs(hit.point.y - y)));
        expect(road, `u ${u.toFixed(3)}, ${side} from the middle`).toBeLessThan(0.6);
      }
    }
  });

  it('changes colour from the launch to the landing', () => {
    expect(slideColor(0)).toBe(ZEN_SLIDE.tubeColors[0]);
    expect(slideColor(1)).toBe(ZEN_SLIDE.tubeColors[ZEN_SLIDE.tubeColors.length - 1]);
    expect(slideColor(0.5)).not.toBe(slideColor(0));
  });
});
