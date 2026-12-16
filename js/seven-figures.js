import * as THREE from "three";
import { SplatMesh } from "@sparkjsdev/spark";

// FR_4 : « des silhouettes vêtues de blanc », puis « les silhouettes disparurent ».
const APPEAR = 64.3;
const FLEE = 87.45;
const FADE_OUT = 2.8;
const CLEARING = new THREE.Vector3(0.4, 0, -8.428);
const PLACEMENTS = [
  [-5.45, 1.15, -8.52, 1.03], // À l'aplomb du tronc à l'ouest.
  [-3.75, 0.72, -10.65, 0.95],
  [0.75, 0.41, -14.50, 1.07],
  [3.30, 0.40, -9.60, 1.00],
  [4.1, 0.16, -6.25, 0.97],
  [3.42, 0.12, -2.52, 1.03],
  [-5.35, 0.81, -0.75, 0.99], // En retrait derrière la lisière nord-ouest.
];

const smooth = (value) => THREE.MathUtils.smoothstep(value, 0, 1);

function drapedGeometry(profile, phase, folds) {
  const segments = 36;
  const vertices = [];
  const indices = [];
  for (const [y, width, depth, shiftX = 0, shiftZ = 0] of profile) {
    for (let j = 0; j < segments; j++) {
      const angle = j * Math.PI * 2 / segments;
      const fold = Math.sin(angle * 7 + phase + y * 1.7)
        + 0.43 * Math.cos(angle * 13 - phase - y * 2.4);
      const radius = 1 + folds * fold;
      vertices.push(shiftX + Math.sin(angle) * width * radius,
        y + folds * width * 0.45 * fold, shiftZ + Math.cos(angle) * depth * radius);
    }
  }
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * segments + j;
      const b = i * segments + (j + 1) % segments;
      indices.push(a, b, a + segments, b, b + segments, a + segments);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeFigure(index) {
  const [x, y, z, height] = PLACEMENTS[index];
  const root = new THREE.Group();
  root.position.set(x, y, z);
  root.rotation.y = Math.atan2(CLEARING.x - x, CLEARING.z - z) + 0.22 * Math.sin(index * 2.3);
  root.scale.setScalar(height);

  const phase = index * 1.73;
  const clock = { value: 0 };
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clothTime = clock;
    shader.vertexShader = "uniform float clothTime;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float sway = 1.0 - smoothstep(0.0, 1.45, position.y);
      transformed.x += 0.014 * sway * sin(clothTime * 1.35 + position.y * 3.8 + position.z * 6.0);
      transformed.z += 0.008 * sway * cos(clothTime * 1.1 + position.x * 7.0 + position.y * 5.0);`
    );
  };

  // A continuous contour keeps opacity uniform across the hood, shoulders and sleeves.
  const geometry = drapedGeometry([
    [-.025, .27, .21], [.10, .28, .22], [.36, .245, .20],
    [.65, .225, .18], [.79, .23, .165], [.87, .27, .16],
    [1.01, .285, .157], [1.23, .275, .15], [1.37, .246, .147],
    [1.43, .222, .143], [1.47, .175, .132], [1.5, .119, .114],
    [1.54, .112, .127, 0, .009], [1.62, .124, .143, 0, .018],
    [1.69, .119, .13, 0, .021], [1.75, .098, .106, 0, .017],
    [1.79, .063, .068, 0, .009], [1.81, 0, 0],
  ], phase, .036);
  const shadow = new THREE.Color(0x10151e);
  const positions = geometry.getAttribute("position");
  const colors = [];
  for (let i = 0; i < positions.count; i++) {
    const hem = THREE.MathUtils.smoothstep(positions.getY(i), .02, .83);
    colors.push(shadow.r, shadow.g, shadow.b, hem);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  const silhouette = new THREE.Mesh(geometry, material);
  silhouette.renderOrder = 6;
  root.add(silhouette);

  return { root, material, clock, phase };
}

function createClearingFog() {
  const columns = 17;
  const rows = 20;
  const layers = 5;

  return new SplatMesh({
    maxSplats: columns * rows * layers,
    lod: false,
    editable: false,
    raycastable: false,
    constructSplats(splats) {
      const center = new THREE.Vector3();
      const scales = new THREE.Vector3();
      const rotation = new THREE.Quaternion();
      const color = new THREE.Color(0.42, 0.46, 0.49);
      let seed = 1649;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const x = (column - (columns - 1) / 2) * 1.15;
          const z = (row - (rows - 1) / 2) * 1.15;
          const edge = Math.max(Math.abs(x) / 9.2, Math.abs(z) / 10.925);
          const edgeFade = 1 - THREE.MathUtils.smoothstep(edge, 0.77, 1);
          if (edgeFade === 0) continue;

          // Thicker in the hollows, with a higher bank on the west side.
          const westBank = 0.48 * (1 - smooth((x + 5.5) / 6));
          const density = 0.73 + 0.17 * Math.sin(x * 0.54 + z * 0.31)
            + 0.10 * Math.cos(z * 0.73 - x * 0.21);

          for (let layer = 0; layer < layers; layer++) {
            center.set(x + (random() - 0.5) * 0.92,
              westBank + 0.12 + layer * 0.49 + random() * 0.25,
              z + (random() - 0.5) * 0.92);
            scales.set(0.72 + random() * 0.57, 0.20 + random() * 0.14,
              0.70 + random() * 0.51);
            rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, random() * Math.PI);
            const opacity = 0.48 * density * edgeFade * Math.exp(-layer * 0.50);
            splats.pushSplat(center, scales, rotation, opacity, color);
          }
        }
      }
    },
  });
}

function createWhisperBuffer(context) {
  // Shape unvoiced breath into varying syllables using pairs of vocal formants.
  const rate = 22050;
  const syllables = [[0.35, 0.31, 550, 1700], [0.74, 0.23, 370, 2280],
    [1.10, 0.41, 640, 1420], [2.28, 0.30, 430, 2100], [2.68, 0.50, 520, 1600],
    [4.12, 0.38, 330, 2550], [4.60, 0.29, 680, 1500], [5.06, 0.56, 440, 1900]];
  const buffer = context.createBuffer(1, rate * 7, rate);
  const samples = buffer.getChannelData(0);
  for (const [start, duration, low, high] of syllables) {
    const offset = Math.round(start * rate);
    const count = Math.round(duration * rate);
    const resonators = [low, high, 3400].map((frequency) => ({
      coefficient: 1.86 * Math.cos(2 * Math.PI * frequency / rate), last: 0, previous: 0,
    }));
    for (let i = 0; i < count; i++) {
      const noise = Math.random() * 2 - 1;
      let breath = 0;
      for (const [band, filter] of resonators.entries()) {
        const sample = noise * 0.13 + filter.coefficient * filter.last - 0.865 * filter.previous;
        filter.previous = filter.last;
        filter.last = sample;
        breath += sample * [0.57, 0.37, 0.22][band];
      }
      samples[offset + i] = breath * Math.sin(Math.PI * i / count) ** 2 * 0.62;
    }
  }
  return buffer;
}

export function createSevenFigures(scene, listener, audio) {
  const fog = createClearingFog();
  fog.position.copy(CLEARING);
  fog.visible = false;
  scene.add(fog);

  const figures = PLACEMENTS.map((_, index) => makeFigure(index));
  for (const { root } of figures) {
    root.visible = false;
    scene.add(root);
  }

  let previewStart = null;
  let whisperBuffer;
  let whispers = [];
  let wasActive = false;

  function updateWhispers(level, elapsed) {
    if (level > 0 && listener.context.state === "running" && !whispers.length) {
      whisperBuffer ??= createWhisperBuffer(listener.context);
      whispers = [0, 2, 4, 6].map((index, i) => {
        const sound = new THREE.PositionalAudio(listener);
        sound.setBuffer(whisperBuffer).setLoop(true).setVolume(0);
        sound.setRefDistance(2).setRolloffFactor(0.85);
        sound.offset = (elapsed + i * 1.73) % whisperBuffer.duration;
        sound.position.y = 1.48;
        figures[index].root.add(sound);
        sound.play();
        return sound;
      });
    }
    for (const sound of whispers) sound.setVolume(0.18 * level);
    if (level === 0 && whispers.length) {
      for (const sound of whispers) {
        sound.stop();
        sound.removeFromParent();
        sound.disconnect();
      }
      whispers = [];
    }
  }

  return {
    preview(now) {
      previewStart = now;
      audio.unlockSpatialAudio();
    },
    update(now, narrationTime, worldVisible) {
      const cueDuration = FLEE - APPEAR;
      const narrationElapsed = (narrationTime ?? -1) - APPEAR;
      const inStory = narrationElapsed >= 0 && narrationElapsed < cueDuration + FADE_OUT;
      if (inStory || !worldVisible || (previewStart !== null && now - previewStart >= cueDuration + FADE_OUT)) {
        previewStart = null;
      }
      const elapsed = inStory ? narrationElapsed : previewStart === null ? -1 : now - previewStart;
      const active = worldVisible && elapsed >= 0;
      if (!active && !wasActive) return false;
      wasActive = active;

      const fade = active ? 1 - smooth((elapsed - cueDuration) / FADE_OUT) : 0;
      const fogRise = smooth(elapsed / 2.4);
      const envelope = fade * smooth(elapsed / 1.55);
      fog.visible = envelope > 0;
      fog.opacity = envelope;
      fog.position.y = CLEARING.y - 1.65 * (1 - fogRise);
      fog.position.x = CLEARING.x + elapsed * 0.055;
      fog.position.z = CLEARING.z + 0.30 * Math.sin(elapsed * 0.23);
      figures.forEach(({ root, material, clock, phase }, index) => {
        const entry = smooth((elapsed - 0.45 - index * 0.16) / 2.3);
        const opacity = fade * entry;
        root.position.y = PLACEMENTS[index][1] - 0.85 * root.scale.y * (1 - entry);
        root.visible = opacity > 0;
        material.opacity = 0.49 * opacity;
        clock.value = elapsed + phase;
      });
      audio.setMusicDucking(1 - 0.28 * envelope);
      updateWhispers(envelope, elapsed);
      return true;
    },
  };
}
