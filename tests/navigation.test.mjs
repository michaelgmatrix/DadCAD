import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {screenRelativeDelta,keyboardMoveDelta} from '../src/navigation.js';

test('screen-relative delta in Top view matches cardinal axes', () => {
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
  camera.up.set(0, 1, 0);
  camera.position.set(0, 0, 500);
  camera.lookAt(0, 0, 0);

  const right = screenRelativeDelta(camera, 'arrowright', 1);
  assert.deepEqual(right, {dx: 1, dy: 0});
  const left = screenRelativeDelta(camera, 'arrowleft', 1);
  assert.deepEqual(left, {dx: -1, dy: 0});
  const up = screenRelativeDelta(camera, 'arrowup', 1);
  assert.deepEqual(up, {dx: 0, dy: 1});
  const down = screenRelativeDelta(camera, 'arrowdown', 1);
  assert.deepEqual(down, {dx: 0, dy: -1});
});

test('screen-relative delta in Right view shifts along Y and X', () => {
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
  camera.up.set(0, 0, 1);
  camera.position.set(500, 0, 0);
  camera.lookAt(0, 0, 0);

  const right = screenRelativeDelta(camera, 'arrowright', 1);
  assert.deepEqual(right, {dx: 0, dy: 1});
  const left = screenRelativeDelta(camera, 'arrowleft', 1);
  assert.deepEqual(left, {dx: 0, dy: -1});
  const up = screenRelativeDelta(camera, 'arrowup', 1);
  assert.deepEqual(up, {dx: -1, dy: 0});
  const down = screenRelativeDelta(camera, 'arrowdown', 1);
  assert.deepEqual(down, {dx: 1, dy: 0});
});

test('screen-relative delta in 180-degree rotated view inverts directions', () => {
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
  camera.up.set(0, 0, 1);
  camera.position.set(0, 500, 0);
  camera.lookAt(0, 0, 0);

  const right = screenRelativeDelta(camera, 'arrowright', 1);
  assert.deepEqual(right, {dx: -1, dy: 0});
  const left = screenRelativeDelta(camera, 'arrowleft', 1);
  assert.deepEqual(left, {dx: 1, dy: 0});
  const up = screenRelativeDelta(camera, 'arrowup', 1);
  assert.deepEqual(up, {dx: 0, dy: -1});
  const down = screenRelativeDelta(camera, 'arrowdown', 1);
  assert.deepEqual(down, {dx: 0, dy: 1});
});

test('screen-relative delta in 3D ISO view moves purely horizontally and vertically on screen', () => {
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
  camera.up.set(0, 0, 1);
  camera.position.set(180, -230, 210);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  const p0 = new THREE.Vector3(0, 0, 0).project(camera);

  const right = screenRelativeDelta(camera, 'arrowright', 10);
  const pRight = new THREE.Vector3(right.dx, right.dy, 0).project(camera);
  const dR = pRight.sub(p0);
  assert.ok(dR.x > 0, 'Right arrow moves screen-right');
  assert.ok(Math.abs(dR.y) < 1e-6, 'Right arrow has no vertical screen drift');

  const left = screenRelativeDelta(camera, 'arrowleft', 10);
  const pLeft = new THREE.Vector3(left.dx, left.dy, 0).project(camera);
  const dL = pLeft.sub(p0);
  assert.ok(dL.x < 0, 'Left arrow moves screen-left');
  assert.ok(Math.abs(dL.y) < 1e-6, 'Left arrow has no vertical screen drift');

  const up = screenRelativeDelta(camera, 'arrowup', 10);
  const pUp = new THREE.Vector3(up.dx, up.dy, 0).project(camera);
  const dU = pUp.sub(p0);
  assert.ok(dU.y > 0, 'Up arrow moves screen-up');
  assert.ok(Math.abs(dU.x) < 1e-6, 'Up arrow has no horizontal screen drift');

  const down = screenRelativeDelta(camera, 'arrowdown', 10);
  const pDown = new THREE.Vector3(down.dx, down.dy, 0).project(camera);
  const dD = pDown.sub(p0);
  assert.ok(dD.y < 0, 'Down arrow moves screen-down');
  assert.ok(Math.abs(dD.x) < 1e-6, 'Down arrow has no horizontal screen drift');
});

test('Cmd or Ctrl arrows raise and lower on world Z independent of the camera',()=>{
  const camera=new THREE.OrthographicCamera(-100,100,100,-100,.1,1000);
  camera.up.set(0,0,1);
  for(const position of [[180,-230,210],[0,0,200],[200,0,0]]){
    camera.position.set(...position);camera.lookAt(0,0,0);
    for(const modifier of [{ctrlKey:true},{metaKey:true},{ctrlKey:true,metaKey:true}]){
      assert.deepEqual(keyboardMoveDelta(camera,'arrowup',1,modifier),{dx:0,dy:0,dz:1});
      assert.deepEqual(keyboardMoveDelta(camera,'arrowdown',.1,modifier),{dx:0,dy:0,dz:-.1});
    }
    assert.equal(keyboardMoveDelta(camera,'arrowup',1).dz,0);
    assert.equal(keyboardMoveDelta(camera,'arrowdown',1).dz,0);
  }
});
