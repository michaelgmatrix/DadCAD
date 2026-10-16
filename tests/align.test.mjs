import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {alignObjects, isAligned, stackObjectsZ, AlignTracker} from '../src/align.js';

function makeBox(x, y, z, sizeX = 20, sizeY = 20, sizeZ = 20) {
  const node = {position: [x, y, z], size: [sizeX, sizeY, sizeZ]};
  const getBox = () => new THREE.Box3(
    new THREE.Vector3(node.position[0] - sizeX / 2, node.position[1] - sizeY / 2, node.position[2] - sizeZ / 2),
    new THREE.Vector3(node.position[0] + sizeX / 2, node.position[1] + sizeY / 2, node.position[2] + sizeZ / 2)
  );
  return {node, getBox};
}

test('alignObjects Min aligns along minimum boundary', () => {
  const o1 = makeBox(10, 0, 0, 20, 20, 20); // X spans 0 to 20
  const o2 = makeBox(60, 0, 0, 20, 20, 20); // X spans 50 to 70
  const nodes = [o1.node, o2.node];
  const getBox = n => (n === o1.node ? o1.getBox() : o2.getBox());

  assert.equal(isAligned(nodes, getBox, 'x', 'min'), false);
  alignObjects(nodes, getBox, 'x', 'min');
  assert.equal(isAligned(nodes, getBox, 'x', 'min'), true);
  // Both boxes should now start at X = 0, so centers are 10
  assert.equal(o1.node.position[0], 10);
  assert.equal(o2.node.position[0], 10);
});

test('alignObjects Center aligns centers', () => {
  const o1 = makeBox(10, 0, 0, 20, 20, 20); // min 0, max 20
  const o2 = makeBox(60, 0, 0, 20, 20, 20); // min 50, max 70. Combined: 0 to 70, center 35.
  const nodes = [o1.node, o2.node];
  const getBox = n => (n === o1.node ? o1.getBox() : o2.getBox());

  assert.equal(isAligned(nodes, getBox, 'x', 'center'), false);
  alignObjects(nodes, getBox, 'x', 'center');
  assert.equal(isAligned(nodes, getBox, 'x', 'center'), true);
  assert.equal(o1.node.position[0], 35);
  assert.equal(o2.node.position[0], 35);
});

test('alignObjects Max aligns along maximum boundary', () => {
  const o1 = makeBox(10, 0, 0, 20, 20, 20);
  const o2 = makeBox(60, 0, 0, 20, 20, 20);
  const nodes = [o1.node, o2.node];
  const getBox = n => (n === o1.node ? o1.getBox() : o2.getBox());

  assert.equal(isAligned(nodes, getBox, 'x', 'max'), false);
  alignObjects(nodes, getBox, 'x', 'max');
  assert.equal(isAligned(nodes, getBox, 'x', 'max'), true);
  assert.equal(o1.node.position[0], 60);
  assert.equal(o2.node.position[0], 60);
});

test('alignObjects works for Y and Z axes', () => {
  const o1 = makeBox(0, 10, 5, 20, 20, 10);
  const o2 = makeBox(0, 50, 40, 20, 20, 20);
  const nodes = [o1.node, o2.node];
  const getBox = n => (n === o1.node ? o1.getBox() : o2.getBox());

  alignObjects(nodes, getBox, 'y', 'center');
  assert.equal(isAligned(nodes, getBox, 'y', 'center'), true);
  assert.equal(o1.node.position[1], o2.node.position[1]);

  alignObjects(nodes, getBox, 'z', 'min');
  assert.equal(isAligned(nodes, getBox, 'z', 'min'), true);
  // Z min of o1 was 0, Z min of o2 was 30. Target Z min is 0.
  // o1 height 10, center at 5. o2 height 20, center should be 10.
  assert.equal(o1.node.position[2], 5);
  assert.equal(o2.node.position[2], 10);

  // Calling it again returns moved: false
  const repeat = alignObjects(nodes, getBox, 'z', 'min');
  assert.equal(repeat.moved, false);
});

test('stackObjectsZ stacks shapes on top of each other along Z', () => {
  const o1 = makeBox(0, 0, 10, 20, 20, 20); // Z spans 0 to 20
  const o2 = makeBox(0, 0, 10, 20, 20, 20); // Z spans 0 to 20 (coplanar on bed)
  const nodes = [o1.node, o2.node];
  const getBox = n => (n === o1.node ? o1.getBox() : o2.getBox());

  const res = stackObjectsZ(nodes, getBox);
  assert.equal(res.moved, true);
  assert.equal(o1.node.position[2], 10); // remains on bed: 0 to 20
  assert.equal(o2.node.position[2], 30); // stacked on top: 20 to 40 (center 30)
});

test('AlignTracker reverses alignment when pressed again and turns off', () => {
  const o1 = makeBox(10, 0, 0, 20, 20, 20); // center 10
  const o2 = makeBox(60, 0, 0, 20, 20, 20); // center 60
  const nodes = [o1.node, o2.node];
  const getBox = n => (n === o1.node ? o1.getBox() : o2.getBox());
  const tracker = new AlignTracker();

  // Initially unaligned
  assert.equal(isAligned(nodes, getBox, 'x', 'min'), false);

  // Press 1: record previous positions and align
  tracker.record('x:min', nodes, 'x');
  const res = alignObjects(nodes, getBox, 'x', 'min');
  assert.equal(res.moved, true);
  assert.equal(isAligned(nodes, getBox, 'x', 'min'), true);
  assert.equal(tracker.has('x:min'), true);
  assert.equal(o1.node.position[0], 10);
  assert.equal(o2.node.position[0], 10);

  // Press 2: reverse what it did
  assert.equal(tracker.has('x:min'), true);
  const rev = tracker.restore('x:min', nodes);
  assert.equal(rev.moved, true);
  assert.equal(tracker.has('x:min'), false);
  // Turned off: isAligned is now false
  assert.equal(isAligned(nodes, getBox, 'x', 'min'), false);
  assert.equal(o1.node.position[0], 10);
  assert.equal(o2.node.position[0], 60);
});

test('AlignTracker reverses stack when pressed again', () => {
  const o1 = makeBox(0, 0, 10, 20, 20, 20);
  const o2 = makeBox(0, 0, 10, 20, 20, 20);
  const nodes = [o1.node, o2.node];
  const getBox = n => (n === o1.node ? o1.getBox() : o2.getBox());
  const tracker = new AlignTracker();

  // Stack
  tracker.record('stack:z', nodes, 'z');
  stackObjectsZ(nodes, getBox);
  assert.equal(o1.node.position[2], 10);
  assert.equal(o2.node.position[2], 30);
  assert.equal(tracker.has('stack:z'), true);

  // Reverse stack
  tracker.restore('stack:z', nodes);
  assert.equal(tracker.has('stack:z'), false);
  assert.equal(o1.node.position[2], 10);
  assert.equal(o2.node.position[2], 10);
});

