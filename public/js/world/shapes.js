// Plants and crystals made from simple shapes in code, and the archive's tablets.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Joins shapes into one, with a color for each: [geometry, color, x, y, z, tilt]
function join(pieces) {
  return mergeGeometries(pieces.map(([geometry, color, x = 0, y = 0, z = 0, tilt = 0]) => {
    const piece = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    piece.rotateZ(tilt).translate(x, y, z);
    const { r, g, b } = new THREE.Color(color);
    piece.setAttribute('color', new THREE.BufferAttribute(new Float32Array(piece.attributes.position.count * 3).map((_, i) => [r, g, b][i % 3]), 3));
    return piece;
  }));
}

const cap = [
  [new THREE.SphereGeometry(0.55, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), '#b4485c', 0, 0.8],
  [new THREE.CircleGeometry(0.55, 12).rotateX(Math.PI / 2), '#cbb090', 0, 0.8],
  ...[[0.25, 1.24, 0.18], [-0.28, 1.2, 0.12], [0.05, 1.28, -0.24], [0.4, 1.02, -0.12], [-0.12, 1.12, 0.4]]
    .map((spot) => [new THREE.SphereGeometry(0.08, 6, 4), '#f6ead2', ...spot])];

const builders = {
  // Hats for some of the monsters.
  cap: () => join(cap).translate(0, -0.8, 0),
  crown: () => join([[new THREE.CylinderGeometry(0.4, 0.36, 0.22, 10, 1, true), '#ffc83d'],
    ...[0, 1, 2, 3, 4].map((i) => [new THREE.ConeGeometry(0.11, 0.3, 4), '#ffd966', Math.cos(i * 1.257) * 0.37, 0.24, Math.sin(i * 1.257) * 0.37])]),
  cactus: () => join([
    [new THREE.CapsuleGeometry(0.24, 1.2, 3, 8), '#4f8f4a', 0, 0.8],
    [new THREE.CapsuleGeometry(0.13, 0.35, 3, 6), '#5a9c52', 0.4, 0.8, 0, Math.PI / 2],
    [new THREE.CapsuleGeometry(0.13, 0.4, 3, 6), '#5a9c52', 0.62, 1.05],
    [new THREE.CapsuleGeometry(0.12, 0.25, 3, 6), '#5a9c52', -0.36, 1.05, 0, Math.PI / 2],
    [new THREE.CapsuleGeometry(0.12, 0.3, 3, 6), '#5a9c52', -0.55, 1.25],
    [new THREE.SphereGeometry(0.12, 6, 4), '#e8709a', 0, 1.66]]),
  mushroom: () => join([
    [new THREE.CylinderGeometry(0.14, 0.2, 0.9, 8), '#e8dcc0', 0, 0.45], ...cap]),
  crystal: () => join([
    [new THREE.ConeGeometry(0.28, 1.7, 5), '#a9dcf5', 0, 0.8],
    [new THREE.ConeGeometry(0.2, 1.1, 5), '#cdeefc', 0.32, 0.5, 0.05, -0.35],
    [new THREE.ConeGeometry(0.18, 0.9, 5), '#8cc8ea', -0.28, 0.4, 0.12, 0.4]]),
};
export const isShape = (name) => name in builders;

const made = new Map();
let material;
export function makeShape(name) {
  material ??= new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (!made.has(name)) made.set(name, { parts: [{ geometry: builders[name](), matrix: new THREE.Matrix4() }], material });
  return made.get(name);
}

// Dark stone tablets with glowing rows, like tables in a database.
let tabletMaterials;
export function createTablet(height = 3) {
  if (!tabletMaterials) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    context.fillStyle = '#241d3d';
    context.fillRect(0, 0, 64, 128);
    for (let row = 0; row < 11; row += 1) {
      context.fillStyle = row ? '#7f6cff' : '#8ff5e6';
      context.fillRect(7, 8 + row * 11, 9, 4);
      context.fillRect(20, 8 + row * 11, 12 + ((row * 37) % 26), 4);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const stone = new THREE.MeshLambertMaterial({ color: '#2b2347' });
    const face = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    tabletMaterials = [face, stone, stone, stone, face, stone]; // the two sides facing the camera
  }
  const tablet = new THREE.Mesh(new THREE.BoxGeometry(1.5, height, 0.9), tabletMaterials);
  tablet.position.y = height / 2 - 0.1;
  tablet.castShadow = true;
  const group = new THREE.Group();
  group.add(tablet);
  return group;
}
