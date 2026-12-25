// The renderer, the fixed isometric camera and the sun.
import * as THREE from 'three';

const CAMERA_OFFSET = new THREE.Vector3(1, 1.05, 1).multiplyScalar(60);
const SHADOW_AREA = 21;
const LOWEST_RESOLUTION = 0.6;

const SCRATCH = new THREE.Vector3();

export class Engine {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#223a2b');
    // Orthographic: things do not shrink with distance, which gives the isometric look.
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 200);

    this.sky = new THREE.HemisphereLight('#dcecff', '#6d7a4f', 1.7);
    this.sun = new THREE.DirectionalLight('#fff0d2', 2.6);
    Object.assign(this.sun.shadow.camera,
      { left: -SHADOW_AREA, right: SHADOW_AREA, top: SHADOW_AREA, bottom: -SHADOW_AREA, near: 1, far: 120 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sky, this.sun, this.sun.target);

    this.focus = new THREE.Vector3(); // what the camera looks at
    this.view = 9;                    // half the height of the visible area
    this.wantedView = 9;
    this.shakeAmount = 0;
    this.shakeAllowed = true;
    this.paused = false;              // true while a panel covers the world
    this.speed = 1;                   // above 1 plays battle animations faster
    this.resolution = 1;              // lowered automatically on slow computers
    this.times = [];
    this.pause = 0;                   // seconds before the resolution may change again
    this.updaters = new Set();
    this.tweens = new Set();
    this.setQuality('medium');
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(quality) {
    const [pixels, shadow] = { low: [1, 0], medium: [1.5, 1024], high: [2, 2048] }[quality];
    this.pixels = Math.min(window.devicePixelRatio, pixels);
    this.resolution = 1;
    this.times = [];
    this.before = null;
    this.pause = 0;
    this.renderer.setPixelRatio(this.pixels);
    // Shadows are half of the drawing work. Except on High, they update every second frame.
    this.renderer.shadowMap.autoUpdate = quality === 'high';
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.enabled = shadow > 0;
    this.sun.castShadow = shadow > 0;
    if (shadow) {
      this.sun.shadow.mapSize.set(shadow, shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.resize();
  }

  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  shake(amount) {
    if (this.shakeAllowed) this.shakeAmount = Math.max(this.shakeAmount, amount);
  }

  // Runs step(0 to 1) over some seconds, and resolves when finished.
  tween(seconds, step = () => {}) {
    return new Promise((resolve) => { this.tweens.add({ seconds, step, resolve, time: 0 }); });
  }

  start() {
    let previous = performance.now();
    this.renderer.setAnimationLoop((now) => {
      const seconds = (now - previous) / 1000;
      previous = now;
      if (this.paused) return; // the last picture stays on screen
      this.watchSpeed(seconds);
      this.frame(Math.min(0.05, seconds));
    });
  }

  // Keeps the game smooth: when frames take too long, it draws fewer pixels. If that
  // does not help (a slow screen, or a busy computer), it goes back to a sharp picture.
  watchSpeed(seconds) {
    if (seconds > 0.25) return; // the tab was hidden, or something was loading
    this.times.push(seconds);
    if (this.times.length < 60) return;
    const typical = this.times.sort((a, b) => a - b)[30]; // the middle one, so single hitches do not count
    this.times = [];

    const { before } = this;
    this.before = null;
    if (before && typical > before.typical * 0.93) {
      this.setResolution(before.resolution);
      this.pause = 20; // about 20 seconds without trying again
    } else if (this.pause > 0) this.pause -= 1;
    else if (typical > 1 / 45 && this.resolution > LOWEST_RESOLUTION) {
      this.before = { typical, resolution: this.resolution };
      this.setResolution(Math.max(LOWEST_RESOLUTION, this.resolution - 0.13));
    } else if (typical < 1 / 57 && this.resolution < 1) {
      // Fast enough: try a sharper picture now and then.
      this.setResolution(Math.min(1, this.resolution + 0.07));
      this.pause = 8;
    }
  }

  setResolution(resolution) {
    this.resolution = resolution;
    this.renderer.setPixelRatio(this.pixels * resolution);
  }

  frame(realTime) {
    const dt = realTime * this.speed;
    for (const tween of [...this.tweens]) {
      tween.time += dt;
      const progress = Math.min(1, tween.time / tween.seconds);
      tween.step(progress);
      if (progress === 1) {
        this.tweens.delete(tween);
        tween.resolve();
      }
    }
    for (const update of this.updaters) update(dt);
    this.updateCamera(dt);
    this.count = (this.count ?? 0) + 1;
    if (this.count % 2) this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }

  updateCamera(dt) {
    const { camera, focus } = this;
    this.view += (this.wantedView - this.view) * Math.min(1, dt * 4);
    const aspect = window.innerWidth / window.innerHeight;
    // On tall phone screens, zoom out so the sides are not cut off.
    const height = aspect < 1 ? this.view * Math.min(1.7, 1 / aspect) : this.view;
    camera.top = height;
    camera.bottom = -height;
    camera.right = height * aspect;
    camera.left = -height * aspect;
    camera.updateProjectionMatrix();
    camera.position.copy(focus).add(CAMERA_OFFSET);
    camera.lookAt(focus);
    if (this.shakeAmount > 0.005) {
      camera.position.x += (Math.random() - 0.5) * this.shakeAmount;
      camera.position.y += (Math.random() - 0.5) * this.shakeAmount;
      this.shakeAmount *= Math.exp(-dt * 7);
    }
    this.pixelsPerUnit = this.renderer.domElement.height / (2 * height);
    this.sun.target.position.copy(focus);
    this.sun.position.set(focus.x - 18, 42, focus.z + 14);
  }

  // Where a point in the world appears on the page, in CSS pixels.
  toScreen(position) {
    const point = SCRATCH.copy(position).project(this.camera);
    return { x: ((point.x + 1) / 2) * window.innerWidth, y: ((1 - point.y) / 2) * window.innerHeight };
  }

  // Which point on the ground is under the mouse.
  toGround(clientX, clientY) {
    const pointer = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, 1 - (clientY / window.innerHeight) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  }
}

export const wait = (engine, seconds) => engine.tween(seconds);
export const easeOut = (t) => 1 - (1 - t) ** 3;
