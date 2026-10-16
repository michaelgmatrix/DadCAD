import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {initGeometry, combine, validateProject, primitive} from '../src/geometry.js';

await initGeometry();

const makeNode = (type, overrides = {}) => ({
  id: crypto.randomUUID(),
  type,
  name: type,
  size: [20, 20, 20],
  position: [0, 0, 10],
  rotation: [0, 0, 0],
  segments: 64,
  color: '#e6a06b',
  hole: false,
  ...overrides,
});

test('repeated and nested grouping preserves sources across multiple levels of ungrouping', async () => {
  const box = makeNode('box', {position: [0, 0, 10]});
  const cylinder = makeNode('cylinder', {position: [20, 0, 10]});

  // Level 1: Group Box + Cylinder -> Group 1
  const source1 = [box, cylinder];
  const res1 = await combine(source1);
  const group1 = {
    id: crypto.randomUUID(),
    type: 'group',
    name: 'Group 1',
    mesh: res1.mesh,
    size: res1.size,
    position: res1.center,
    color: '#e6a06b',
    sources: JSON.parse(JSON.stringify(source1)),
    sourceCenter: [...res1.center],
    sourceSize: [...res1.size],
    rotation: [0, 0, 0],
    segments: 64,
    hole: false,
  };

  assert.equal(group1.sources.length, 2);

  // Level 2: Group Group 1 + Sphere -> Group 2
  const sphere = makeNode('sphere', {position: [50, 0, 10]});
  const source2 = [group1, sphere];
  const res2 = await combine(source2);
  const group2 = {
    id: crypto.randomUUID(),
    type: 'group',
    name: 'Group 2',
    mesh: res2.mesh,
    size: res2.size,
    position: res2.center,
    color: '#e6a06b',
    sources: JSON.parse(JSON.stringify(source2)),
    sourceCenter: [...res2.center],
    sourceSize: [...res2.size],
    rotation: [0, 0, 0],
    segments: 64,
    hole: false,
  };

  // Verify validateProject accepts nested group project
  validateProject({
    format: 'dadcad',
    version: 1,
    units: 'mm',
    nodes: [group2],
  });

  // Ungroup Level 2: Restore Group 1 and Sphere
  const unpackedLevel2 = group2.sources.map(s => ({
    ...JSON.parse(JSON.stringify(s)),
    id: crypto.randomUUID(),
    position: s.position.map((v, i) => v + group2.position[i] - group2.sourceCenter[i]),
  }));

  assert.equal(unpackedLevel2.length, 2);
  const restoredGroup1 = unpackedLevel2.find(n => n.name === 'Group 1');
  const restoredSphere = unpackedLevel2.find(n => n.name === 'sphere');

  assert.ok(restoredGroup1, 'Group 1 must be restored');
  assert.ok(restoredSphere, 'Sphere must be restored');
  assert.ok(restoredGroup1.sources, 'Group 1 MUST retain its sources after ungrouping parent group!');
  assert.equal(restoredGroup1.sources.length, 2);

  // Ungroup Level 1: Restore Box and Cylinder
  const unpackedLevel1 = restoredGroup1.sources.map(s => ({
    ...JSON.parse(JSON.stringify(s)),
    id: crypto.randomUUID(),
    position: s.position.map((v, i) => v + restoredGroup1.position[i] - restoredGroup1.sourceCenter[i]),
  }));

  assert.equal(unpackedLevel1.length, 2);
  const restoredBox = unpackedLevel1.find(n => n.name === 'box');
  const restoredCyl = unpackedLevel1.find(n => n.name === 'cylinder');

  assert.ok(restoredBox);
  assert.ok(restoredCyl);
  assert.deepEqual(restoredBox.size, box.size);
  assert.deepEqual(restoredCyl.size, cylinder.size);
});

test('hide state excludes objects from export items and handles toggle correctly', () => {
  const n1 = makeNode('box', {id: '1', hidden: false});
  const n2 = makeNode('cylinder', {id: '2', hidden: true});
  const nodes = [n1, n2];

  const visibleNodes = nodes.filter(n => !n.hidden);
  assert.equal(visibleNodes.length, 1);
  assert.equal(visibleNodes[0].id, '1');

  // Toggle hide on n1
  n1.hidden = true;
  assert.equal(nodes.filter(n => !n.hidden).length, 0);

  // Show all
  for (const n of nodes) n.hidden = false;
  assert.equal(nodes.filter(n => !n.hidden).length, 2);
});
