// @vitest-environment jsdom
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { CarMesh } from '../CarMesh';
import { VehicleRenderer } from '../VehicleRenderer';
import { CARS, CAR_GEO, GHOST, RIVAL_FADE } from '../../utils/constants';

function materialsOf(group: THREE.Group) {
  const materials = new Set<THREE.MeshBasicMaterial | THREE.LineBasicMaterial>();
  group.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      materials.add(object.material);
    }
  });
  return [...materials];
}

it('NEONDRIFT-T81 a see-through car keeps its colors and becomes solid again', () => {
  const car = new CarMesh(CARS[0]);
  const materials = materialsOf(car.group);
  const [glow, hull, edges, strips, taillight] = materials;
  const solidOpacities = materials.map((material) => material.opacity);
  const solidColors = materials.map((material) => material.color.getHex());
  const solidDepth = materials.map((material) => material.depthWrite);
  const versions = [hull.version, edges.version];
  const share = RIVAL_FADE.minOpacity;

  car.setOpacity(1);
  expect(hull.version).toBe(versions[0] + 1);
  expect(edges.version).toBe(versions[1] + 1);
  car.setOpacity(share);
  expect(hull).toMatchObject({ opacity: share, transparent: true, depthWrite: false });
  expect(edges).toMatchObject({ opacity: share, transparent: true });
  expect(glow.opacity).toBe(solidOpacities[0] * share);
  expect(strips.opacity).toBe(CAR_GEO.sideStrips.opacity * share);
  expect(taillight.opacity).toBe(CAR_GEO.taillight.opacity * share);
  expect(materials.map((material) => material.color.getHex())).toEqual(solidColors);

  car.setDetail('simple');
  expect(glow.opacity).toBe(CAR_GEO.groundGlow.opacity * share);
  car.setDetail('hero');
  expect(glow.opacity).toBe(solidOpacities[0] * share);
  car.applyCar(CARS[1]);
  const newCar = new CarMesh(CARS[1]);
  const newMaterials = materialsOf(newCar.group);
  expect(materialsOf(car.group).map((material) => material.color.getHex()))
    .toEqual(newMaterials.map((material) => material.color.getHex()));
  expect(materialsOf(car.group).map((material) => material.opacity))
    .toEqual(solidOpacities.map((opacity) => opacity * share));

  car.setOpacity(1);
  expect(materials.map((material) => material.opacity)).toEqual(solidOpacities);
  expect(materials.map((material) => material.depthWrite)).toEqual(solidDepth);
  expect(hull).toMatchObject({ transparent: true, version: versions[0] + 1 });
  expect(edges).toMatchObject({ transparent: true, version: versions[1] + 1 });
  car.dispose();
  newCar.dispose();
});

it('NEONDRIFT-T81 every car still has its own body and glow color', () => {
  for (const def of CARS) {
    const car = new CarMesh(def);
    const [glow, hull, edges] = materialsOf(car.group);
    expect(hull.color.getHex()).toBe(def.cosmetic.body);
    expect(glow.color.getHex()).toBe(def.cosmetic.glow);
    expect(edges.color.getHex()).toBe(def.cosmetic.glow);
    car.dispose();
  }
});

it('NEONDRIFT-T81 the rival ghost of a solo run looks as before', () => {
  const ghost = new VehicleRenderer(new THREE.Scene(), CARS[0], 'simple');
  ghost.makeGhost();
  const [glow, hull, edges] = materialsOf(ghost.group);
  expect(hull).toMatchObject({ opacity: GHOST.bodyOpacity, transparent: true, depthWrite: false });
  expect(edges).toMatchObject({ opacity: GHOST.edgeOpacity, transparent: true });
  expect(hull.color.getHex()).toBe(GHOST.bodyColor);
  expect(edges.color.getHex()).toBe(GHOST.glowColor);
  expect(glow.color.getHex()).toBe(GHOST.glowColor);
});
