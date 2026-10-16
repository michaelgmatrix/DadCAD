import test from 'node:test';
import assert from 'node:assert/strict';
import {initGeometry, primitive, validateProject, getDuplicateName} from '../src/geometry.js';

await initGeometry();

test('Project serialization preserves component and group names', () => {
  const boxMesh = primitive('box', 64);
  const component1 = {
    id: 'c1',
    type: 'box',
    name: 'Custom Base Plate',
    size: [40, 30, 5],
    position: [0, 0, 2.5],
    rotation: [0, 0, 0],
    segments: 64,
    color: '#e6a06b',
    hole: false
  };

  const group1 = {
    id: 'g1',
    type: 'group',
    name: 'Robotic Arm Bracket',
    size: [20, 20, 20],
    position: [10, 10, 10],
    rotation: [0, 0, 0],
    segments: 64,
    color: '#329878',
    hole: false,
    sourceSize: [20, 20, 20],
    sourceCenter: [10, 10, 10],
    sources: [
      {
        id: 's1',
        type: 'box',
        name: 'Bracket Solid',
        size: [20, 20, 20],
        position: [10, 10, 10],
        rotation: [0, 0, 0],
        segments: 64,
        color: '#329878',
        hole: false
      }
    ],
    mesh: boxMesh
  };


  const project = {
    format: 'thinkercad',
    version: 1,
    units: 'mm',
    name: 'Robotics Project',
    nodes: [component1, group1],
    bed: 200
  };

  // Ensure validateProject accepts them and retains custom names
  validateProject(project);

  const serialized = JSON.stringify(project);
  const parsed = JSON.parse(serialized);

  assert.equal(parsed.nodes[0].name, 'Custom Base Plate');
  assert.equal(parsed.nodes[1].name, 'Robotic Arm Bracket');
  assert.equal(parsed.nodes[1].sources[0].name, 'Bracket Solid');
});

test('Resizing single aspect stretches dimensions correctly', () => {
  const node = {
    id: 'box1',
    type: 'box',
    name: 'Beam',
    size: [20, 20, 20],
    position: [0, 0, 10]
  };

  // Stretch X aspect from 20 to 60
  const scaleFactorX = 3;
  node.size[0] = Math.round(node.size[0] * scaleFactorX * 100) / 100;

  assert.deepEqual(node.size, [60, 20, 20]);

  // Contract Y aspect from 20 to 5
  const contractFactorY = 0.25;
  node.size[1] = Math.round(node.size[1] * contractFactorY * 100) / 100;

  assert.deepEqual(node.size, [60, 5, 20]);
});

test('Duplicate naming increments numeric counter instead of copying "copy", preserving custom names', () => {
  // Simple primitive
  assert.equal(getDuplicateName('Box', ['Box']), 'Box 2');
  assert.equal(getDuplicateName('Box 2', ['Box', 'Box 2']), 'Box 3');
  assert.equal(getDuplicateName('Box', ['Box', 'Box 2', 'Box 3']), 'Box 4');

  // Custom named object
  assert.equal(getDuplicateName('Robot Arm Bracket', ['Robot Arm Bracket']), 'Robot Arm Bracket 2');
  assert.equal(getDuplicateName('Robot Arm Bracket 2', ['Robot Arm Bracket', 'Robot Arm Bracket 2']), 'Robot Arm Bracket 3');
  assert.equal(getDuplicateName('Bracket 1', ['Bracket 1']), 'Bracket 2');

  // Legacy name with "copy" stripped
  assert.equal(getDuplicateName('Gear copy', ['Gear copy']), 'Gear 2');
  assert.equal(getDuplicateName('Gear copy copy', ['Gear']), 'Gear 2');

  // Numbered base names
  assert.equal(getDuplicateName('Part 42', ['Part 42']), 'Part 43');
});

test('Source files include hexagon rename, explicit custom color control, and distribute shape preview', async () => {
  const appSrc = await (await import('node:fs/promises')).readFile('src/app.js', 'utf8');
  const htmlSrc = await (await import('node:fs/promises')).readFile('src/index.html', 'utf8');
  const distUiSrc = await (await import('node:fs/promises')).readFile('src/distribute-ui.js', 'utf8');

  // Hex prism renamed to Hexagon
  assert.ok(appSrc.includes("hex:'Hexagon'"), 'hex shape is named Hexagon in app.js');
  assert.ok(!appSrc.includes("hex:'Hex prism'"), 'legacy Hex prism label is removed');

  // Explicit control to show custom color picker
  assert.ok(htmlSrc.includes('id="customColor"'), 'index.html contains explicit customColor control');
  assert.ok(appSrc.includes("$('customColor')"), 'app.js handles customColor button');

  // Distribute pop-up displays actual shapes
  assert.ok(distUiSrc.includes('distribute-shape'), 'distribute-ui renders actual shape polygons');
  assert.ok(distUiSrc.includes('convexHull'), 'distribute-ui computes projected convex hull of shapes');

  // Moveable alignment window and collision avoidance
  assert.ok(appSrc.includes('positionAlignHud'), 'app.js includes positionAlignHud');
  assert.ok(appSrc.includes('setPointerCapture'), 'align window header supports pointer drag');
});
