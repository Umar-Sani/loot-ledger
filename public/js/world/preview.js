// A small 3D stage that shows a hero, used in the inventory and the settings.
// The game world is paused behind an open panel, so this costs no extra speed.
import * as THREE from 'three';
import { createHero } from './assets.js';

let stage;

function createStage() {
  const canvas = document.createElement('canvas');
  canvas.className = 'preview';
  canvas.setAttribute('aria-label', 'Your hero');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  camera.position.set(0, 1.5, 5.2);
  camera.lookAt(0, 0.95, 0);
  const sun = new THREE.DirectionalLight('#fff0d2', 2.8);
  sun.position.set(2, 4, 4);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.14, 40), new THREE.MeshLambertMaterial({ color: '#6f8f5c' }));
  floor.position.y = -0.07;
  scene.add(new THREE.HemisphereLight('#e6f0ff', '#7d8a62', 2), sun, floor);

  // Drag to turn the hero.
  let turn = 0.35;
  let dragging = false;
  canvas.addEventListener('pointerdown', (event) => {
    dragging = true;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => { if (dragging) turn += event.movementX * 0.012; });
  canvas.addEventListener('pointerup', () => { dragging = false; });

  const made = { canvas, scene, actor: null, request: 0 };
  let previous = 0;
  made.frame = (now) => {
    // Stops by itself when the panel closes.
    if (!canvas.isConnected) {
      made.running = false;
      return;
    }
    requestAnimationFrame(made.frame);
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !made.actor) return;
    if (made.width !== width || made.height !== height) {
      Object.assign(made, { width, height });
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    made.actor.update(Math.min(0.05, (now - previous) / 1000));
    previous = now;
    made.actor.root.rotation.y = turn;
    renderer.render(scene, camera);
  };
  return made;
}

// Returns the canvas. Changing the hero or the gear only swaps the character.
export function heroPreview(hero, gear) {
  stage ??= createStage();
  const request = ++stage.request;
  createHero(hero, gear).then((actor) => {
    if (request !== stage.request) {
      actor.dispose();
      return;
    }
    stage.actor?.dispose();
    stage.actor = actor;
    stage.scene.add(actor.root);
    actor.playOnce('cheer', 1);
  }).catch(() => {}); // without the picture, the panel still works
  // The canvas joins the page after this function returns.
  setTimeout(() => {
    if (stage.running) return;
    stage.running = true;
    requestAnimationFrame(stage.frame);
  });
  return stage.canvas;
}
