// Particles, slashes, shockwaves and floating numbers.
import * as THREE from 'three';
import { el } from '../ui.js';

const MAX = 1400;
const random = (min, max) => min + Math.random() * (max - min);

// A curved blade shape: thick in the middle and pointed at both ends.
function crescent() {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 1.15, 0, 2.4, false);
  shape.absarc(-0.1, -0.16, 1, 2.35, 0.1, true);
  return new THREE.ShapeGeometry(shape, 20);
}

// Colors are reused, because making thousands of small objects causes stutters.
const palette = new Map();
function colorOf(text) {
  if (!palette.has(text)) palette.set(text, new THREE.Color(text));
  return palette.get(text);
}

export class Effects {
  constructor(engine) {
    this.engine = engine;
    this.live = [];
    this.floaters = [];
    this.layer = document.getElementById('floaters');

    const geometry = new THREE.BufferGeometry();
    this.attributes = {};
    for (const [name, size] of [['position', 3], ['color', 3], ['look', 3]]) {
      this.attributes[name] = new THREE.BufferAttribute(new Float32Array(MAX * size), size);
      this.attributes[name].setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, this.attributes[name]);
    }
    // look = size, opacity, glow. Glowing particles add light; the others cover what is behind.
    this.material = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 1 } },
      vertexShader: `attribute vec3 color; attribute vec3 look; uniform float scale; varying vec3 tint; varying vec2 shine;
        void main() { tint = color; shine = look.yz; gl_PointSize = look.x * scale;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 tint; varying vec2 shine;
        void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
          float a = shine.x * mix(1.0, 1.0 - d, 0.35 + shine.y * 0.6);
          gl_FragColor = vec4(tint * a, a * (1.0 - shine.y)); }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    engine.scene.add(this.points);
    engine.updaters.add((dt) => this.update(dt));
  }

  // Throws out particles. `aim` sends them in a direction instead of everywhere.
  burst(at, { count = 20, colors = ['#ffd36b'], speed = 4, up = 2, gravity = 9, life = 0.7, size = 0.3,
    spread = 0.1, glow = 0.45, aim = null, drag = 1.5 } = {}) {
    for (let i = 0; i < count && this.live.length < MAX; i += 1) {
      const velocity = new THREE.Vector3(random(-1, 1), random(-1, 1), random(-1, 1)).normalize()
        .multiplyScalar(speed * random(0.3, 1));
      velocity.y += up * random(0.5, 1);
      if (aim) velocity.addScaledVector(aim, random(0.8, 1.2));
      this.live.push({
        position: at.clone().add(new THREE.Vector3(random(-spread, spread), random(-spread, spread), random(-spread, spread))),
        velocity, gravity, drag, glow, size: size * random(0.6, 1.3), age: 0, life: life * random(0.6, 1.2),
        color: colorOf(colors[Math.floor(Math.random() * colors.length)]),
      });
    }
  }

  // A flat shape that grows and fades, used for slashes and shockwaves.
  async flare(geometry, at, { color, seconds, from, to, turn = 0, tilt = null }) {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false,
      depthTest: false, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(at);
    mesh.renderOrder = 9;
    if (tilt) mesh.quaternion.copy(tilt);
    else mesh.rotation.x = -Math.PI / 2;
    this.engine.scene.add(mesh);
    const start = mesh.quaternion.clone();
    await this.engine.tween(seconds, (t) => {
      mesh.scale.setScalar(from + (to - from) * (1 - (1 - t) ** 2));
      mesh.quaternion.copy(start).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn * t));
      material.opacity = 1 - t * t;
    });
    mesh.removeFromParent();
    geometry.dispose();
    material.dispose();
  }

  slash(at, color = '#fff4cf', size = 1) {
    const tilt = this.engine.camera.quaternion.clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), random(0.2, 1.4)));
    this.flare(crescent(), at, { color, seconds: 0.32, from: 0.7 * size, to: 1.4 * size, turn: -2.4, tilt });
  }

  shockwave(at, color = '#ffd9a0', size = 3) {
    this.flare(new THREE.RingGeometry(0.8, 1, 40), at.clone().setY(0.12), { color, seconds: 0.5, from: 0.2, to: size });
  }

  // Sends objects flying from one place to another, one after the other.
  // `create(i)` returns a 3D object that points along +z, `land(i)` runs on arrival.
  async projectiles(count, create, from, to, { seconds = 0.35, gap = 0.08, arc = 0, spin = 0, trail = null, land = () => {} } = {}) {
    await Promise.all(Array.from({ length: count }, async (_, i) => {
      if (i) await this.engine.tween(i * gap);
      const object = create(i);
      const [start, end] = [from(i), to(i)];
      object.position.copy(start);
      object.lookAt(end);
      this.engine.scene.add(object);
      await this.engine.tween(seconds, (t) => {
        object.position.lerpVectors(start, end, t);
        object.position.y += Math.sin(t * Math.PI) * arc;
        if (spin) object.rotateX(spin);
        if (trail) this.burst(object.position, trail);
      });
      object.removeFromParent();
      land(i);
    }));
  }

  // Text that rises and fades. It is ordinary HTML, so it stays sharp.
  float(at, text, kind = '') {
    const node = el('div', { class: `floater ${kind}` }, text);
    node.style.transform = 'translate(-999px, 0)'; // placed by the next frame
    this.layer.append(node);
    this.floaters.push({ node, at: at.clone(), age: 0 });
  }

  update(dt) {
    // Remove finished particles without creating a new list every frame.
    let kept = 0;
    for (const particle of this.live) {
      particle.age += dt;
      if (particle.age < particle.life) this.live[kept++] = particle;
    }
    this.live.length = kept;
    this.points.visible = kept > 0;
    const { position, color, look } = this.attributes;
    this.live.forEach((particle, i) => {
      particle.velocity.multiplyScalar(Math.exp(-particle.drag * dt));
      particle.velocity.y -= particle.gravity * dt;
      particle.position.addScaledVector(particle.velocity, dt);
      if (particle.position.y < 0.05 && particle.gravity > 0) {
        particle.position.y = 0.05;
        particle.velocity.y *= -0.4;
      }
      const left = 1 - particle.age / particle.life;
      position.setXYZ(i, particle.position.x, particle.position.y, particle.position.z);
      color.setXYZ(i, particle.color.r, particle.color.g, particle.color.b);
      look.setXYZ(i, particle.size * (0.4 + 0.6 * left), Math.min(1, left * 2), particle.glow);
    });
    this.points.geometry.setDrawRange(0, this.live.length);
    if (kept) {
      for (const attribute of [position, color, look]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, kept * 3); // send only the part in use
        attribute.needsUpdate = true;
      }
    }
    this.material.uniforms.scale.value = this.engine.pixelsPerUnit ?? 1;

    this.floaters = this.floaters.filter((floater) => {
      floater.age += dt;
      if (floater.age > 1.2) {
        floater.node.remove();
        return false;
      }
      const { x, y } = this.engine.toScreen(floater.at);
      floater.node.style.transform = `translate(${x}px, ${y - 60 * (1 - (1 - floater.age / 1.2) ** 2)}px) translate(-50%, -50%)`;
      floater.node.style.opacity = Math.min(1, (1.2 - floater.age) * 3);
      return true;
    });
  }
}
