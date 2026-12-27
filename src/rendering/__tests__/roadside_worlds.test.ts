import { expect, it } from 'vitest';
import * as THREE from 'three';
import { createBiomeState, updateBiome } from '../../game/Biome';
import { createGameState, startRun } from '../../game/GameState';
import { BIOMES, BIOME_CYCLE, ROAD, SCENERY } from '../../utils/constants';
import { parallaxRenderZ } from '../../utils/parallax';
import { roadsideWorldAt, slotTrackDistance } from '../../utils/roadsideWorld';
import { fancyGeometry, ParallaxScenery, worldPropGeometry } from '../ParallaxScenery';

const layer = SCENERY.layers[0];
const body = new THREE.Color(layer.color);
const { span, transitionFraction } = BIOME_CYCLE;

it('NEONDRIFT-T22 slotTrackDistance matches where parallaxRenderZ draws the prop', () => {
  for (const distance of [0, layer.gap - 0.001, layer.gap, layer.gap + 0.001, span, span * 123 + 0.5]) {
    for (let i = 0; i < layer.count; i++) {
      const z = parallaxRenderZ(distance, layer.parallax, layer.gap, i, SCENERY.behind);
      const trackDistance = slotTrackDistance(distance, layer.parallax, layer.gap, i, SCENERY.behind);
      expect(trackDistance).toBeCloseTo(distance - z, 6);
    }
  }
});

it('NEONDRIFT-T22 roadsideWorldAt switches world in the middle of the colour blend', () => {
  const biome = createBiomeState();
  for (let world = 0; world < BIOMES.length; world++) {
    const midpoint = span * (world + 1) - span * transitionFraction / 2;
    const next = (world + 1) % BIOMES.length;
    expect(updateBiome(biome, midpoint)).toMatchObject({ from: world, to: next });
    expect(biome.blend).toBeCloseTo(0.5, 9);
    expect(roadsideWorldAt(midpoint - 0.001)).toBe(world);
    expect(roadsideWorldAt(midpoint)).toBe(next);
    expect(roadsideWorldAt(midpoint + 0.001)).toBe(next);
  }
  expect(roadsideWorldAt(-span)).toBe(BIOMES.length - 1);
  expect(roadsideWorldAt(-layer.gap)).toBe(0);
});

it("NEONDRIFT-T22 each world's roadside prop has its own outline", () => {
  expect(SCENERY.nearShapes).toHaveLength(BIOMES.length);
  const outlines = BIOMES.map((_, world) => {
    const geometry = worldPropGeometry(world, layer, body);
    geometry.computeBoundingBox();
    return [geometry.getAttribute('position').count, geometry.boundingBox!.min, geometry.boundingBox!.max];
  });
  for (let world = 0; world < outlines.length; world++) {
    for (let other = world + 1; other < outlines.length; other++) {
      expect(outlines[world]).not.toEqual(outlines[other]);
    }
  }
});

it("NEONDRIFT-T22 each world's roadside prop stays off the road", () => {
  BIOMES.forEach((_, world) => {
    const geometry = worldPropGeometry(world, layer, body);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(layer.offsetX + min.x).toBeGreaterThan(ROAD.halfWidth);
    expect(-layer.offsetX + max.x).toBeLessThan(-ROAD.halfWidth);
  });
});

it("NEONDRIFT-T22 Sunset's roadside prop is still the palm", () => {
  const sunset = worldPropGeometry(0, layer, body);
  const palm = fancyGeometry(layer, body);
  expect(sunset.getAttribute('position').array).toEqual(palm.getAttribute('position').array);
});

it('streams the starting world and the incoming world within the same prop budget', () => {
  const scene = new THREE.Scene();
  const scenery = new ParallaxScenery(scene);
  const toxic = BIOMES.findIndex((biome) => biome.id === 'toxic');
  const game = startRun(createGameState(7), undefined, toxic);
  const meshes = scene.children.filter((mesh) => mesh instanceof THREE.InstancedMesh);
  const near = meshes.filter((mesh) => mesh.instanceMatrix.count === layer.count * 2);
  const visibleNear = () => near.filter((mesh) => mesh.visible);
  const countProps = () => meshes.reduce((total, mesh) => total + mesh.count, 0);

  scenery.update(game.distance, 0, game.startBiome);
  expect(visibleNear()).toEqual([near[toxic]]);
  expect(near[toxic].geometry.getAttribute('position').array)
    .toEqual(worldPropGeometry(toxic, layer, body).getAttribute('position').array);
  expect(countProps()).toBe(scenery.activeCount);

  const midpoint = span - span * transitionFraction / 2;
  scenery.update(midpoint - layer.gap * 2, 0, game.startBiome);
  expect(visibleNear()).toEqual([near[toxic], near[toxic + 1]]);
  expect(countProps()).toBe(scenery.activeCount);

  const detailed = visibleNear().map((mesh) => mesh.geometry);
  scenery.setNeon(false);
  expect(near.every((mesh) => mesh.geometry === near[0].geometry)).toBe(true);
  scenery.setNeon(true);
  expect(visibleNear().map((mesh) => mesh.geometry)).toEqual(detailed);

  scenery.update(midpoint + layer.gap * 2, 0, game.startBiome);
  expect(visibleNear()).toEqual([near[toxic + 1]]);
  expect(countProps()).toBe(scenery.activeCount);
  scenery.dispose();
  expect(scene.children).toHaveLength(0);
});
