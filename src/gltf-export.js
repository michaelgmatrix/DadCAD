import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// Polyfill FileReader in environments where it is missing (such as Node.js test runners)
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then(buf => {
        this.result = buf;
        this.onloadend?.();
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buf => {
        this.result = 'data:application/octet-stream;base64,' + Buffer.from(buf).toString('base64');
        this.onloadend?.();
      });
    }
  };
}

export function applyUnityTransform(root) {
  const unityMatrix = new THREE.Matrix4().makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(0.001, 0.001, 0.001));
  const rotQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const rotQuatInv = rotQuat.clone().invert();

  root.traverse((node) => {
    if (node.isMesh && node.geometry) {
      node.geometry = node.geometry.clone();
      node.geometry.applyMatrix4(unityMatrix);
      node.geometry.computeVertexNormals();
      node.geometry.normalizeNormals();
      if (node.material) {
        if (Array.isArray(node.material)) {
          node.material = node.material.map(m => m.clone());
        } else {
          node.material = node.material.clone();
          if (!node.material.name) {
            node.material.name = node.name ? `${node.name}_Material` : 'Material';
          }
        }
      }
    }
    if (node !== root) {
      node.position.applyMatrix4(unityMatrix);
      node.quaternion.premultiply(rotQuat).multiply(rotQuatInv);
    }
  });

  if (root.isMesh && root.position) {
    root.position.applyMatrix4(unityMatrix);
    root.quaternion.premultiply(rotQuat).multiply(rotQuatInv);
  }
}

export function meshToThree(meshData, materialOptions = {}) {
  const {
    name,
    materialName,
    unity: unityOpt,
    color,
    roughness,
    metalness,
    ...restProps
  } = materialOptions;
  const unity = unityOpt !== false;
  const geometry = new THREE.BufferGeometry();
  const srcVerts = meshData.vertices;
  const count = srcVerts.length;
  const positions = new Float32Array(count);

  if (unity) {
    // Convert CAD (mm, Z-up) to Unity (meters, Y-up):
    // (x, y, z) -> (x / 1000, z / 1000, -y / 1000)
    for (let i = 0; i < count; i += 3) {
      positions[i] = srcVerts[i] / 1000;
      positions[i + 1] = srcVerts[i + 2] / 1000;
      positions[i + 2] = -srcVerts[i + 1] / 1000;
    }
  } else {
    positions.set(srcVerts);
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (meshData.triangles && meshData.triangles.length) {
    geometry.setIndex(meshData.triangles);
  }

  if (meshData.normals && meshData.normals.length === count) {
    const srcNormals = meshData.normals;
    const normals = new Float32Array(count);
    if (unity) {
      for (let i = 0; i < count; i += 3) {
        normals[i] = srcNormals[i];
        normals[i + 1] = srcNormals[i + 2];
        normals[i + 2] = -srcNormals[i + 1];
      }
    } else {
      normals.set(srcNormals);
    }
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.normalizeNormals();
  } else {
    geometry.computeVertexNormals();
    geometry.normalizeNormals();
  }

  const objName = name || 'Model';
  const matName = materialName || `${objName}_Material`;
  const material = new THREE.MeshStandardMaterial({
    name: matName,
    color: color ?? 0xe6a06b,
    roughness: roughness ?? 0.67,
    metalness: metalness ?? 0.03,
    ...restProps
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = objName;
  return mesh;
}

export function toExportObject(input, options = {}) {
  if (!input) {
    throw Error('Export input cannot be empty.');
  }
  const unity = options.unity !== false;
  if (input instanceof THREE.Object3D) {
    const cloned = input.clone(true);
    if (options.name) cloned.name = options.name;
    if (unity) {
      applyUnityTransform(cloned);
    }
    return cloned;
  }
  if (Array.isArray(input)) {
    if (input.length > 0 && input[0] instanceof THREE.Object3D) {
      const group = new THREE.Group();
      if (options.name) group.name = options.name;
      for (const obj of input) {
        group.add(obj.clone(true));
      }
      if (unity) {
        applyUnityTransform(group);
      }
      return group;
    }
  }
  if (typeof input === 'object' && Array.isArray(input.vertices)) {
    return meshToThree(input, { ...options.material, name: options.name, unity });
  }
  throw Error('Invalid input for GLTF export: expected THREE.Object3D or mesh data {vertices, triangles}.');
}

export async function exportGLTF(input, options = {}) {
  const exporter = new GLTFExporter();
  const object = toExportObject(input, options);
  const gltfOptions = { binary: false, ...options };
  delete gltfOptions.material;
  delete gltfOptions.name;
  delete gltfOptions.unity;
  return await exporter.parseAsync(object, gltfOptions);
}

export async function exportGLTFText(input, options = {}) {
  const gltf = await exportGLTF(input, options);
  return typeof gltf === 'string' ? gltf : JSON.stringify(gltf, null, 2);
}

export async function exportGLB(input, options = {}) {
  const exporter = new GLTFExporter();
  const object = toExportObject(input, options);
  const gltfOptions = { binary: true, ...options };
  delete gltfOptions.material;
  delete gltfOptions.name;
  delete gltfOptions.unity;
  return await exporter.parseAsync(object, gltfOptions);
}
