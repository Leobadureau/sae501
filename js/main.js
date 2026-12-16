import { createFireVolume } from "./fire-volume.js";
import { createNightAir } from "./night-air.js";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { SplatMesh, SparkControls, SparkXr, utils } from "@sparkjsdev/spark";
import { addModelGlow, convertToBasicMaterials, convertToShepherdMaterials, waitForModelTextures } from "./model-materials.js?v=campfire-light-v2";
import { stopAtObstacle } from "./movement-collision.js";
import { createMarkerDetection } from "./marker-detection.js?v=lower-scan-latency-20261116";
import { createAudioSystem } from "./audio.js?v=seven-figures";
import { createSevenFigures } from "./seven-figures.js?v=rising-clearing-fog";
import { createCampfireStory } from "./campfire-story.js?v=canvas-smoke-v5b";
import { createInteractionSystem } from "./interactions.js?v=vr-map-overlay-hands-20261118";
import { createNarrativeController } from "./narrative.js?v=shepherd-seated-reveal";
import { createInventorySystem } from "./inventory.js?v=held-map-dismiss-20261118";
import { createXrTipsBanner } from "./xr-tips.js?v=vr-tips-sequence-20261118";
import {
  SPAWN_POSITION,
  PC_CAMERA_HEIGHT_OFFSET,
  SEATED_CAMERA_POSITION,
  SEATED_CAMERA_ROTATION,
  SEATED_MAX_LOOK_DOWN,
  SEATED_MAX_LOOK_UP,
  MOVEMENT_RADIUS,
  scene,
  movementPerimeter,
  camera,
  audioListener,
  renderer,
  localFrame,
  createWakeOverlay,
} from "./scene.js?v=soft-eyelids";

const RENDER_TIMEOUT_MS = 5 * 1000;
const LOAD_NOTICE_MS = 60_000;
const URL_BASE = ".";
const XR_RENDER_SCALE = 1.5;
const markerOverlay = document.getElementById("marker-overlay");
const modeOverlay = document.getElementById("mode-overlay");
const loadingOverlay = document.getElementById("loading-overlay");
const loadingMessage = document.getElementById("loading-message");
const loadingSpinner = loadingOverlay?.querySelector(".loading-tiles");
const wakeFocus = document.getElementById("wake-focus");
let loadingNotice;
let worldAssetsReady = false;
const pcModeButton = document.getElementById("pc-mode");
const arModeButton = document.getElementById("ar-mode");
const musicToggle = document.getElementById("music-toggle");
const xrButton = document.getElementById("vr-button");
const xrStatus = document.getElementById("xr-status");
const xrTipsBanner = createXrTipsBanner(THREE, camera);
const xrTipMessages = {
  1: "Pincez la sacoche pour la saisir.",
  2: "Pincez le berger pour lui parler.",
  3: "Tendez la main pour ouvrir l’inventaire.",
};
let xrTipStep = 0;

function showXrTip(step) {
  xrTipStep = step;
  xrTipsBanner?.show(xrTipMessages[step]);
}
const audio = createAudioSystem({ THREE, audioListener, scene, renderer, musicToggle });
let inventory = null;
const sevenFigures = createSevenFigures(scene, audioListener, audio);
const sevenFiguresTest = document.getElementById("seven-figures-test");
let campfireStory = null;
let fireModel, shepherdModel, updateFire;
let campfireObstacle = null;
const previousPlayerPosition = new THREE.Vector3();
const xrPlayerTarget = new THREE.Vector3();
const xrPlayerPosition = new THREE.Vector3();
const CAMPFIRE_LIGHT_INTENSITY = 28;
const campfireLight = new THREE.PointLight(0xff8c32, CAMPFIRE_LIGHT_INTENSITY, 5.5, 2);
const campfireTest = document.getElementById("campfire-test");
const localPreview = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
campfireTest?.addEventListener("click", () => campfireStory?.preview());
if (localPreview) {
  sevenFiguresTest?.addEventListener("click", () => sevenFigures.preview(performance.now() / 1000));
}
const markerTracker = createMarkerDetection({
  markerOverlay,
  renderer,
  setWorldVisible,
  enterPcMode,
});
const {
  state: markerDetection,
  setup: setupMarkerDetection,
  detectFrame: detectMarkerFrame,
  updateOverlay: updateMarkerOverlay,
  stop: stopMarkerCamera,
} = markerTracker;

function showLoadingError(message) {
  clearTimeout(loadingNotice);
  if (modeOverlay) modeOverlay.hidden = true;
  if (loadingOverlay) loadingOverlay.hidden = false;
  if (loadingMessage) loadingMessage.textContent = message;
  if (loadingSpinner) loadingSpinner.hidden = true;
}

function watchWorldLoading() {
  clearTimeout(loadingNotice);
  loadingNotice = setTimeout(() => {
    showLoadingError("Le chargement prend trop de temps. Vérifiez votre connexion ou rechargez la page.");
  }, LOAD_NOTICE_MS);
}

function enterPcMode(event) {
  watchWorldLoading();
  if (event) audio.unlockSpatialAudio();
  markerDetection.pcMode = true;
  markerDetection.locked = true;
  markerDetection.enabled = false;
  xrButton.hidden = true;
  xrTipsBanner?.hide();
  camera.position.y = PC_CAMERA_HEIGHT_OFFSET;
  movementPerimeter.visible = false;
  stopMarkerCamera();

  renderer.setClearAlpha(1);
  if (loadingOverlay) loadingOverlay.hidden = false;
  setWorldVisible(true);
  inventory?.setPcActive(true);
  if (modeOverlay) modeOverlay.hidden = true;
}

pcModeButton?.addEventListener("click", enterPcMode);
arModeButton?.addEventListener("click", () => {
  audio.unlockSpatialAudio();
  if (modeOverlay) modeOverlay.hidden = true;
  if (!worldAssetsReady) watchWorldLoading();
  setupMarkerDetection();
});

function setWorldVisible(visible) {
  if (!visible) audio.onWorldHidden();
  renderer.domElement.style.display = visible ? "block" : "none";
  if (markerDetection.video) {
    markerDetection.video.style.display = "block";
  }
  updateMarkerOverlay(visible);
}

const startInPcMode = new URLSearchParams(window.location.search).has("pc");
if (startInPcMode) {
  enterPcMode();
} else {
  markerOverlay.textContent = "Choisissez un mode pour commencer.";
  updateMarkerOverlay(false);
}

let sceneJson;
try {
  const response = await fetch(`${URL_BASE}/data/scene.json`, { cache: "no-cache" });
  if (!response.ok) {
    throw new Error(`Scene manifest request failed with status ${response.status}`);
  }
  sceneJson = await response.json();
} catch (error) {
  console.error("Failed to load the scene manifest.", error);
  showLoadingError("Impossible de charger le monde. Vérifiez votre connexion, puis rechargez la page.");
  throw error;
}
const splats = sceneJson.splats ?? [];
const meshes = sceneJson.meshes ?? [];
const sounds = sceneJson.sounds ?? [];
const splatMeshes = [];

for (const splat of splats) {
  const splatMesh = new SplatMesh({ url: `${URL_BASE}/${splat.filename}`, lod: false });
  splatMesh.position.fromArray(splat.transform?.translation ?? [0, 0, 0]);
  splatMesh.quaternion.fromArray(splat.transform?.quaternion ?? [0, 0, 0, 1]);
  const scale = splat.transform?.scale ?? 1;
  splatMesh.scale.set(scale, scale, scale);
  scene.add(splatMesh);
  splatMeshes.push(splatMesh);
}

audio.loadSounds(sounds, URL_BASE);

// ==========================================
// CHARGEMENT DES MODÈLES 3D
// ==========================================

const gltfLoader = new GLTFLoader();

// Initialisation du décompresseur Draco
const dracoLoader = new DRACOLoader();

dracoLoader.setDecoderPath(
  "https://www.gstatic.com/draco/versioned/decoders/1.5.7/"
);

// Association de Draco au GLTFLoader
gltfLoader.setDRACOLoader(dracoLoader);

const fbxLoader = new FBXLoader();

const interactiveModels = [];
const modelsRevealedByGrab = new Map();
const loadedModels = new Map();
let collectibleModel = null;
const shepherdAnimationStates = new WeakMap();
const activeAnimationMixers = new Set();
const ambientAnimationMixers = new Set();
const cameraFacingFires = new Set();
const activeWalks = new Map();
const activeObjectTransitions = new Set();
const activeModelFades = new Set();
const animationClock = new THREE.Clock();
const ANIMATION_CROSSFADE_DURATION = 0.45;
let seatedViewActive = false;
let pendingSeatedTeleport = false;
let seatedCameraTransition = null;
let desktopViewBeforeXr = null;
let interactionSystem = null;

function updateInteractionHighlights() {
  interactionSystem?.updateHighlights();
}

function applyDesktopSeatedView() {
  localFrame.quaternion.copy(SEATED_CAMERA_ROTATION);
  localFrame.position.copy(SEATED_CAMERA_POSITION).sub(
    camera.position.clone().applyQuaternion(localFrame.quaternion)
  );
  camera.quaternion.identity();
}

function enterSeatedView() {
  seatedViewActive = true;
  if (renderer.xr.isPresenting) {
    pendingSeatedTeleport = true;
  } else {
    const targetQuaternion = SEATED_CAMERA_ROTATION.clone();
    const targetPosition = SEATED_CAMERA_POSITION.clone().sub(
      camera.position.clone().applyQuaternion(targetQuaternion)
    );
    seatedCameraTransition = {
      startPosition: localFrame.position.clone(),
      startQuaternion: localFrame.quaternion.clone(),
      startCameraQuaternion: camera.quaternion.clone(),
      targetPosition,
      targetQuaternion,
      targetCameraQuaternion: new THREE.Quaternion(),
      elapsed: 0,
      duration: 0.9,
      xr: false,
    };
  }
  renderEnabled = true;
  lastMoved = performance.now();
}

function updateSeatedCameraTransition(delta) {
  const transition = seatedCameraTransition;
  if (!transition) return;
  transition.elapsed = Math.min(transition.elapsed + delta, transition.duration);
  const progress = transition.duration > 0 ? transition.elapsed / transition.duration : 1;
  const eased = progress * progress * (3 - 2 * progress);
  localFrame.position.lerpVectors(transition.startPosition, transition.targetPosition, eased);
  localFrame.quaternion.slerpQuaternions(
    transition.startQuaternion,
    transition.targetQuaternion,
    eased
  );
  if (!transition.xr && transition.targetCameraQuaternion) {
    camera.quaternion.slerpQuaternions(
      transition.startCameraQuaternion,
      transition.targetCameraQuaternion,
      eased
    );
  }
  localFrame.updateWorldMatrix(true, true);
  renderEnabled = true;
  lastMoved = performance.now();
  if (progress < 1) return;

  localFrame.position.copy(transition.targetPosition);
  localFrame.quaternion.copy(transition.targetQuaternion);
  if (!transition.xr && transition.targetCameraQuaternion) {
    camera.quaternion.copy(transition.targetCameraQuaternion);
  }
  seatedCameraTransition = null;
  if (transition.xr) {
    xrMovementCenter = null;
    xrMovementStart = null;
    xrMovementRotation = null;
  }
}

function clampSeatedViewPitch() {
  if (!seatedViewActive || !markerDetection.pcMode || xr.session) return;

  const rotation = new THREE.Euler().setFromQuaternion(localFrame.quaternion, "YXZ");
  rotation.x = THREE.MathUtils.clamp(
    rotation.x,
    -SEATED_MAX_LOOK_DOWN,
    SEATED_MAX_LOOK_UP
  );
  localFrame.quaternion.setFromEuler(rotation);
}

function amplifyAnimationRotations(clip, factor) {
  for (const track of clip.tracks) {
    if (!track.name.endsWith(".quaternion") || track.getValueSize() !== 4) continue;

    const values = track.values;
    const reference = new THREE.Quaternion(
      values[0],
      values[1],
      values[2],
      values[3]
    ).normalize();
    const inverseReference = reference.clone().invert();

    for (let index = 0; index < values.length; index += 4) {
      const current = new THREE.Quaternion(
        values[index],
        values[index + 1],
        values[index + 2],
        values[index + 3]
      ).normalize();
      const delta = inverseReference.clone().multiply(current).normalize();
      if (delta.w < 0) {
        delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
      }

      const halfAngle = Math.acos(THREE.MathUtils.clamp(delta.w, -1, 1));
      const sinHalfAngle = Math.sin(halfAngle);
      if (Math.abs(sinHalfAngle) < 1e-6) continue;

      const axis = new THREE.Vector3(
        delta.x / sinHalfAngle,
        delta.y / sinHalfAngle,
        delta.z / sinHalfAngle
      );
      delta.setFromAxisAngle(axis, halfAngle * 2 * factor);
      current.copy(reference).multiply(delta).normalize();
      values[index] = current.x;
      values[index + 1] = current.y;
      values[index + 2] = current.z;
      values[index + 3] = current.w;
    }
  }
}

function softenWalkRotation(track, weight) {
  const values = track.values;
  const reference = new THREE.Quaternion().fromArray(values);
  const pose = new THREE.Quaternion();
  const average = [0, 0, 0, 0];

  for (let index = 0; index < values.length; index += 4) {
    pose.fromArray(values, index);
    // Keep equivalent quaternions on the same hemisphere when averaging.
    const sign = pose.dot(reference) < 0 ? -1 : 1;
    for (let component = 0; component < 4; component++) {
      average[component] += values[index + component] * sign;
    }
  }

  reference.fromArray(average).normalize();
  const blended = new THREE.Quaternion();
  for (let index = 0; index < values.length; index += 4) {
    pose.fromArray(values, index);
    blended.slerpQuaternions(reference, pose, weight).normalize().toArray(values, index);
  }
}

function alignShepherdArmSwing(track, duration) {
  const sampleCount = Math.ceil(duration * 60);
  const interpolator = track.createInterpolant();
  const times = [];
  const values = [];

  // Delay the upper-arm swing so it follows the opposite foot during the stride.
  for (let index = 0; index <= sampleCount; index++) {
    const progress = index / sampleCount;
    const phase = ((index === sampleCount ? 0 : progress) + 0.92) % 1;
    times.push(progress * duration);
    values.push(...interpolator.evaluate(phase * duration));
  }

  const aligned = new THREE.QuaternionKeyframeTrack(track.name, times, values);
  softenWalkRotation(aligned, 0.72);
  return aligned;
}

function prepareShepherdWalkClip(clip) {
  for (const [index, track] of clip.tracks.entries()) {
    if (clip.duration > 0 && /(?:Left|Right)Arm\.quaternion$/.test(track.name)) {
      clip.tracks[index] = alignShepherdArmSwing(track, clip.duration);
      continue;
    }
    if (/(?:UpLeg|Leg|Foot|ToeBase)\.quaternion$/.test(track.name)) {
      softenWalkRotation(track, 0.65);
      continue;
    }
    if (/(?:Spine[12]?|Neck|Head|Shoulder|Arm|ForeArm|Hand)\.quaternion$/.test(track.name)) {
      softenWalkRotation(track, 0.55);
      continue;
    }
    if (!track.name.endsWith(".position") || !track.name.includes("Hips")) continue;
    const values = track.values;
    if (track.getValueSize() !== 3 || values.length < 3) continue;

    const initialY = values[1];
    for (let index = 1; index < values.length; index += 3) {
      values[index] = initialY;
    }
  }
  return clip;
}

function configureAnimatedFire(model, config) {
  const hiddenGeometry = new Set(config.hideGeometry ?? []);
  model.traverse((child) => {
    if (!child.isMesh) return;

    const materials = Array.isArray(child.material)
      ? child.material
      : [child.material];

    if (hiddenGeometry.has(child.name)) {
      for (const material of materials) {
        material.colorWrite = false;
        material.depthWrite = false;
      }
      return;
    }

    child.material = materials.map((material) => new THREE.MeshBasicMaterial({
      map: material.map ?? null,
      alphaMap: material.alphaMap ?? null,
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      alphaTest: 0.1,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
      toneMapped: false,
    }));
    child.renderOrder = 100;
    if (child.material.length === 1) child.material = child.material[0];
  });
}

function updateCameraFacingFires(camera) {
  const cameraPosition = camera.getWorldPosition(new THREE.Vector3());
  for (const model of cameraFacingFires) {
    const firePosition = model.getWorldPosition(new THREE.Vector3());
    model.rotation.y = Math.atan2(
      cameraPosition.x - firePosition.x,
      cameraPosition.z - firePosition.z
    );
  }
}

function playAmbientAnimation(model, clipName) {
  const clip = model.animations.find((animation) => animation.name === clipName);
  if (!clip) {
    console.warn(
      `Animation "${clipName}" not found for ${model.userData.filename}. Available clips: ${model.animations.map((animation) => animation.name).join(", ")}`
    );
    return;
  }

  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.play();
  ambientAnimationMixers.add(mixer);
}

function crossFadeShepherdSeat(state, nextAction, duration = ANIMATION_CROSSFADE_DURATION) {
  const current = state?.seatedAction;
  if (!current || !nextAction || current === nextAction || state.departing) return;
  nextAction.reset().setEffectiveWeight(1).setEffectiveTimeScale(1)
    .crossFadeFrom(current, duration, false).play();
  state.seatedAction = nextAction;
}

function startShepherdSeatedAnimation(model) {
  const clips = model.animations ?? [];
  const walkClip = clips.find((animation) =>
    animation.name.toLocaleLowerCase().includes("walk")
  );
  const mixamoTalkClip = clips.find((clip) => clip.name === "Sitting");
  const talkClip = mixamoTalkClip ?? clips.find((animation) =>
    animation.name.toLocaleLowerCase().includes("parler en étant assis")
  );
  if (!walkClip) {
    console.warn(
      `Animation "walk.001" not found for ${model.userData.filename}. Available clips: ${clips.map((animation) => animation.name).join(", ")}`
    );
  }
  if (!talkClip) {
    console.warn(
      `Animation "parler en étant assis.001" not found for ${model.userData.filename}. Available clips: ${clips.map((animation) => animation.name).join(", ")}`
    );
  }
  const mixer = new THREE.AnimationMixer(model);
  const walkAction = walkClip ? mixer.clipAction(prepareShepherdWalkClip(walkClip.clone())) : null;
  const visibleTalkClip = talkClip?.clone();
  if (visibleTalkClip && !mixamoTalkClip) amplifyAnimationRotations(visibleTalkClip, 6);
  const talkAction = visibleTalkClip
    ? mixer.clipAction(visibleTalkClip)
    : null;
  const animationState = {
    mixer,
    walkClip,
    walkAction,
    talkAction,
    seatedAction: talkAction,
    disapprovalAction: null,
    speakingAction: null,
    speaking: false,
    nextTalkingAt: Infinity,
    departing: false,
  };

  if (talkAction) {
    talkAction.setLoop(THREE.LoopRepeat, Infinity);
    talkAction.clampWhenFinished = true;

    const createSeatedAction = (name) => {
      const clip = clips.find((animation) => animation.name === name);
      if (!clip) return null;
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      return action;
    };
    const variationAction = createSeatedAction("Sitting (1)");
    animationState.disapprovalAction = createSeatedAction("Sitting Disapproval");
    animationState.speakingAction = createSeatedAction("Talking");
    let loopsUntilVariation = 5 + Math.floor(Math.random() * 3);
    if (variationAction) {
      mixer.addEventListener("loop", ({ action }) => {
        if (action !== talkAction || animationState.seatedAction !== talkAction || animationState.speaking || animationState.departing) return;
        if (--loopsUntilVariation > 0) return;
        loopsUntilVariation = 5 + Math.floor(Math.random() * 3);
        crossFadeShepherdSeat(animationState, variationAction, 0.8);
      });
    }
    mixer.addEventListener("finished", ({ action }) => {
      if (animationState.seatedAction !== action || animationState.departing) return;
      if (action === animationState.speakingAction) {
        animationState.nextTalkingAt = Infinity;
        crossFadeShepherdSeat(animationState, talkAction);
      } else if (action === variationAction || action === animationState.disapprovalAction) {
        if (animationState.speaking) animationState.nextTalkingAt = mixer.time + 7;
        crossFadeShepherdSeat(animationState, talkAction, action === variationAction ? 0.8 : ANIMATION_CROSSFADE_DURATION);
      }
    });

    talkAction.play();
    mixer.update(0);
    activeAnimationMixers.add(mixer);
  }
  shepherdAnimationStates.set(model, animationState);
}

function fadeModelOut(model, duration = 1.1) {
  const materials = [];
  model.traverse((child) => {
    if (!child.isMesh) return;
    const list = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of list) {
      if (!material) continue;
      material.transparent = true;
      material.needsUpdate = true;
      materials.push({ material, opacity: material.opacity ?? 1 });
    }
  });

  return new Promise((resolve) => {
    activeModelFades.add({ model, materials, elapsed: 0, duration, resolve });
    renderEnabled = true;
    lastMoved = performance.now();
  });
}

function playShepherdDeparture(model, bag) {
  if (!model) return Promise.resolve();
  const previous = shepherdAnimationStates.get(model);

  if (bag) {
    model.add(bag);
    bag.position.set(0.3, 0.65, 0.12);
    bag.quaternion.identity();
    bag.scale.setScalar(0.1);
    bag.visible = true;
  }

  const { walkClip, walkAction, seatedAction, mixer } = previous ?? {};
  if (!walkClip || !walkAction || !mixer) {
    return fadeModelOut(model);
  }

  previous.departing = true;
  const startPosition = model.position.clone();
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(model.quaternion).normalize();
  const finalPosition = startPosition.clone().addScaledVector(forward, 4.5);
  activeWalks.set(mixer, {
    model,
    startPosition,
    finalPosition,
    elapsed: 0,
    duration: walkClip.duration,
  });
  activeAnimationMixers.add(mixer);
  const stopFootsteps = audio.startShepherdFootsteps(model);
  walkAction.reset().setEffectiveTimeScale(1);
  walkAction.setLoop(THREE.LoopOnce, 1);
  walkAction.clampWhenFinished = true;

  return new Promise((resolve) => {
    mixer.addEventListener("finished", (event) => {
      if (event.action !== walkAction) return;
      model.position.copy(finalPosition);
      activeWalks.delete(mixer);
      activeAnimationMixers.delete(mixer);
      stopFootsteps();
      window.setTimeout(() => {
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
      }, 0);
      void fadeModelOut(model).then(resolve);
    });
    if (seatedAction) walkAction.crossFadeFrom(seatedAction, 0.65, false).play();
    else walkAction.play();
  });
}

function animateObjectTo(object, targetPosition, duration = 0.8, onComplete = () => {}) {
  return new Promise((resolve) => {
    activeObjectTransitions.add({
      object,
      startPosition: object.position.clone(),
      targetPosition: targetPosition.clone(),
      duration,
      elapsed: 0,
      onComplete: () => {
        onComplete();
        resolve();
      },
    });
    renderEnabled = true;
    lastMoved = performance.now();
  });
}

function advanceNarrativeVisuals(delta) {
  for (const transition of activeObjectTransitions) {
    transition.elapsed = Math.min(transition.elapsed + delta, transition.duration);
    const progress = transition.duration > 0 ? transition.elapsed / transition.duration : 1;
    const eased = progress * progress * (3 - 2 * progress);
    transition.object.position.lerpVectors(
      transition.startPosition,
      transition.targetPosition,
      eased
    );
    renderEnabled = true;
    lastMoved = performance.now();
    interactionSystem?.updateHighlights();
    if (progress < 1) continue;
    activeObjectTransitions.delete(transition);
    transition.object.position.copy(transition.targetPosition);
    transition.onComplete();
  }

  for (const fade of activeModelFades) {
    fade.elapsed = Math.min(fade.elapsed + delta, fade.duration);
    const progress = fade.duration > 0 ? fade.elapsed / fade.duration : 1;
    for (const entry of fade.materials) {
      entry.material.opacity = entry.opacity * (1 - progress);
    }
    renderEnabled = true;
    lastMoved = performance.now();
    interactionSystem?.updateHighlights();
    if (progress < 1) continue;
    activeModelFades.delete(fade);
    fade.model.visible = false;
    fade.resolve();
  }
}

function disposeNarrativeVisual(object) {
  object.traverse((child) => {
    child.geometry?.dispose();
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      material?.map?.dispose();
      material?.dispose();
    }
  });
}

let heldNarrativeMap = null;
let heldNarrativeMapPose = null;
const heldMapOverlayScene = new THREE.Scene();

function syncHeldNarrativeMapOverlay() {
  if (!heldNarrativeMap || !heldNarrativeMapPose) return;
  heldNarrativeMapPose.updateWorldMatrix(true, false);
  heldNarrativeMap.position.copy(heldNarrativeMapPose.getWorldPosition(new THREE.Vector3()));
  heldNarrativeMap.quaternion.copy(heldNarrativeMapPose.getWorldQuaternion(new THREE.Quaternion()));
  heldNarrativeMap.scale.copy(heldNarrativeMapPose.getWorldScale(new THREE.Vector3()));
}

function removeHeldNarrativeMap() {
  if (heldNarrativeMap) {
    heldNarrativeMap.parent?.remove(heldNarrativeMap);
    disposeNarrativeVisual(heldNarrativeMap);
    heldNarrativeMap = null;
  }
  heldNarrativeMapPose?.parent?.remove(heldNarrativeMapPose);
  heldNarrativeMapPose = null;
  inventory?.clearHeldItem();
}

function placeNarrativeVisualInFront(object, distance = 0.95) {
  camera.updateWorldMatrix(true, false);
  const cameraPosition = camera.getWorldPosition(new THREE.Vector3());
  const cameraDirection = camera.getWorldDirection(new THREE.Vector3());
  object.position.copy(cameraPosition).addScaledVector(cameraDirection, distance);
  object.quaternion.copy(camera.getWorldQuaternion(new THREE.Quaternion())).multiply(object.quaternion);
  scene.add(object);
  renderEnabled = true;
  lastMoved = performance.now();
  window.setTimeout(() => {
    scene.remove(object);
    disposeNarrativeVisual(object);
  }, 4200);
}

async function showCorsicaMap(holder = null) {
  removeHeldNarrativeMap();
  if (markerDetection.pcMode) {
    await inventory?.showHeldItem("corsica-map");
    renderEnabled = true;
    lastMoved = performance.now();
    return;
  }

  const card = await inventory?.createHeldModel("corsica-map");
  if (!card) return;
  card.userData.narrativeItem = "corsica-map";

  if (renderer.xr.isPresenting && holder?.isObject3D) {
    const wrist = holder.joints?.wrist;
    const anchor = wrist?.visible ? wrist : holder;
    anchor.updateWorldMatrix(true, true);
    const handPosition = anchor.getWorldPosition(new THREE.Vector3());
    const indexBase = holder.joints?.["index-finger-metacarpal"];
    if (wrist?.visible && indexBase?.visible) {
      handPosition.lerp(indexBase.getWorldPosition(new THREE.Vector3()), 0.62);
    }
    camera.updateWorldMatrix(true, false);
    const cameraQuaternion = camera.getWorldQuaternion(new THREE.Quaternion());
    const cameraFacingQuaternion = cameraQuaternion.clone().multiply(card.quaternion);
    if (wrist?.visible) {
      const wristQuaternion = wrist.getWorldQuaternion(new THREE.Quaternion());
      const palmNormal = new THREE.Vector3(0, -1, 0).applyQuaternion(wristQuaternion).normalize();
      const palmFacingQuaternion = wristQuaternion.clone().multiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)
      );
      handPosition.addScaledVector(palmNormal, 0.025);
      card.quaternion.copy(cameraFacingQuaternion).slerp(palmFacingQuaternion, 0.35);
    } else {
      handPosition.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 0.035);
      card.quaternion.copy(cameraFacingQuaternion);
    }
    card.position.copy(handPosition);
    card.visible = true;
    scene.add(card);
    scene.updateMatrixWorld(true);
    anchor.attach(card);

    // Keep the hand-tracked pose, but render the GLB after the splat world so
    // the map cannot disappear behind the reconstructed environment.
    heldNarrativeMapPose = new THREE.Object3D();
    heldNarrativeMapPose.position.copy(card.position);
    heldNarrativeMapPose.quaternion.copy(card.quaternion);
    heldNarrativeMapPose.scale.copy(card.scale);
    anchor.add(heldNarrativeMapPose);
    heldMapOverlayScene.attach(card);
    heldNarrativeMap = card;
    renderEnabled = true;
    lastMoved = performance.now();
    return;
  }

  placeNarrativeVisualInFront(card);
}

function showRope() {
  removeHeldNarrativeMap();
  const rope = new THREE.Group();
  rope.userData.narrativeItem = "rope";
  const material = new THREE.MeshBasicMaterial({ color: 0xb2966d });
  for (let index = 0; index < 5; index += 1) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 8, 32), material);
    loop.material.depthTest = false;
    loop.renderOrder = 1000;
    loop.position.x = (index - 2) * 0.018;
    loop.rotation.z = (index - 2) * 0.14;
    rope.add(loop);
  }
  const tail = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.04, -0.07, 0),
        new THREE.Vector3(0.12, -0.13, 0.01),
        new THREE.Vector3(0.18, -0.08, 0.02),
      ]),
      20,
      0.012,
      8,
      false
    ),
    material
  );
  tail.renderOrder = 1000;
  rope.add(tail);
  placeNarrativeVisualInFront(rope, 0.8);
}

function animateBagHandoff(bag, shepherd) {
  if (!bag || !shepherd) return Promise.resolve();
  scene.attach(bag);
  const start = bag.getWorldPosition(new THREE.Vector3());
  const handOffset = new THREE.Vector3(0.2, 1.25, 0.2)
    .applyQuaternion(shepherd.getWorldQuaternion(new THREE.Quaternion()));
  const target = shepherd.getWorldPosition(new THREE.Vector3()).add(handOffset);
  bag.position.copy(start);
  bag.visible = true;
  return animateObjectTo(bag, target, 0.9, () => {
    shepherd.attach(bag);
    bag.position.set(0.3, 0.65, 0.12);
    bag.quaternion.identity();
    bag.scale.setScalar(0.1);
  });
}

function pickUpNarrativeBag(bag, controller = null) {
  if (!bag) return Promise.resolve();
  const holder = camera;
  holder.updateWorldMatrix(true, true);
  const localHoldPosition = new THREE.Vector3(0.28, -0.24, -0.58);
  const targetPosition = localHoldPosition.applyMatrix4(holder.matrixWorld);
  scene.attach(bag);
  bag.visible = true;
  return animateObjectTo(bag, targetPosition, 0.55, () => {
    holder.attach(bag);
    bag.position.copy(localHoldPosition);
    bag.quaternion.identity();
    bag.scale.setScalar(0.08);
    bag.visible = false;
    interactionSystem?.updateHighlights();
  });
}

function showCollectibleCard() {
  const shepherd = loadedModels.get("assets/models/old man 3d model/tripo_convert_ad709b62-a73c-451d-b686-15168f7a6180.fbx");
  if (!shepherd) return;
  const texture = new THREE.TextureLoader().load("./assets/images/Carte_Berger.jpg");
  texture.colorSpace = THREE.SRGBColorSpace;
  collectibleModel = new THREE.Group();
  collectibleModel.userData.narrativeCollectible = true;
  const card = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 0.42),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, depthTest: false, depthWrite: false })
  );
  card.renderOrder = 1000;
  collectibleModel.add(card);
  const shepherdPosition = shepherd.getWorldPosition(new THREE.Vector3());
  const cameraPosition = camera.getWorldPosition(new THREE.Vector3());
  const towardPlayer = cameraPosition.sub(shepherdPosition).normalize();
  collectibleModel.position.copy(shepherdPosition)
    .addScaledVector(towardPlayer, 0.6)
    .add(new THREE.Vector3(0, 1.7, 0));
  collectibleModel.lookAt(camera.getWorldPosition(new THREE.Vector3()));
  scene.add(collectibleModel);
  collectibleModel.updateWorldMatrix(true, true);
  const highlight = new THREE.BoxHelper(collectibleModel, 0xd8c9ae);
  highlight.material.depthTest = false;
  highlight.renderOrder = 1000;
  highlight.visible = false;
  scene.add(highlight);
  const bounds = new THREE.Box3().setFromObject(collectibleModel)
    .applyMatrix4(collectibleModel.matrixWorld.clone().invert())
    .expandByScalar(0.025);
  interactiveModels.push({ model: collectibleModel, highlight, bounds });
  renderEnabled = true;
  lastMoved = performance.now();
}

function collectNarrativeReward() {
  const collectible = {
    id: "ultimu-stregone",
    title: "L’ultimu Stregone",
    image: "./assets/images/Carte_Berger.jpg",
  };
  try {
    const collection = JSON.parse(localStorage.getItem("aldila-collection") ?? "[]");
    if (!collection.some((card) => card.id === collectible.id)) {
      collection.push(collectible);
      localStorage.setItem("aldila-collection", JSON.stringify(collection));
    }
  } catch (error) {
    console.warn("La carte n’a pas pu être enregistrée dans le stockage local.", error);
  }
  window.dispatchEvent(new CustomEvent("aldila:collection-updated", { detail: collectible }));
  if (collectibleModel) collectibleModel.visible = false;
  interactionSystem?.updateHighlights();
  const kicker = collectibleCard?.querySelector(".narrative-kicker");
  if (kicker) kicker.textContent = "AJOUTÉE À VOTRE COLLECTION";
  const claim = document.getElementById("collectible-claim");
  if (claim) {
    claim.textContent = "Ajoutée à votre collection";
    claim.disabled = true;
  }
}

async function loadMesh(mesh) {
  try {
    // Keep the original FBX available for side-by-side testing with ?fire=fbx.
    if (mesh.fireAnimation && new URLSearchParams(location.search).get("fire") !== "fbx") {
      const anchor = new THREE.Group();
      anchor.position.fromArray(mesh.transform.translation);
      scene.add(anchor);
      fireModel = anchor;
      updateFire = createFireVolume(scene, anchor.position);
      campfireStory = createCampfireStory(scene, anchor);
      campfireLight.position.copy(anchor.position);
      campfireLight.position.y += .42;
      scene.add(campfireLight);
      // Original Logs bounds in metres, including player clearance.
      campfireObstacle = new THREE.Box3(
        new THREE.Vector3(-.97, 0, -.73), new THREE.Vector3(.97, 2.13, .61)
      ).translate(anchor.position);
      return anchor;
    }
    const isFbx = mesh.filename.toLowerCase().endsWith(".fbx");
    const loader = isFbx ? fbxLoader : gltfLoader;

    const loaded = await loader.loadAsync(
      `${URL_BASE}/${mesh.filename}`
    );

    const model = isFbx ? loaded : loaded.scene;
    await waitForModelTextures(model);

    model.userData.filename = mesh.filename;
    const isShepherd = mesh.filename.includes("old man 3d model");
    if (mesh.fireAnimation) {
      configureAnimatedFire(model, mesh.fireAnimation);
    } else if (isShepherd) {
      convertToShepherdMaterials(model);
      try {
        const clipUrl = new URL("../assets/models/old man 3d model/sitting-mixamo.animation.json?v=shepherd-talking", import.meta.url);
        const response = await fetch(clipUrl);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const seatedClips = (await response.json()).map((clip) => THREE.AnimationClip.parse(clip));
        if (seatedClips.some((clip) => !clip.validate())) throw new Error("Invalid seated animation");
        model.animations.push(...seatedClips);
      } catch (error) {
        console.warn("Using the original shepherd animation.", error);
      }
    } else {
      convertToBasicMaterials(model);
    }

    // Positionnement du modèle
    model.position.fromArray(
      mesh.transform?.translation ?? [0, 0, 0]
    );

    model.quaternion.fromArray(
      mesh.transform?.quaternion ?? [0, 0, 0, 1]
    );

    const meshScale = mesh.transform?.scale ?? [1, 1, 1];

    if (Array.isArray(meshScale)) {
      model.scale.set(
        meshScale[0],
        meshScale[1],
        meshScale[2]
      );
    } else {
      model.scale.setScalar(meshScale);
    }

    // Visibilité initiale
    model.visible = mesh.visible ?? true;

    scene.add(model);
    loadedModels.set(mesh.filename, model);
    if (isShepherd) shepherdModel = model;
    if (mesh.fireAnimation) {
      playAmbientAnimation(model, mesh.fireAnimation.clip);
      fireModel = model;
      campfireStory = createCampfireStory(scene, model);
      model.getWorldPosition(campfireLight.position);
      campfireLight.position.y += 0.42;
      scene.add(campfireLight);
      const logs = model.getObjectByName(mesh.fireAnimation.collisionGeometry);
      if (logs) {
        campfireObstacle = new THREE.Box3().setFromObject(logs)
          .expandByVector(new THREE.Vector3(0.23, 0, 0.23));
      }
      if (mesh.fireAnimation.faceCamera) {
        cameraFacingFires.add(model);
      }
    }
    // Gestion de l'interactivité
    if (mesh.interactive !== false) {
      const highlight = new THREE.BoxHelper(
        model,
        0x65e6c5
      );

      highlight.material.depthTest = false;
      highlight.renderOrder = 1000;
      highlight.visible = false;

      scene.add(highlight);

      const bounds = new THREE.Box3().setFromObject(model)
        .applyMatrix4(model.matrixWorld.clone().invert());
      if (isShepherd) {
        bounds.union(new THREE.Box3(
          new THREE.Vector3(-0.8, 0, -0.7),
          new THREE.Vector3(0.8, 2.2, 0.7)
        ));
      }

      interactiveModels.push({
        model,
        highlight,
        bounds,
      });
    }
    if (mesh.glow) addModelGlow(model);

    // Gestion de l'apparition après récupération
    if (mesh.revealOnGrab) {
      const revealedModels =
        modelsRevealedByGrab.get(mesh.revealOnGrab) ?? [];

      revealedModels.push(model);

      modelsRevealedByGrab.set(
        mesh.revealOnGrab,
        revealedModels
      );
    }

    console.log(
      `Modèle chargé avec succès : ${mesh.filename}`
    );
    return model;
  } catch (error) {
    console.warn(
      `Failed to load mesh: ${mesh.filename}`,
      error
    );
    return null;
  }
}

const splatsReady = Promise.all(splatMeshes.map((splatMesh) => splatMesh.initialized));
// Observe a failed splat download even while the other assets are loading.
splatsReady.catch(() => {});

for (const mesh of meshes) {
  // Prepare hidden characters during loading, before entering the headset.
  await loadMesh(mesh);
}

try {
  await splatsReady;
} catch (error) {
  console.error("Failed to load the 3D scene.", error);
  showLoadingError("Le chargement du monde a échoué. Vérifiez votre connexion, puis rechargez la page.");
  throw error;
}

worldAssetsReady = true;
if (!markerDetection.pcMode) {
  clearTimeout(loadingNotice);
  if (loadingOverlay) loadingOverlay.hidden = true;
}

const updateNightAir = fireModel ? createNightAir(scene, fireModel, shepherdModel) : null;
const renderWakeOverlay = createWakeOverlay();
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let bagWake = null;

function renderBagWake(now, immersive) {
  if (!bagWake) return;
  bagWake.elapsed += Math.min(120, Math.max(0, now - (bagWake.lastFrameAt ?? now)));
  bagWake.lastFrameAt = now;
  const smooth = THREE.MathUtils.smoothstep;
  const reduce = reducedMotion.matches;
  const closedAt = reduce ? 120 : 210;
  const reopenAt = reduce ? 190 : 330;
  const duration = reduce ? 500 : 1600;
  if (!bagWake.shepherd.visible && bagWake.elapsed >= closedAt) {
    bagWake.elapsed = closedAt;
    renderWakeOverlay(0, 0, 1);
    startShepherdSeatedAnimation(bagWake.shepherd);
    bagWake.shepherd.visible = true;
    return;
  }

  const { elapsed } = bagWake;
  if (elapsed >= duration) {
    bagWake = null;
    if (wakeFocus) wakeFocus.hidden = true;
    return;
  }

  const opening = reduce ? 1
    : 1 - smooth(elapsed, 0, closedAt) + smooth(elapsed, reopenAt, 1320);
  const defocus = !reduce && elapsed >= reopenAt ? 1 - smooth(elapsed, 530, duration) : 0;
  const darkness = reduce
    ? smooth(elapsed, 0, closedAt) * (1 - smooth(elapsed, reopenAt, duration))
    : 0.22 * defocus;
  const eyelidSoftness = reduce ? 0 : 0.075 + 0.11 * defocus;
  renderWakeOverlay(opening, eyelidSoftness, darkness);

  if (wakeFocus) {
    wakeFocus.hidden = immersive || defocus === 0;
    if (!wakeFocus.hidden) {
      wakeFocus.style.setProperty("--wake-blur", `${(18 * defocus).toFixed(2)}px`);
    }
  }
}

window.THREE = THREE;
window.scene = scene;
window.renderer = renderer;

const controls = new SparkControls({ canvas: renderer.domElement });
controls.pointerControls.reverseRotate = utils.isMobile();
controls.pointerControls.rotateSpeed *= 2;
controls.pointerControls.slideSpeed *= 0.75;

interactionSystem = createInteractionSystem({
  THREE,
  renderer,
  camera,
  localFrame,
  xrOverlayScene: heldMapOverlayScene,
  controls,
  interactiveModels,
  modelsRevealedByGrab,
  unlockAudio: audio.unlockSpatialAudio,
  revealModel: () => {},
  isModelAction: (model) => inventory?.isAction(model)
    || model === loadedModels.get("assets/models/Sacoche1-optimized.glb")
    || model === loadedModels.get("assets/models/old man 3d model/tripo_convert_ad709b62-a73c-451d-b686-15168f7a6180.fbx")
    || model === collectibleModel,
  onHeldMapDismiss: () => {
    if (!heldNarrativeMap) return false;
    removeHeldNarrativeMap();
    return true;
  },
  onModelActivate: (model, holder = null) => {
    audio.unlockSpatialAudio();
    if (inventory?.isAction(model)) {
      inventory.select(model.userData.inventoryAction, holder);
      if (renderer.xr.isPresenting && xrTipStep === 3) {
        xrTipStep = 4;
        xrTipsBanner?.hide();
      }
    }
    else if (model === collectibleModel) narrative.activateCollectible();
    else if (model === loadedModels.get("assets/models/Sacoche1-optimized.glb")) {
      if (renderer.xr.isPresenting && xrTipStep === 1) {
        xrTipStep = 2;
        xrTipsBanner?.hide();
      }
      narrative.activateBag(holder);
    } else if (model === loadedModels.get("assets/models/old man 3d model/tripo_convert_ad709b62-a73c-451d-b686-15168f7a6180.fbx")) {
      if (renderer.xr.isPresenting && xrTipStep === 2) {
        xrTipStep = 3;
        xrTipsBanner?.hide();
      }
      narrative.activateShepherd();
    } else narrative.activateShepherd();
  },
  onInventoryToggle: () => {
    inventory?.toggle();
    if (renderer.xr.isPresenting && xrTipStep === 3) {
      xrTipStep = 4;
      xrTipsBanner?.hide();
    }
  },
  isInventoryOpen: () => inventory?.isOpen() ?? false,
});

const narrativePrompt = document.getElementById("narrative-prompt");
const narrativeText = document.getElementById("narrative-text");
const narrativeAction = document.getElementById("narrative-action");
const collectibleCard = document.getElementById("collectible-card");
const narrative = createNarrativeController({
  audio,
  getShepherd: () => loadedModels.get("assets/models/old man 3d model/tripo_convert_ad709b62-a73c-451d-b686-15168f7a6180.fbx"),
  getBag: () => loadedModels.get("assets/models/Sacoche1-optimized.glb"),
  onChange: ({ prompt, reward, availableItems }) => {
    if (narrativePrompt) narrativePrompt.hidden = !prompt;
    if (prompt && narrativeText && narrativeAction) {
      narrativeText.textContent = prompt.label;
      narrativeAction.textContent = prompt.label;
      narrativeAction.dataset.action = prompt.action;
    }
    if (renderer.xr.isPresenting && prompt) {
      if ((xrTipStep === 1 || xrTipStep === 2) && prompt.action === "shepherd") showXrTip(2);
      else if ((xrTipStep === 2 || xrTipStep === 3) && prompt.action === "inventory") showXrTip(3);
    }
    if (collectibleCard && reward) collectibleCard.hidden = false;
    inventory?.setAvailableItems(availableItems);
    const claim = document.getElementById("collectible-claim");
    if (claim) claim.hidden = prompt?.action !== "collectible";
  },
  revealShepherd: (model) => {
    if (!model || model.visible) return;
    bagWake = { shepherd: model, lastFrameAt: null, elapsed: 0 };
    renderEnabled = true;
    lastMoved = performance.now();
  },
  enterSeatedView,
  pickupBag: pickUpNarrativeBag,
  setBagOwned: (owned) => inventory?.setBagOwned(owned),
  animateHandoff: animateBagHandoff,
  animateDeparture: playShepherdDeparture,
  setShepherdSpeaking: (model, speaking) => {
    const state = shepherdAnimationStates.get(model);
    if (!state?.speakingAction || state.departing) return;
    state.speaking = speaking;
    state.nextTalkingAt = speaking ? state.mixer.time + 7 : Infinity;
    if (speaking && state.seatedAction !== state.disapprovalAction) {
      crossFadeShepherdSeat(state, state.talkAction);
    } else if (!speaking && state.seatedAction === state.speakingAction) {
      crossFadeShepherdSeat(state, state.talkAction);
    }
  },
  animateWrongChoice: (model) => {
    const state = shepherdAnimationStates.get(model);
    crossFadeShepherdSeat(state, state?.disapprovalAction);
  },
  showMap: showCorsicaMap,
  showRope,
  showCollectible: showCollectibleCard,
  collectReward: collectNarrativeReward,
  openInventory: () => {
    inventory?.open();
    if (renderer.xr.isPresenting && xrTipStep === 3) {
      xrTipStep = 4;
      xrTipsBanner?.hide();
    }
  },
  closeInventory: () => inventory?.close(),
});

const inventoryButtons = new Map(
  [...document.querySelectorAll("[data-inventory-item]")]
    .map((button) => [button.dataset.inventoryItem, button])
);
inventory = createInventorySystem({
  THREE,
  dracoLoader,
  camera,
  renderer,
  panel: document.getElementById("inventory-panel"),
  toggleButton: document.getElementById("inventory-toggle"),
  closeButton: document.getElementById("inventory-close"),
  bagStatus: document.getElementById("inventory-bag-status"),
  itemButtons: inventoryButtons,
  heldItemElement: document.getElementById("pc-held-map"),
  onSelectItem: (item, holder) => narrative.selectInventoryItem(item, holder),
});
interactiveModels.push(...inventory.getInteractiveModels());
inventory.setPcActive(markerDetection.pcMode);
narrative.load().catch((error) => {
  console.error("Impossible de charger les audios de narration.", error);
  if (narrativePrompt && narrativeText) {
    narrativePrompt.hidden = false;
    narrativeText.textContent = "Les dialogues du berger n’ont pas pu être chargés.";
  }
});
narrativeAction?.addEventListener("click", () => {
  audio.unlockSpatialAudio();
  void narrative.activatePrompt();
});
document.getElementById("collectible-claim")?.addEventListener("click", () => {
  void narrative.activateCollectible();
});
document.getElementById("collectible-close")?.addEventListener("click", () => {
  if (collectibleCard) collectibleCard.hidden = true;
});
const xrInteractionControllers = interactionSystem.controllers;
const updateXrInteraction = (time, xrFrame) => interactionSystem.updateXrInteraction(time, xrFrame);

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  inventory?.resizeDesktopPreviews();
}

window.addEventListener("resize", onWindowResize, false);

let renderEnabled = true;
let lastMoved = performance.now();
let lastAmbientAnimationUpdate = 0;
let lastPos = new THREE.Vector3().setScalar(Number.NEGATIVE_INFINITY);
let lastDir = new THREE.Vector3();

function updateMovement(xrFrame) {
  if (renderer.xr.isPresenting) {
    movementPerimeter.visible = true;
    const referenceSpace = renderer.xr.getReferenceSpace();
    const viewerPose = referenceSpace && xrFrame?.getViewerPose(referenceSpace);
    if (!viewerPose) return;
    if (seatedCameraTransition?.xr) return;

    const viewerPosition = viewerPose.transform.position;
    if (pendingSeatedTeleport) {
      const orientation = viewerPose.transform.orientation;
      const headRotation = new THREE.Euler().setFromQuaternion(
        new THREE.Quaternion(orientation.x, orientation.y, orientation.z, orientation.w), "YXZ"
      );
      const targetRotation = new THREE.Euler().setFromQuaternion(SEATED_CAMERA_ROTATION, "YXZ");
      // Align yaw only; pitch and roll continue to follow the person's head.
      const targetQuaternion = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, targetRotation.y - headRotation.y, 0)
      );
      const targetPosition = SEATED_CAMERA_POSITION.clone().sub(
        new THREE.Vector3(viewerPosition.x, viewerPosition.y, viewerPosition.z)
          .applyQuaternion(targetQuaternion)
      );
      seatedCameraTransition = {
        startPosition: localFrame.position.clone(),
        startQuaternion: localFrame.quaternion.clone(),
        targetPosition,
        targetQuaternion,
        elapsed: 0,
        duration: 0.9,
        xr: true,
      };
      pendingSeatedTeleport = false;
      xrMovementCenter = null;
      xrMovementStart = null;
      xrMovementRotation = null;
      return;
    }
    if (!xrMovementCenter) {
      xrMovementCenter = new THREE.Vector3(viewerPosition.x, viewerPosition.y, viewerPosition.z);
      xrMovementStart = localFrame.position.clone();
      xrMovementRotation = localFrame.quaternion.clone();
      const centerOffset = xrMovementCenter.clone().applyQuaternion(xrMovementRotation);
      xrPlayerPosition.copy(xrMovementStart).add(centerOffset);
      movementPerimeter.position.set(
        xrMovementStart.x + centerOffset.x,
        0.015,
        xrMovementStart.z + centerOffset.z
      );
      return;
    }

    const offsetX = viewerPosition.x - xrMovementCenter.x;
    const offsetZ = viewerPosition.z - xrMovementCenter.z;
    const distance = Math.hypot(offsetX, offsetZ);
    const scale = distance > MOVEMENT_RADIUS ? MOVEMENT_RADIUS / distance : 1;
    const correction = new THREE.Vector3(
      offsetX * scale - offsetX,
      0,
      offsetZ * scale - offsetZ
    ).applyQuaternion(xrMovementRotation);
    localFrame.position.copy(xrMovementStart).add(correction);
    xrPlayerTarget.set(viewerPosition.x, viewerPosition.y, viewerPosition.z)
      .applyQuaternion(xrMovementRotation).add(localFrame.position);
    const targetX = xrPlayerTarget.x;
    const targetZ = xrPlayerTarget.z;
    if (campfireObstacle) stopAtObstacle(xrPlayerPosition, xrPlayerTarget, campfireObstacle);
    localFrame.position.x += xrPlayerTarget.x - targetX;
    localFrame.position.z += xrPlayerTarget.z - targetZ;
    xrPlayerPosition.copy(xrPlayerTarget);
    return;
  }

  xrMovementCenter = null;
  xrMovementStart = null;
  xrMovementRotation = null;
  movementPerimeter.visible = !markerDetection.pcMode;
  if (!markerDetection.pcMode) {
    movementPerimeter.position.set(SPAWN_POSITION.x, 0.015, SPAWN_POSITION.z);
    const offsetX = localFrame.position.x - SPAWN_POSITION.x;
    const offsetZ = localFrame.position.z - SPAWN_POSITION.z;
    const distance = Math.hypot(offsetX, offsetZ);
    if (distance > MOVEMENT_RADIUS) {
      const scale = MOVEMENT_RADIUS / distance;
      localFrame.position.x = SPAWN_POSITION.x + offsetX * scale;
      localFrame.position.z = SPAWN_POSITION.z + offsetZ * scale;
    }
  }
  if (!seatedViewActive) localFrame.position.y = SPAWN_POSITION.y;
}

let xrReady = false;
let xrSupported = false;
let xrMovementCenter = null;
let xrMovementStart = null;
let xrMovementRotation = null;

xrButton.addEventListener("click", () => {
  markerDetection.stream?.getTracks().forEach((track) => track.stop());
  markerDetection.video?.remove();
  markerDetection.stream = null;
  markerDetection.video = null;
}, { capture: true, once: true });

const xr = new SparkXr({
  renderer,
  mode: "ar",
  allowMobileXr: true,
  enableHands: true,
  sessionInit: {
    optionalFeatures: ["dom-overlay"],
    domOverlay: { root: document.querySelector(".hud") },
  },
  element: xrButton,
  onReady: (supported) => {
    xrReady = true;
    xrSupported = supported;
    xrButton.hidden = !supported || !markerDetection.locked || markerDetection.pcMode;
    if (markerDetection.locked && !supported) {
      xrStatus.textContent = "La réalité augmentée immersive n’est pas prise en charge par cet appareil.";
      xrStatus.hidden = false;
    }
  },
  onEnterXr: () => {
    if (xrTipStep === 0) xrTipStep = 1;
    if (xrTipStep <= 3) xrTipsBanner?.show(xrTipMessages[xrTipStep]);
    desktopViewBeforeXr = {
      position: localFrame.position.clone(),
      quaternion: localFrame.quaternion.clone(),
      cameraPosition: camera.position.clone(),
      cameraQuaternion: camera.quaternion.clone(),
    };
    pendingSeatedTeleport = seatedViewActive;
    xrMovementCenter = null;
    xrMovementStart = null;
    xrMovementRotation = null;
    interactionSystem.resetHoverTimer();
    audio.unlockSpatialAudio();
    renderEnabled = true;
    lastMoved = performance.now();
    movementPerimeter.visible = true;
    renderer.setClearAlpha(xr.mode === "immersive-ar" ? 0 : 1);
    xrButton.textContent = "Quitter la VR";
  },
  onExitXr: () => {
    xrTipsBanner?.hide();
    removeHeldNarrativeMap();
    seatedCameraTransition = null;
    if (desktopViewBeforeXr) {
      localFrame.position.copy(desktopViewBeforeXr.position);
      localFrame.quaternion.copy(desktopViewBeforeXr.quaternion);
      camera.position.copy(desktopViewBeforeXr.cameraPosition);
      camera.quaternion.copy(desktopViewBeforeXr.cameraQuaternion);
      desktopViewBeforeXr = null;
    }
    pendingSeatedTeleport = false;
    if (seatedViewActive) applyDesktopSeatedView();
    renderEnabled = true;
    lastMoved = performance.now();
    movementPerimeter.visible = !markerDetection.pcMode;
    renderer.setClearAlpha(1);
    for (const interactionController of xrInteractionControllers) {
      interactionController.grabbed = null;
    }
    xrMovementCenter = null;
    xrMovementStart = null;
    xrMovementRotation = null;
    xrButton.textContent = "Rentrer en VR";
    xrButton.hidden = markerDetection.pcMode || !xrSupported;
  },
  // Head tracking and scripted teleportation control the view in the headset.
  controllers: { moveSpeed: 0, rotateSpeed: 0, rollSpeed: 0 },
  fixedFoveation: 0,
  frameBufferScaleFactor: XR_RENDER_SCALE,
});

let lastMarkerCheck = 0;

document.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() === "p" || event.key === "\\") {
    const cameraPos = camera.getWorldPosition(new THREE.Vector3());
    const cameraQuat = camera.getWorldQuaternion(new THREE.Quaternion());
    const coordinates = {
      position: cameraPos.toArray().map((value) => Number(value.toFixed(3))),
      quaternion: cameraQuat.toArray().map((value) => Number(value.toFixed(4))),
    };
    const coordinateReadout = document.getElementById("position-readout");
    if (coordinateReadout) {
      coordinateReadout.textContent = `Position : ${JSON.stringify(coordinates.position)} · Orientation : ${JSON.stringify(coordinates.quaternion)}`;
      coordinateReadout.hidden = false;
    }
    console.info("Coordonnées de la caméra :", JSON.stringify(coordinates));
  }

  if (event.key.toLowerCase() === "o") {
    for (const { model } of interactiveModels) {
      const pos = model.getWorldPosition(new THREE.Vector3());
      const quat = model.getWorldQuaternion(new THREE.Quaternion());
      const scl = model.getWorldScale(new THREE.Vector3());
      console.log(
        `${model.userData.filename} position: ${JSON.stringify(pos.toArray())} quaternion: ${JSON.stringify(quat.toArray())} scale: ${JSON.stringify(scl.toArray())}`
      );
      console.log("  → translation:", JSON.stringify([+pos.x.toFixed(3), +pos.y.toFixed(3), +pos.z.toFixed(3)]), "quaternion:", JSON.stringify(quat.toArray().map((v) => +v.toFixed(4))), "scale:", JSON.stringify([+scl.x.toFixed(3), +scl.y.toFixed(3), +scl.z.toFixed(3)]));
    }
  }
});

renderer.setAnimationLoop(function animate(time, xrFrame) {
  const animationDelta = animationClock.getDelta();
  let ambientAnimationFrame = false;
  if (
    (updateFire || ambientAnimationMixers.size > 0)
    && time - lastAmbientAnimationUpdate >= 50
  ) {
    const ambientDelta = lastAmbientAnimationUpdate === 0
      ? animationDelta
      : Math.min((time - lastAmbientAnimationUpdate) / 1000, 0.1);
    for (const mixer of ambientAnimationMixers) {
      mixer.update(ambientDelta);
    }
    lastAmbientAnimationUpdate = time;
    ambientAnimationFrame = true;
  }

  for (const walk of activeWalks.values()) {
    walk.elapsed = Math.min(walk.elapsed + animationDelta, walk.duration);
    const progress = walk.duration > 0 ? walk.elapsed / walk.duration : 1;
    walk.model.position.lerpVectors(walk.startPosition, walk.finalPosition, progress);
  }
  for (const mixer of activeAnimationMixers) {
    mixer.update(animationDelta);
    const state = shepherdAnimationStates.get(mixer.getRoot());
    if (state?.mixer === mixer && state.speaking && state.seatedAction === state.talkAction
      && mixer.time >= state.nextTalkingAt) {
      crossFadeShepherdSeat(state, state.speakingAction);
    }
  }
  advanceNarrativeVisuals(animationDelta);
  if (activeAnimationMixers.size > 0) {
    renderEnabled = true;
    lastMoved = performance.now();
  }

  if (markerDetection.enabled && time - lastMarkerCheck >= 150) {
    lastMarkerCheck = time;
    const markerFound = detectMarkerFrame();

    if (markerFound) {
      markerDetection.locked = true;
      markerDetection.enabled = false;
      renderer.setClearAlpha(0);
      setWorldVisible(true);
      if (xrReady && xrSupported) {
        xrButton.textContent = "Rentrer en VR";
        xrButton.hidden = markerDetection.pcMode;
      } else if (xrReady) {
        xrStatus.textContent = "La réalité augmentée immersive n’est pas prise en charge par cet appareil.";
        xrStatus.hidden = false;
      }
    } else {
      setWorldVisible(false);
    }
  }

  if (markerDetection.locked && !renderEnabled) {
    renderEnabled = true;
    lastMoved = performance.now();
  }

  if (!renderer.xr.isPresenting) {
    previousPlayerPosition.copy(localFrame.position);
    controls.update(localFrame, camera);
    if (campfireObstacle) stopAtObstacle(previousPlayerPosition, localFrame.position, campfireObstacle);
  }
  clampSeatedViewPitch();
  updateMovement(xrFrame);
  updateSeatedCameraTransition(animationDelta);
  updateXrInteraction(time, xrFrame);
  updateCameraFacingFires(camera);

  const now = performance.now();
  const dir = localFrame.getWorldDirection(new THREE.Vector3());
  if ((localFrame.position.distanceTo(lastPos) > 0.0001) || (dir.dot(lastDir) < 0.9999)) {
    lastMoved = now;
    renderEnabled = true;
    lastPos.copy(localFrame.position);
    lastDir.copy(dir);
  }
  if (!xr.session && (now - lastMoved) > RENDER_TIMEOUT_MS) {
    renderEnabled = false;
  }

  if (campfireTest && localPreview) {
    campfireTest.hidden = !campfireStory || renderer.domElement.style.display === "none"
      || renderer.xr.isPresenting || (loadingOverlay && !loadingOverlay.hidden);
  }

  const worldVisible = renderer.domElement.style.display !== "none";
  if (sevenFiguresTest && localPreview) {
    sevenFiguresTest.hidden = !worldVisible || renderer.xr.isPresenting
      || (loadingOverlay && !loadingOverlay.hidden);
  }
  const sevenFiguresFrame = sevenFigures.update(now / 1000, audio.getFr4Time(), worldVisible);
  if ((renderEnabled || bagWake || xr.session || ambientAnimationFrame || sevenFiguresFrame) && worldVisible) {
    updateNightAir?.(animationDelta);
    campfireStory?.update(animationDelta, camera, audio.getFr3Time(), renderer.xr.isPresenting);
    if (campfireLight.parent) {
      const seconds = time * 0.001;
      campfireLight.intensity = CAMPFIRE_LIGHT_INTENSITY * (
        1 + 0.09 * Math.sin(seconds * 6.7)
          + 0.05 * Math.sin(seconds * 13.1 + 0.7)
          + 0.03 * Math.sin(seconds * 21.3 + 2.4)
      );
    }
    updateFire?.(time * .001, campfireLight.intensity / CAMPFIRE_LIGHT_INTENSITY, renderer.xr.isPresenting);
    syncHeldNarrativeMapOverlay();
    renderer.render(scene, camera);
    if (renderer.xr.isPresenting) {
      interactionSystem.syncHandOverlayTransforms();
      renderer.clearDepth();
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      if (heldNarrativeMap) heldNarrativeMap.traverse((child) => {
        if (!child.isMesh) return;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) {
          material.depthTest = true;
          material.depthWrite = true;
        }
      });
      renderer.render(heldMapOverlayScene, camera);
      renderer.autoClear = autoClear;
    }
    renderBagWake(now, renderer.xr.isPresenting);
    clearTimeout(loadingNotice);
    if (loadingOverlay && !loadingOverlay.hidden) {
      loadingOverlay.hidden = true;
    }
    audio.activateWorld();
  }
  inventory?.renderDesktopPreviews();
});

window.addEventListener("beforeunload", () => {
  if (markerDetection.stream) {
    markerDetection.stream.getTracks().forEach((track) => track.stop());
  }
});
