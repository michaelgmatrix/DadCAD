import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { exportGLTF, exportGLB, exportGLTFText, meshToThree } from '../src/gltf-export.js';
import { initGeometry, combine } from '../src/geometry.js';

await initGeometry();

const node = (type = 'box', extra = {}) => ({
  id: 'test',
  name: 'Test',
  type,
  size: [20, 20, 20],
  position: [0, 0, 10],
  rotation: [0, 0, 0],
  segments: 64,
  color: '#e6a06b',
  hole: false,
  ...extra
});

test('meshToThree converts raw mesh into Three.js Mesh with BufferGeometry', () => {
  const raw = {
    vertices: [0, 0, 0, 10, 0, 0, 0, 10, 0],
    triangles: [0, 1, 2]
  };
  const mesh = meshToThree(raw, { color: '#ff0000' });
  assert.ok(mesh instanceof THREE.Mesh);
  assert.equal(mesh.geometry.attributes.position.count, 3);
  assert.equal(mesh.geometry.index.count, 3);
  assert.ok(mesh.material instanceof THREE.MeshStandardMaterial);
});

test('exportGLTF exports raw mesh data as glTF JSON object', async () => {
  const raw = {
    vertices: [0, 0, 0, 10, 0, 0, 0, 10, 0],
    triangles: [0, 1, 2]
  };
  const gltf = await exportGLTF(raw);
  assert.equal(typeof gltf, 'object');
  assert.ok(gltf.asset);
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(Array.isArray(gltf.scenes));
  assert.ok(Array.isArray(gltf.nodes));
  assert.ok(Array.isArray(gltf.meshes));
});

test('exportGLTFText returns valid serialized JSON string', async () => {
  const raw = {
    vertices: [0, 0, 0, 10, 0, 0, 0, 10, 0],
    triangles: [0, 1, 2]
  };
  const text = await exportGLTFText(raw);
  assert.equal(typeof text, 'string');
  const parsed = JSON.parse(text);
  assert.equal(parsed.asset.version, '2.0');
  assert.ok(parsed.meshes.length > 0);
});

test('exportGLB exports binary glTF ArrayBuffer with valid GLB header', async () => {
  const raw = {
    vertices: [0, 0, 0, 10, 0, 0, 0, 10, 0],
    triangles: [0, 1, 2]
  };
  const glb = await exportGLB(raw);
  assert.ok(glb instanceof ArrayBuffer || glb instanceof Uint8Array);
  const buffer = glb instanceof ArrayBuffer ? glb : glb.buffer;
  assert.ok(buffer.byteLength > 20);
  const view = new DataView(buffer);
  // GLB magic number is 0x46546C67 ('glTF')
  const magic = view.getUint32(0, true);
  assert.equal(magic, 0x46546C67);
  const version = view.getUint32(4, true);
  assert.equal(version, 2);
  const length = view.getUint32(8, true);
  assert.equal(length, buffer.byteLength);
});

test('exportGLTF and exportGLB support Three.js Object3D and Groups directly', async () => {
  const group = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshStandardMaterial({ color: 0x336699 }));
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(5), new THREE.MeshStandardMaterial({ color: 0x993366 }));
  sphere.position.set(15, 0, 0);
  group.add(box, sphere);

  const gltf = await exportGLTF(group);
  assert.equal(gltf.meshes.length, 2);

  const glb = await exportGLB(group);
  const view = new DataView(glb instanceof ArrayBuffer ? glb : glb.buffer);
  assert.equal(view.getUint32(0, true), 0x46546C67);
});

test('combine returns mesh for glb and gltf formats which export cleanly', async () => {
  const solid = node('box', { size: [30, 30, 10], position: [0, 0, 5] });
  const hole = node('cylinder', { size: [10, 10, 20], position: [0, 0, 5], hole: true });
  
  const glbCombine = combine([solid, hole], 'glb');
  assert.ok(glbCombine.stats);
  assert.ok(glbCombine.mesh);
  assert.ok(glbCombine.mesh.vertices.length > 0);
  assert.ok(glbCombine.mesh.triangles.length > 0);

  const glb = await exportGLB(glbCombine.mesh);
  const view = new DataView(glb instanceof ArrayBuffer ? glb : glb.buffer);
  assert.equal(view.getUint32(0, true), 0x46546C67);

  const gltfCombine = combine([solid, hole], 'gltf');
  const gltfText = await exportGLTFText(gltfCombine.mesh);
  const parsed = JSON.parse(gltfText);
  assert.equal(parsed.asset.version, '2.0');
});

test('GLTF export matches Unity needs with Y-up orientation and meter scale', async () => {
  // Box of 100 x 200 x 300 mm sitting on bed at Z = 0 (center at Z = 150)
  const box = node('box', { size: [100, 200, 300], position: [0, 0, 150] });
  const combined = combine([box], 'gltf');
  const gltf = await exportGLTF(combined.mesh, { name: 'UnityCrate', material: { color: '#ff8800' } });

  assert.ok(gltf.meshes.length > 0);
  assert.ok(gltf.nodes.length > 0);
  assert.equal(gltf.nodes[0].name, 'UnityCrate');

  // Verify accessor min/max bounds in meters
  // CAD: X in [-50, 50], Y in [-100, 100], Z in [0, 300]
  // Unity (meters, Y-up): X in [-0.05, 0.05], Y in [0, 0.3], Z in [-0.1, 0.1]
  const posAccessor = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  assert.ok(posAccessor);
  const [minX, minY, minZ] = posAccessor.min;
  const [maxX, maxY, maxZ] = posAccessor.max;

  assert.ok(Math.abs(minX - (-0.05)) < 1e-4, `minX expected -0.05, got ${minX}`);
  assert.ok(Math.abs(maxX - 0.05) < 1e-4, `maxX expected 0.05, got ${maxX}`);
  assert.ok(Math.abs(minY - 0) < 1e-4, `minY expected 0 (grounded on bed in Unity), got ${minY}`);
  assert.ok(Math.abs(maxY - 0.3) < 1e-4, `maxY expected 0.3 (height in Unity), got ${maxY}`);
  assert.ok(Math.abs(minZ - (-0.1)) < 1e-4, `minZ expected -0.1, got ${minZ}`);
  assert.ok(Math.abs(maxZ - 0.1) < 1e-4, `maxZ expected 0.1, got ${maxZ}`);

  // Material has PBR properties for Unity
  assert.ok(gltf.materials.length > 0);
  const mat = gltf.materials[0];
  assert.equal(mat.name, 'UnityCrate_Material');
  assert.ok(mat.pbrMetallicRoughness);
  assert.ok(mat.pbrMetallicRoughness.roughnessFactor !== undefined);
  assert.ok(mat.pbrMetallicRoughness.metallicFactor !== undefined);
  assert.ok(Array.isArray(mat.pbrMetallicRoughness.baseColorFactor));

  // Direct import properties: node has clean transform (no -90 degree pitch on root)
  if (gltf.nodes[0].rotation) {
    const [rx, ry, rz, rw] = gltf.nodes[0].rotation;
    assert.ok(Math.abs(rx) < 1e-4 && Math.abs(ry) < 1e-4 && Math.abs(rz) < 1e-4, 'Root node rotation should be clean');
  }
});
