import * as THREE from "three";

// The cut and the three relative shapes come from the animated Blender copy.
// Triangle numbers refer to the unindexed FBX loaded by Three r180.
function positionHash(attribute) {
  const values = attribute.array;
  const bits = new Uint32Array(values.buffer, values.byteOffset, values.length);
  let hash = 2166136261;
  for (const word of bits) hash = Math.imul(hash ^ word, 16777619);
  return hash >>> 0;
}

export async function prepareShepherdMouth(model) {
  const response = await fetch(new URL("../assets/models/shepherd-mouth.json", import.meta.url));
  if (!response.ok) throw new Error("Shepherd mouth: HTTP " + response.status);
  return bindShepherdMouth(model, await response.json());
}

export function bindShepherdMouth(model, data) {
  const body = model.getObjectByName("tripo_node_ad709b62");
  const original = body?.geometry;
  if (!body?.isSkinnedMesh || original.index || original.attributes.position.count !== data.sourceCount
    || positionHash(original.attributes.position) !== data.positionHash) {
    throw new Error("Shepherd mesh differs from the mouth animation source");
  }

  // Share the original vertex buffers. During speech only, skip the triangles
  // replaced by the lips, beard and inside of the mouth.
  const speaking = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(original.attributes)) {
    speaking.setAttribute(name, attribute);
  }
  const removed = new Set(data.trianglesToReplace);
  const kept = [];
  for (let i = 0; i < data.sourceCount; i += 3) {
    if (!removed.has(i / 3)) kept.push(i, i + 1, i + 2);
  }
  speaking.setIndex(kept);

  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries({ position: 3, normal: 3, uv: 2, skinWeight: 4 })) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(data[name], size));
  }
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(data.skinIndex, 4));
  geometry.setIndex(data.indices);
  geometry.addGroup(0, data.surfaceCount, 0);
  geometry.addGroup(data.surfaceCount, data.indices.length - data.surfaceCount, 1);
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = ["open", "round", "wide"].map((name) => {
    const attribute = new THREE.Float32BufferAttribute(data[name], 3);
    attribute.name = name;
    return attribute;
  });

  const inside = new THREE.MeshBasicMaterial({ color: 0x210a0b, side: THREE.DoubleSide });
  const mouth = new THREE.SkinnedMesh(geometry, [body.material, inside]);
  mouth.name = "ShepherdMouth";
  mouth.bind(body.skeleton, body.bindMatrix);
  mouth.frustumCulled = false;
  mouth.visible = false;
  body.add(mouth);

  // Clips follow the six French recordings, then FR_erreur. Three bytes per
  // frame encode opening, rounding and stretching on a scale of 0 to 255.
  return (narration, now) => {
    const clip = narration && data.clips[narration.index];
    const frame = clip ? (now - narration.startedAt) * data.fps : -1;
    const playing = !!clip && frame >= 0 && frame < clip.length / 3;
    if (mouth.visible !== playing) {
      body.geometry = playing ? speaking : original;
      mouth.visible = playing;
    }
    if (!playing) return;
    const i = Math.floor(frame);
    const next = Math.min(i + 1, clip.length / 3 - 1);
    for (let k = 0; k < 3; k++) {
      mouth.morphTargetInfluences[k] =
        THREE.MathUtils.lerp(clip[i * 3 + k], clip[next * 3 + k], frame - i) / 255;
    }
  };
}
