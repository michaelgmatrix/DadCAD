import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {planDistribution} from '../src/distribute.js';
import {exactWorldBounds} from '../src/world-bounds.js';

const node = (position, size = [10, 10, 10], id = crypto.randomUUID()) => ({id, position, size, rotation: [0, 0, 0]});
const box = n => new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...n.position), new THREE.Vector3(...n.size));
const close = (a, b, tolerance = 2e-6) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const apply = (nodes, plan) => nodes.forEach((n, i) => n.position = plan.placements[i].position);
const ordered = (plan, axis) => [...plan.placements].sort((a, b) => a.after.min.getComponent(axis) - b.after.min.getComponent(axis));

test('axis distribution preserves the extent and equalizes edge gaps for unequal sizes', () => {
  const nodes = [node([0, 2, 5], [10, 4, 10]), node([30, 8, 6], [20, 8, 12]), node([100, -4, 10], [30, 6, 20])];
  const before = structuredClone(nodes);
  const plan = planDistribution(nodes, box, {pattern: 'x'});
  const sorted = ordered(plan, 0);
  close(sorted[0].after.min.x, -5); close(sorted[2].after.max.x, 115);
  close(sorted[1].after.min.x - sorted[0].after.max.x, 30);
  close(sorted[2].after.min.x - sorted[1].after.max.x, 30);
  plan.placements.forEach((p, i) => assert.deepEqual(p.position.slice(1), nodes[i].position.slice(1)));
  assert.deepEqual(nodes, before, 'Preview must not change the model');
  apply(nodes, plan);
  assert.equal(planDistribution(nodes, box, {pattern: 'x'}).moved, false);
});

test('explicit spacing works on all three axes, including touching at zero gap', () => {
  for (const [axis, pattern] of ['x', 'y', 'z'].entries()) {
    const nodes = [node([1, 2, 3]), node([15, 20, 30]), node([90, 80, 70])];
    const plan = planDistribution(nodes, box, {pattern, gap: 0});
    const sorted = ordered(plan, axis);
    for (let i = 1; i < 3; i++) close(sorted[i].after.min.getComponent(axis), sorted[i - 1].after.max.getComponent(axis));
    plan.placements.forEach((p, i) => p.position.forEach((value, a) => {if (a !== axis) assert.equal(value, nodes[i].position[a]);}));
  }
});

test('overlapping objects expand around the original center without overlap', () => {
  const nodes = Array.from({length: 3}, () => node([12, 0, 5]));
  const plan = planDistribution(nodes, box, {pattern: 'x'});
  assert.equal(plan.gap, 5);
  assert.deepEqual(plan.placements.map(p => p.position[0]), [-3, 12, 27]);
});

test('Auto recognizes elongated axes, grids, rings, and coincident selections', () => {
  for (const [axis, pattern] of ['x', 'y', 'z'].entries()) {
    const nodes = [0, 25, 100].map(v => {const p = [0, 0, 0]; p[axis] = v; return node(p);});
    assert.equal(planDistribution(nodes, box).pattern, pattern);
  }
  assert.equal(planDistribution([[0, 0], [0, 50], [50, 0], [50, 50]].map(([x, y]) => node([x, y, 5])), box).pattern, 'grid');
  const ring = Array.from({length: 8}, (_, i) => node([60 + 50 * Math.cos(i * Math.PI / 4), -20 + 50 * Math.sin(i * Math.PI / 4), 5]));
  assert.equal(planDistribution(ring, box).pattern, 'circle');
  assert.equal(planDistribution(Array.from({length: 6}, () => node([0, 0, 5])), box).pattern, 'grid');
});

test('grid uses equal cell spacing, centers an incomplete last row, and preserves heights', () => {
  const nodes = Array.from({length: 5}, (_, i) => node([i * 3, i * 7, 5 + i], [10 + i * 2, 12, 10]));
  const plan = planDistribution(nodes, box, {pattern: 'grid', columns: 3, gap: 4});
  const rows = new Map();
  for (const p of plan.placements) {const row = rows.get(p.position[1]) || []; row.push(p.position[0]); rows.set(p.position[1], row);}
  assert.equal(rows.size, 2);
  for (const row of rows.values()) {
    row.sort((a, b) => a - b);
    for (let i = 1; i < row.length; i++) close(row[i] - row[i - 1], 22);
    close((row[0] + row.at(-1)) / 2, 6);
  }
  plan.placements.forEach((p, i) => assert.equal(p.position[2], nodes[i].position[2]));
  apply(nodes, plan);
  assert.equal(planDistribution(nodes, box, {pattern: 'grid', columns: 3, gap: 4}).moved, false);
});

test('circle has equal angles and clearance between every pair of different-sized parts', () => {
  const nodes = Array.from({length: 7}, (_, i) => node([0, 0, 10 + i], [8 + i * 3, 9 + i, 10]));
  const plan = planDistribution(nodes, box, {pattern: 'circle', gap: 3});
  const angles = plan.placements.map(p => Math.atan2(p.position[1], p.position[0])).sort((a, b) => a - b);
  angles.forEach((angle, i) => close(i ? angle - angles[i - 1] : angle + 2 * Math.PI - angles.at(-1), 2 * Math.PI / 7));
  plan.placements.forEach((p, i) => {
    close(Math.hypot(...p.position.slice(0, 2)), plan.radius);
    assert.equal(p.position[2], nodes[i].position[2]);
    for (let j = i + 1; j < nodes.length; j++) {
      const q = plan.placements[j];
      const distance = Math.hypot(p.position[0] - q.position[0], p.position[1] - q.position[1]);
      assert.ok(distance + 2e-6 >= Math.hypot(...nodes[i].size.slice(0, 2)) / 2 + Math.hypot(...nodes[j].size.slice(0, 2)) / 2 + 3);
    }
  });
});

test('transformed off-center mesh bounds determine spacing instead of object origins', () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1).translate(.3, 0, 0);
  const nodes = [node([0, 0, 5], [20, 10, 10]), node([45, 0, 5], [10, 8, 10]), node([75, 0, 5])];
  nodes[0].rotation[2] = 45;
  const meshes = new Map(nodes.map(n => {
    const mesh = new THREE.Mesh(geometry);
    mesh.position.fromArray(n.position); mesh.scale.fromArray(n.size); mesh.rotation.z = n.rotation[2] * Math.PI / 180;
    return [n, mesh];
  }));
  const plan = planDistribution(nodes, n => exactWorldBounds(meshes.get(n)), {pattern: 'x', gap: 7});
  const sorted = ordered(plan, 0);
  for (let i = 1; i < sorted.length; i++) close(sorted[i].after.min.x - sorted[i - 1].after.max.x, 7);
  assert.notEqual(plan.placements[0].after.getCenter(new THREE.Vector3()).x, plan.placements[0].position[0]);
  geometry.dispose();
});

test('invalid input and impossible clearance fail without modifying any selected object', () => {
  const nodes = [node([0, 0, 5]), node([20, 0, 5]), node([40, 0, 5])], before = structuredClone(nodes);
  for (const options of [{pattern: 'nope'}, {gap: -1}, {gap: NaN}, {gap: Infinity}, {pattern: 'grid', columns: 1.5}, {pattern: 'grid', columns: 4}, {pattern: 'circle', radius: 1}]) {
    assert.throws(() => planDistribution(nodes, box, options));
    assert.deepEqual(nodes, before);
  }
  assert.throws(() => planDistribution([], box), /at least two/);
  assert.throws(() => planDistribution([node([99999, 0, 5]), node([99999, 0, 5])], box, {pattern: 'x', gap: 100}), /position limit/);
});

test('300-object layouts remain finite and complete', () => {
  const nodes = Array.from({length: 300}, () => node([0, 0, 5]));
  for (const pattern of ['grid', 'circle']) {
    const plan = planDistribution(nodes, box, {pattern});
    assert.equal(plan.placements.length, 300);
    assert.ok(plan.placements.every(p => p.position.every(Number.isFinite)));
  }
});
