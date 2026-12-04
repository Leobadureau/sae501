import * as THREE from "three";

const SCENES = [
  { title: "01 · Entrée dans le monde", description: "Révélation de l'environnement nocturne." },
  { title: "02 · Le berger", description: "Présentation cinématique du berger." },
  { title: "03 · La fumée", description: "Fumée et narration du berger." },
  { title: "04 · Les sept silhouettes", description: "Apparition progressive des sept silhouettes." },
  { title: "05 · La carte", description: "Révélation de la carte virtuelle." },
  { title: "06 · Fin", description: "Dernier plan et fondu au noir." },
];

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const easeInOut = (value) => {
  const x = clamp01(value);
  return x * x * (3 - 2 * x);
};

export function createCinematicMode({
  THREE: Three,
  scene,
  camera,
  localFrame,
  renderer,
  getShepherd,
  getCollectible,
  showCollectible,
  playShepherdEntrance,
  sevenFigures,
  campfireStory,
  audio,
  getNarrationReady,
  enterPcMode,
}) {
  const panel = document.getElementById("cinematic-panel");
  const launchButton = document.getElementById("cinematic-launch");
  const closeButton = document.getElementById("cinematic-close");
  const playButton = document.getElementById("cinematic-play");
  const pauseButton = document.getElementById("cinematic-pause");
  const resetButton = document.getElementById("cinematic-reset");
  const previousButton = document.getElementById("cinematic-previous");
  const nextButton = document.getElementById("cinematic-next");
  const hideButton = document.getElementById("cinematic-hide");
  const sceneList = document.getElementById("cinematic-scenes");
  const status = document.getElementById("cinematic-status");
  const progress = document.getElementById("cinematic-progress");
  const fade = document.getElementById("cinematic-fade");

  let active = false;
  let paused = false;
  let hiddenControls = false;
  let currentScene = 0;
  let runId = 0;
  let snapshot = null;
  let sequenceRunning = false;
  const initialShepherd = getShepherd?.();
  const shepherdBasePosition = initialShepherd?.position.clone() ?? new Three.Vector3(-1.5, 0.2, -9.3);
  const shepherdBaseQuaternion = initialShepherd?.quaternion.clone() ?? new Three.Quaternion(0, 0.4, 0, 0.7071);

  function setStatus(message) {
    if (status) status.textContent = message;
  }

  function setProgress(value) {
    if (progress) progress.style.width = `${Math.round(clamp01(value) * 100)}%`;
  }

  function setControlsHidden(hidden) {
    hiddenControls = hidden;
    panel?.classList.toggle("controls-hidden", hidden);
    if (hideButton) hideButton.textContent = hidden ? "Afficher les commandes (H)" : "Masquer les commandes (H)";
  }

  function saveCamera() {
    if (snapshot) return;
    snapshot = {
      framePosition: localFrame.position.clone(),
      frameQuaternion: localFrame.quaternion.clone(),
      cameraPosition: camera.position.clone(),
      cameraQuaternion: camera.quaternion.clone(),
      cameraUp: camera.up.clone(),
    };
  }

  function setWorldCameraPose(position, quaternion) {
    localFrame.position.copy(position);
    localFrame.quaternion.copy(quaternion);
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    localFrame.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
  }

  function lookQuaternion(position, target) {
    const matrix = new Three.Matrix4();
    matrix.lookAt(position, target, new Three.Vector3(0, 1, 0));
    return new Three.Quaternion().setFromRotationMatrix(matrix);
  }

  function ensureActive() {
    if (active) return;
    saveCamera();
    active = true;
    renderer.domElement.style.display = "block";
    renderer.setClearAlpha(1);
    document.body.classList.add("cinematic-active");
    panel.hidden = false;
    try { audio?.unlockSpatialAudio?.(); } catch (error) {
      console.warn("Déverrouillage audio indisponible en mode cinématique.", error);
    }
    try { audio?.activateWorld?.(); } catch (error) {
      console.warn("Activation audio indisponible en mode cinématique.", error);
    }
  }

  function restoreCamera() {
    if (!snapshot) return;
    localFrame.position.copy(snapshot.framePosition);
    localFrame.quaternion.copy(snapshot.frameQuaternion);
    camera.position.copy(snapshot.cameraPosition);
    camera.quaternion.copy(snapshot.cameraQuaternion);
    camera.up.copy(snapshot.cameraUp);
    localFrame.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    snapshot = null;
  }

  function resetVisualState() {
    audio?.stopNarrations?.();
    campfireStory?.stopPreview?.();
    sevenFigures?.stopPreview?.();
    const shepherd = getShepherd?.();
    if (shepherd) {
      shepherd.visible = false;
      shepherd.position.copy(shepherdBasePosition);
      shepherd.quaternion.copy(shepherdBaseQuaternion);
    }
    const collectible = getCollectible?.();
    if (collectible) collectible.visible = false;
    document.body.classList.remove("cinematic-fade-out");
    if (fade) fade.classList.remove("is-visible");
    setProgress(0);
  }

  function waitFrame(token) {
    return new Promise((resolve, reject) => {
      let previous = performance.now();
      const tick = (now) => {
        if (token !== runId) {
          reject(new Error("CINEMATIC_CANCELLED"));
          return;
        }
        if (paused) {
          previous = now;
          requestAnimationFrame(tick);
          return;
        }
        const delta = Math.min((now - previous) / 1000, 0.05);
        previous = now;
        resolve(delta);
      };
      requestAnimationFrame(tick);
    });
  }

  async function delay(seconds, token) {
    let elapsed = 0;
    while (elapsed < seconds) elapsed += await waitFrame(token);
  }

  async function animateCamera(position, target, seconds, token) {
    const startPosition = camera.getWorldPosition(new Three.Vector3());
    const startQuaternion = camera.getWorldQuaternion(new Three.Quaternion());
    const endPosition = position.clone();
    const endQuaternion = lookQuaternion(endPosition, target);
    let elapsed = 0;
    while (elapsed < seconds) {
      elapsed += await waitFrame(token);
      const t = easeInOut(elapsed / seconds);
      setWorldCameraPose(
        startPosition.clone().lerp(endPosition, t),
        startQuaternion.clone().slerp(endQuaternion, t)
      );
    }
    setWorldCameraPose(endPosition, endQuaternion);
  }

  async function animateScale(object, targetScale, seconds, token) {
    if (!object) return;
    const startScale = object.scale.clone();
    const endScale = new Three.Vector3(targetScale, targetScale, targetScale);
    let elapsed = 0;
    while (elapsed < seconds) {
      elapsed += await waitFrame(token);
      object.scale.copy(startScale).lerp(endScale, easeInOut(elapsed / seconds));
    }
    object.scale.copy(endScale);
  }

  function shepherdPosition() {
    const shepherd = getShepherd?.();
    return shepherd
      ? shepherd.getWorldPosition(new Three.Vector3())
      : new Three.Vector3(-1.5, 0.2, -9.3);
  }

  async function runScene(index, token) {
    const shepherd = getShepherd?.();
    const fireTarget = new Three.Vector3(0.4, 1.0, -8.428);
    const origin = new Three.Vector3(0, 1.7, -3.2);

    if (index !== 5 && fade) fade.classList.remove("is-visible");
    if (index === 0) {
      resetVisualState();
      setStatus("Entrée dans le monde virtuel");
      await animateCamera(origin, fireTarget, 5, token);
      await delay(1.2, token);
      return;
    }

    if (index === 1) {
      resetVisualState();
      if (shepherd) {
        shepherd.visible = true;
        shepherd.position.copy(shepherdBasePosition);
        shepherd.quaternion.copy(shepherdBaseQuaternion);
      }
      const target = shepherdPosition().add(new Three.Vector3(0, 1.15, 0));
      await animateCamera(new Three.Vector3(-4.3, 2.25, -6.5), target, 2.5, token);
      if (shepherd) {
        try { void playShepherdEntrance?.(shepherd); } catch (error) {
          console.warn("Animation du berger indisponible pour le trailer.", error);
        }
      }
      await animateCamera(new Three.Vector3(2.0, 2.05, -10.7), target, 7, token);
      return;
    }

    if (index === 2) {
      if (shepherd) shepherd.visible = true;
      setStatus("Fumée et narration");
      await animateCamera(new Three.Vector3(-1.0, 1.65, -5.9), fireTarget, 2.5, token);
      campfireStory?.preview?.();
      if (shepherd && audio?.playNarration) {
        await getNarrationReady?.();
        if (token !== runId) throw new Error("CINEMATIC_CANCELLED");
        void audio.playNarration(2, shepherd, { duration: 12, scheduleCues: false }).catch((error) => {
          console.warn("Narration FR_3 indisponible pendant le trailer.", error);
        });
      }
      await animateCamera(new Three.Vector3(0.8, 1.35, -7.3), fireTarget, 5, token);
      await delay(8, token);
      return;
    }

    if (index === 3) {
      campfireStory?.stopPreview?.();
      audio?.stopNarrations?.();
      if (shepherd) shepherd.visible = true;
      setStatus("Apparition des sept silhouettes");
      const clearing = new Three.Vector3(0.4, 1.0, -8.428);
      await animateCamera(new Three.Vector3(-4.8, 2.4, -3.6), clearing, 2.5, token);
      sevenFigures?.preview?.(performance.now() / 1000);
      if (shepherd && audio?.playNarration) {
        await getNarrationReady?.();
        if (token !== runId) throw new Error("CINEMATIC_CANCELLED");
        void audio.playNarration(3, shepherd, { duration: 12 }).catch((error) => {
          console.warn("Narration FR_4 indisponible pendant le trailer.", error);
        });
      }
      await animateCamera(new Three.Vector3(4.5, 2.1, -6.1), clearing, 7, token);
      await delay(3, token);
      return;
    }

    if (index === 4) {
      if (shepherd) shepherd.visible = true;
      setStatus("Révélation de la carte virtuelle");
      await animateCamera(new Three.Vector3(-2.8, 1.8, -7.1), shepherdPosition().add(new Three.Vector3(0, 1.4, 0)), 2, token);
      showCollectible?.();
      const card = getCollectible?.();
      if (card) {
        card.visible = true;
        card.scale.setScalar(0.02);
        const cardPosition = card.position.clone();
        await animateScale(card, 1, 1.1, token);
        await animateCamera(
          cardPosition.clone().add(new Three.Vector3(0, 0.15, 1.5)),
          cardPosition,
          3.2,
          token
        );
      } else {
        setStatus("Carte virtuelle non disponible : vérifier le chargement de la carte.");
        await delay(2, token);
      }
      return;
    }

    if (index === 5) {
      setStatus("Fin de la séquence virtuelle");
      await animateCamera(new Three.Vector3(0.4, 2.1, -4.5), fireTarget, 3.5, token);
      await delay(1, token);
      if (fade) fade.classList.add("is-visible");
      await delay(1.5, token);
    }
  }

  async function playScene(index) {
    const targetIndex = Math.max(0, Math.min(SCENES.length - 1, index));
    runId += 1;
    const token = runId;
    ensureActive();
    currentScene = targetIndex;
    paused = false;
    if (pauseButton) pauseButton.textContent = "Pause";
    sequenceRunning = true;
    resetVisualState();
    updateSceneButtons();
    setStatus(SCENES[targetIndex].title);
    try {
      await runScene(targetIndex, token);
      if (token === runId) {
        sequenceRunning = false;
        setStatus(`${SCENES[targetIndex].title} · terminée`);
        setProgress((targetIndex + 1) / SCENES.length);
      }
    } catch (error) {
      if (error.message !== "CINEMATIC_CANCELLED") console.error("Erreur du mode cinématique :", error);
    }
  }

  async function playAll() {
    runId += 1;
    const token = runId;
    ensureActive();
    paused = false;
    if (pauseButton) pauseButton.textContent = "Pause";
    sequenceRunning = true;
    resetVisualState();
    for (let index = 0; index < SCENES.length; index += 1) {
      if (token !== runId) return;
      currentScene = index;
      updateSceneButtons();
      setStatus(SCENES[index].title);
      try {
        await runScene(index, token);
      } catch (error) {
        if (error.message !== "CINEMATIC_CANCELLED") console.error(error);
        return;
      }
      setProgress((index + 1) / SCENES.length);
    }
    if (token === runId) {
      sequenceRunning = false;
      setStatus("Trailer virtuel terminé");
    }
  }

  function updateSceneButtons() {
    if (!sceneList) return;
    [...sceneList.querySelectorAll("[data-scene-index]")].forEach((button) => {
      const selected = Number(button.dataset.sceneIndex) === currentScene;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
  }

  function stop(restore = true) {
    runId += 1;
    paused = false;
    sequenceRunning = false;
    active = false;
    if (restore) restoreCamera();
    resetVisualState();
    document.body.classList.remove("cinematic-active", "cinematic-fade-out");
    if (panel) panel.hidden = true;
    setStatus("Mode cinématique prêt");
  }

  function open() {
    if (panel) panel.hidden = false;
    ensureActive();
    setStatus("Choisissez une séquence ou lancez le trailer complet.");
  }

  launchButton?.addEventListener("click", (event) => {
    // Afficher immédiatement les commandes : une erreur lors du passage en mode PC
    // ne doit pas rendre le bouton totalement inerte.
    open();
    try {
      enterPcMode?.(event);
    } catch (error) {
      console.error("Impossible de basculer automatiquement en mode PC.", error);
      setStatus("Commandes ouvertes. Le passage en mode PC a rencontré une erreur.");
    }
  });
  closeButton?.addEventListener("click", () => stop(true));
  playButton?.addEventListener("click", () => void playAll());
  pauseButton?.addEventListener("click", () => {
    paused = !paused;
    pauseButton.textContent = paused ? "Reprendre" : "Pause";
    setStatus(paused ? "Lecture en pause" : SCENES[currentScene].title);
  });
  resetButton?.addEventListener("click", () => void playScene(0));
  previousButton?.addEventListener("click", () => void playScene(currentScene - 1));
  nextButton?.addEventListener("click", () => void playScene(currentScene + 1));
  hideButton?.addEventListener("click", () => setControlsHidden(!hiddenControls));
  sceneList?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-scene-index]");
    if (button) void playScene(Number(button.dataset.sceneIndex));
  });

  document.addEventListener("keydown", (event) => {
    if (!active || panel?.hidden) return;
    if (event.key.toLowerCase() === "h") setControlsHidden(!hiddenControls);
    if (event.key === "Escape") setControlsHidden(false);
    if (event.code === "Space" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      paused = !paused;
      if (pauseButton) pauseButton.textContent = paused ? "Reprendre" : "Pause";
    }
    if (event.key === "ArrowRight") void playScene(currentScene + 1);
    if (event.key === "ArrowLeft") void playScene(currentScene - 1);
  });

  return {
    open,
    stop,
    playScene,
    playAll,
    isActive: () => active && !panel?.hidden,
  };
}
