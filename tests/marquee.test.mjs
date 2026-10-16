import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {rectBounds, isObjectInMarquee} from '../src/marquee.js';

test('rectBounds computes correct min, max and rectangular SVG path', () => {
  const r1 = rectBounds([10, 20], [100, 200]);
  assert.equal(r1.minX, 10);
  assert.equal(r1.maxX, 100);
  assert.equal(r1.minY, 20);
  assert.equal(r1.maxY, 200);
  assert.equal(r1.path, 'M 10 20 H 100 V 200 H 10 Z');

  // Dragging backwards/upwards
  const r2 = rectBounds([150, 220], [30, 40]);
  assert.equal(r2.minX, 30);
  assert.equal(r2.maxX, 150);
  assert.equal(r2.minY, 40);
  assert.equal(r2.maxY, 220);
  assert.equal(r2.path, 'M 30 40 H 150 V 220 H 30 Z');
});

test('isObjectInMarquee detects objects whose center or bounds fall in rectangle', () => {
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
  camera.position.set(0, 0, 500);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(20, 20, 20),
    new THREE.MeshBasicMaterial()
  );
  mesh.position.set(0, 0, 0);
  mesh.updateMatrixWorld(true);

  const viewport = {width: 1000, height: 1000};
  // Center (0,0) projects to (500, 500)
  // Inside rect:
  const rectInside = rectBounds([400, 400], [600, 600]);
  assert.equal(isObjectInMarquee(mesh, rectInside, viewport, camera), true);

  // Outside rect:
  const rectOutside = rectBounds([10, 10], [100, 100]);
  assert.equal(isObjectInMarquee(mesh, rectOutside, viewport, camera), false);

  // Touching bounds: mesh spans -10 to +10, which in screen space is around 450 to 550
  const rectTouching = rectBounds([545, 545], [700, 700]);
  assert.equal(isObjectInMarquee(mesh, rectTouching, viewport, camera), true);
});
