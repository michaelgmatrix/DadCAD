import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { COLOR_UI_LIGHT, COLOR_UI_DARK, COLOR_ACTIVE, setupModernGizmo, updateGizmoTheme, updateTransformHud, createProtractorDial, updateProtractorDial, createTinkercadGizmo, updateTinkercadGizmo, orientTinkercadHandles, heightDragDelta, getModifierFactor } from '../src/controls.js';

test('setupModernGizmo configures UI colors, spheres for moving, and arrow cones for resizing', () => {
  const dom = {
    style: {},
    addEventListener: () => {},
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 })
  };
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
  const transform = new TransformControls(camera, dom);
  const helper = transform.getHelper();
  const gizmoObj = helper.children.find(c => c.isTransformControlsGizmo);

  assert.ok(gizmoObj, 'TransformControlsGizmo must be present');

  // Upgrade gizmo
  setupModernGizmo(transform);

  // Verify professional UI theme colors (UI color instead of clipart Red/Green/Blue)
  assert.equal(gizmoObj.materialLib.xAxis.color.getHex(), COLOR_UI_LIGHT, 'xAxis is professional UI color');
  assert.equal(gizmoObj.materialLib.yAxis.color.getHex(), COLOR_UI_LIGHT, 'yAxis is professional UI color');
  assert.equal(gizmoObj.materialLib.zAxis.color.getHex(), COLOR_UI_LIGHT, 'zAxis is professional UI color');
  assert.equal(gizmoObj.materialLib.active.color.getHex(), COLOR_ACTIVE, 'active handle is amber gold');

  // 1. Verify TRANSLATE mode uses spheres for moving (NO arrow cones, NO squares)
  const translateSphereIndices = [1, 2, 4, 5, 7, 8];
  for (const idx of translateSphereIndices) {
    const geom = gizmoObj.gizmo.translate.children[idx].geometry;
    assert.equal(geom.type, 'SphereGeometry', `Translate handle at index ${idx} must be a SphereGeometry`);
  }

  // 2. Verify SCALE mode uses arrow/cones for resizing (NO squares/cubes!)
  const scaleConeIndices = [0, 2, 3, 5, 6, 8];
  for (const idx of scaleConeIndices) {
    const geom = gizmoObj.gizmo.scale.children[idx].geometry;
    assert.equal(geom.type, 'ConeGeometry', `Scale handle at index ${idx} must be a directional ConeGeometry arrow`);
  }

  // 3. Verify ROTATE mode uses separate Tinkercad rotate icons with directional arrows
  for (const idx of [1, 2, 3]) {
    const child = gizmoObj.gizmo.rotate.children[idx];
    assert.ok(child, `Rotate handle at index ${idx} must be present`);
    assert.ok(child.geometry.attributes.position.count > 0, `Rotate icon at index ${idx} must have non-empty geometry`);
  }
  // Outer trackball and screen hoops are hidden (Tinkercad-style separate axis icons only)
  assert.equal(gizmoObj.gizmo.rotate.children[0].visible, false, 'outerXYZE should be hidden');
  assert.equal(gizmoObj.gizmo.rotate.children[4].visible, false, 'outerE should be hidden');

  // Center handles: Sphere for translate (omnidirectional movement), Octahedron for scale (non-square)
  assert.equal(gizmoObj.gizmo.translate.children[9].geometry.type, 'SphereGeometry');
  assert.notEqual(gizmoObj.gizmo.scale.children[12].geometry.type, 'BoxGeometry', 'Scale center handle must not be a box/cube');

  // Planar handles: smooth quadrant fans, NOT square plates
  assert.notEqual(gizmoObj.gizmo.translate.children[10].geometry.type, 'BoxGeometry');
  assert.notEqual(gizmoObj.gizmo.scale.children[9].geometry.type, 'BoxGeometry');

  // Theme update: dark mode switches to dark UI accent
  updateGizmoTheme(transform, true);
  assert.equal(gizmoObj.materialLib.xAxis.color.getHex(), COLOR_UI_DARK, 'xAxis updates to dark UI accent');
  assert.equal(gizmoObj.materialLib.yAxis.color.getHex(), COLOR_UI_DARK, 'yAxis updates to dark UI accent');
  assert.equal(gizmoObj.materialLib.zAxis.color.getHex(), COLOR_UI_DARK, 'zAxis updates to dark UI accent');
});

test('updateTransformHud generates intuitive visual feedback with axis, measurement and delta', () => {
  const el = { hidden: true, innerHTML: '' };
  
  updateTransformHud(el, {
    mode: 'Resize',
    axis: 'X',
    prop: 'Width (X)',
    val: '32.5',
    delta: '+12.5'
  });

  assert.equal(el.hidden, false);
  assert.ok(el.innerHTML.includes('hud-axis x'));
  assert.ok(el.innerHTML.includes('Width (X)'));
  assert.ok(el.innerHTML.includes('32.5 mm'));
  assert.ok(el.innerHTML.includes('+12.5 mm'));

  // Test clearing HUD
  updateTransformHud(el, null);
  assert.equal(el.hidden, true);
});

test('createProtractorDial and updateProtractorDial manage Tinkercad-style angle compass dial', () => {
  const dial = createProtractorDial();
  assert.ok(dial, 'Protractor dial group must exist');
  assert.equal(dial.visible, false, 'Protractor starts hidden');
  assert.ok(dial.getObjectByName('disc'), 'Backing disc exists');
  assert.ok(dial.getObjectByName('ring'), 'Outer degree ring exists');
  assert.ok(dial.getObjectByName('ticks'), 'Degree tick marks exist');
  assert.ok(dial.getObjectByName('needle'), 'Needle line exists');

  // Update for X axis
  updateProtractorDial(dial, 'X', Math.PI / 4, false);
  assert.equal(dial.rotation.y, Math.PI / 2);

  // Update for Z axis in dark mode
  updateProtractorDial(dial, 'Z', Math.PI / 2, true);
  assert.equal(dial.rotation.z, 0);
  assert.equal(dial.getObjectByName('ring').material.color.getHex(), COLOR_UI_DARK);
});

test('getModifierFactor scales by 2 for Shift and 0.5 for Ctrl/Cmd', () => {
  assert.equal(getModifierFactor(null), 1);
  assert.equal(getModifierFactor({}), 1);
  assert.equal(getModifierFactor({ shiftKey: true }), 2);
  assert.equal(getModifierFactor({ ctrlKey: true }), 0.5);
  assert.equal(getModifierFactor({ metaKey: true }), 0.5);
  assert.equal(getModifierFactor({ shiftKey: true, ctrlKey: true }), 1);
  assert.equal(getModifierFactor({ shiftKey: true, metaKey: true }), 1);
});

test('createTinkercadGizmo and updateTinkercadGizmo construct and position all Tinkercad handles', () => {
  const gizmo = createTinkercadGizmo();
  assert.ok(gizmo);
  assert.equal(gizmo.visible, false);

  const handles = gizmo.getObjectByName('handles');
  assert.ok(handles);

  // 4 corner handles
  for (let i = 0; i < 4; i++) {
    const corner = handles.getObjectByName(`corner_${i}`);
    assert.ok(corner, `corner_${i} exists`);
    assert.equal(corner.userData.type, 'resize-corner');
  }

  // 4 midpoint handles
  assert.ok(handles.getObjectByName('mid_x0'));
  assert.ok(handles.getObjectByName('mid_x1'));
  assert.ok(handles.getObjectByName('mid_y0'));
  assert.ok(handles.getObjectByName('mid_y1'));

  // Top height handle and elevation cone
  const top = handles.getObjectByName('top_z');
  assert.ok(top);
  assert.equal(top.userData.type, 'resize-top');

  const elev = handles.getObjectByName('elevate_z');
  assert.ok(elev);
  assert.equal(elev.userData.type, 'elevate');

  // 3 Curved rotate icons
  for (const ax of ['x', 'y', 'z']) {
    const rot = handles.getObjectByName(`rot_${ax}`);
    assert.ok(rot, `rot_${ax} exists`);
    assert.equal(rot.userData.type, 'rotate');
  }

  // Position update with Box3
  const box = new THREE.Box3(new THREE.Vector3(-10, -10, 0), new THREE.Vector3(10, 10, 20));
  updateTinkercadGizmo(gizmo, box, false);
  assert.equal(gizmo.visible, true);
  assert.equal(top.position.z, 20);
  assert.ok(elev.position.z > 20);
  assert.equal(handles.getObjectByName('corner_1').position.x, 10);
  assert.equal(handles.getObjectByName('corner_1').position.y, -10);
});


test('rotation arcs open toward the object and preserve their axis planes after camera changes', () => {
  const gizmo = createTinkercadGizmo();
  updateTinkercadGizmo(gizmo, new THREE.Box3(new THREE.Vector3(-10,-10,0), new THREE.Vector3(10,10,20)));
  const camera = new THREE.OrthographicCamera(-100,100,100,-100,0.1,1000);
  camera.up.set(0,0,1);
  for (const position of [[180,-230,210],[-180,230,210],[180,230,210],[-180,-230,210],[0,0,200],[0,-200,0],[200,0,0]]) {
    camera.position.set(...position); camera.lookAt(0,0,0);
    orientTinkercadHandles(gizmo, camera, 800);
    for (const [axis, expected] of [['x',[1,0,0]],['y',[0,1,0]],['z',[0,0,1]]]) {
      const handle = gizmo.getObjectByName('rot_' + axis);
      const normal = new THREE.Vector3(0,0,1).applyQuaternion(handle.quaternion);
      assert.ok(normal.distanceTo(new THREE.Vector3(...expected)) < 1e-10);
      const opening = new THREE.Vector3(0,-1,0).applyQuaternion(handle.quaternion);
      const towardObject = new THREE.Vector3(0,0,10).sub(handle.position);
      towardObject.addScaledVector(normal, -towardObject.dot(normal)).normalize();
      assert.ok(opening.dot(towardObject) > 1 - 1e-10, `${axis} arc must open toward the object in view ${position}`);
    }
  }
});
test('upward height drags increase height in perspective-like, front, and top views', () => {
  const camera = new THREE.OrthographicCamera(-100,100,100,-100,0.1,1000);
  camera.up.set(0,0,1);
  for (const position of [[180,-230,210],[0,-200,0],[0,0,200]]) {
    camera.position.set(...position); camera.lookAt(0,0,0);
    const delta = heightDragDelta(camera,800,0,-40);
    assert.ok(Number.isFinite(delta) && delta > 0);
    assert.equal(heightDragDelta(camera,800,0,40), -delta);
  }
});
