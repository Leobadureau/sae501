import * as THREE from "three";
import { SparkRenderer } from "@sparkjsdev/spark";

export const SPAWN_POSITION = new THREE.Vector3(0, 1.5, -3.9);
export const PC_CAMERA_HEIGHT_OFFSET = -0.15;
export const SEATED_CAMERA_POSITION = new THREE.Vector3(
  0.348,
  1.368,
  -5.438
);
export const SEATED_CAMERA_ROTATION = new THREE.Quaternion(
  -0.2423,
  -0.0436,
  -0.0109,
  0.9692
).normalize();
export const SEATED_MAX_LOOK_DOWN = THREE.MathUtils.degToRad(55);
export const SEATED_MAX_LOOK_UP = THREE.MathUtils.degToRad(75);
export const MOVEMENT_RADIUS = 2;

export const scene = new THREE.Scene();
export const movementPerimeter = new THREE.Mesh(
  new THREE.RingGeometry(MOVEMENT_RADIUS - 0.035, MOVEMENT_RADIUS, 96),
  new THREE.MeshBasicMaterial({
    color: 0xffc857,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
);
movementPerimeter.rotation.x = -Math.PI / 2;
movementPerimeter.position.set(SPAWN_POSITION.x, 0.015, SPAWN_POSITION.z);
movementPerimeter.renderOrder = 999;
scene.add(movementPerimeter);

export const camera = new THREE.PerspectiveCamera(
  70,
  window.innerWidth / window.innerHeight,
  0.01,
  1000
);
export const audioListener = new THREE.AudioListener();
camera.add(audioListener);

export const renderer = new THREE.WebGLRenderer({ alpha: true });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
renderer.domElement.style.display = "none";

export const localFrame = new THREE.Group();
scene.add(localFrame);
localFrame.position.copy(SPAWN_POSITION);

const spark = new SparkRenderer({
  renderer,
  maxStdDev: Math.sqrt(5),
  enableLod: false,
});
scene.add(spark);
localFrame.add(camera);

export function createWakeOverlay() {
  const overlay = new THREE.Scene();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      opening: { value: 0 },
      softness: { value: 0 },
      darkness: { value: 1 },
    },
    vertexShader: `
      varying vec2 screenPosition;
      void main() {
        screenPosition = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 screenPosition;
      uniform float opening;
      uniform float softness;
      uniform float darkness;

      void main() {
        float x = screenPosition.x;
        float y = screenPosition.y;
        float curve = sqrt(1.0 - 0.9 * x * x);
        float flatten = smoothstep(0.65, 1.0, opening);
        float center = (0.055 * x + 0.045 * x * x - 0.06) * (1.0 - flatten);
        float upper = center + mix(1.65 * opening * curve, 1.25, flatten);
        float lower = center - mix(0.68 * opening * curve, 1.25, flatten);
        float edge = min(upper - y, y - lower);
        float feather = softness + 0.018;
        float visible = smoothstep(-feather, feather, edge) * smoothstep(0.0, 0.08, opening);
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - visible * (1.0 - darkness));
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  overlay.add(quad);

  return function renderWakeOverlay(opening, softness, darkness) {
    material.uniforms.opening.value = opening;
    material.uniforms.softness.value = softness;
    material.uniforms.darkness.value = darkness;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      // Three renders the clip-space quad in each XR eye viewport.
      renderer.render(overlay, camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  };
}
