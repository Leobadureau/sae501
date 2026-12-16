import * as THREE from "three";

// Shared seamless noise for the mist and condensation. Built once, off the render loop.
function cloudTexture() {
  const size = 128;
  const data = new Uint8Array(size * size);
  const smooth = x => x * x * (3 - 2 * x);
  const { lerp } = THREE.MathUtils;
  for (let cells = 4, weight = 132; cells <= 64; cells *= 2, weight *= 0.53) {
    const grid = Float32Array.from({ length: cells * cells }, Math.random);
    const sample = (x, y) => grid[(y % cells) * cells + x % cells];
    for (let i = 0; i < data.length; i++) {
      const x = (i % size) * cells / size;
      const y = Math.floor(i / size) * cells / size;
      const u = Math.floor(x), v = Math.floor(y);
      const a = smooth(x - u);
      const low = lerp(sample(u, v), sample(u + 1, v), a);
      const high = lerp(sample(u, v + 1), sample(u + 1, v + 1), a);
      data[i] += weight * lerp(low, high, smooth(y - v));
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Each layer uses one draw call. Expand in view space separately for each XR eye.
function layer(scene, name, count, noise, color, order, sparks = false) {
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry());
  geometry.instanceCount = count;
  function attribute(key) {
    const buffer = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    buffer.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(key, buffer);
    return buffer;
  }
  const center = attribute("centerPosition");
  const shape = attribute("shape");
  const material = new THREE.ShaderMaterial({
    uniforms: { noiseMap: { value: noise }, tint: { value: new THREE.Color(color) }, time: { value: 0 } },
    defines: sparks ? { SPARK: 1 } : {},
    transparent: true,
    depthWrite: false,
    blending: sparks ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `
      attribute vec3 centerPosition;
      attribute vec3 shape;
      varying vec2 coord;
      varying float opacity;
      varying float seed;
      void main() {
        vec4 p = modelViewMatrix * vec4(centerPosition, 1.);
        p.xy += position.xy * shape.xy;
        gl_Position = projectionMatrix * p;
        coord = uv - .5;
        seed = float(gl_InstanceID) * .317;
        opacity = shape.z * smoothstep(.25, 1.1, -p.z);
      }`,
    fragmentShader: `
      uniform sampler2D noiseMap;
      uniform vec3 tint;
      uniform float time;
      varying vec2 coord;
      varying float opacity;
      varying float seed;
      void main() {
        float r = dot(coord, coord) * 4.;
        float fade = max(0., 1. - r);
        #ifdef SPARK
          float core = exp(-12. * r);
          gl_FragColor = vec4(mix(tint, vec3(1., .68, .2), core), opacity * (core + .17 * fade * fade));
        #else
          float n = texture2D(noiseMap, coord * vec2(.85, .45) + seed - time * vec2(.025, .009)).r;
          gl_FragColor = vec4(tint, opacity * fade * fade * smoothstep(.18, .83, n));
        #endif
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  scene.add(mesh);
  return {
    set(i, x, y, z, width, height, alpha) {
      center.setXYZ(i, x, y, z);
      shape.setXYZ(i, width, height, alpha);
    },
    commit(time, visible = true) {
      mesh.visible = visible;
      material.uniforms.time.value = time;
      center.needsUpdate = shape.needsUpdate = true;
    }
  };
}

export function createNightAir(scene, fire, shepherd) {
  const noise = cloudTexture();
  const origin = fire.getWorldPosition(new THREE.Vector3());
  const sparks = layer(scene, "Embers", 42, noise, 0xff6016, 13, true);
  const mist = layer(scene, "Ground mist", 24, noise, 0x92a6c1, 10);
  const vapor = layer(scene, "Breath", 7, noise, 0xd4e1ef, 14);
  // Convert the model's forward axis into head space using the FBX bind pose.
  const faceAxis = new THREE.Vector3(0, 0, 1);
  let head;
  shepherd?.traverse(node => {
    if (head || !node.isSkinnedMesh) return;
    const { bones, boneInverses } = node.skeleton;
    const index = bones.findIndex(bone => /Head$/.test(bone.name));
    if (index < 0) return;
    head = bones[index];
    faceAxis.transformDirection(boneInverses[index]);
  });
  const mouth = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const puffs = Array.from({ length: 7 }, () => ({
    start: new THREE.Vector3(), direction: new THREE.Vector3(), age: Infinity
  }));
  const embers = Array.from({ length: 42 }, () => ({
    phase: Math.random(), life: 1.4 + Math.random() * 2.6,
    angle: Math.random() * Math.PI * 2, size: .016 + Math.random() * .025
  }));
  const nextBreathInterval = () => THREE.MathUtils.randFloat(4.3, 5.8);
  let breathInterval = nextBreathInterval();
  let time = 0, cycle = 0;

  return function update(delta) {
    const dt = Math.min(delta, .1);
    time += dt;
    embers.forEach(({ phase, life, angle, size }, i) => {
      const age = (phase + time / life) % 1;
      const t = age * life;
      const radius = .16 + .08 * t;
      const flicker = .78 + .22 * Math.sin(time * 16 + i);
      sparks.set(i,
        origin.x + radius * Math.cos(angle + t * 1.7) + .08 * t,
        origin.y + .53 + t * (.88 - .32 * age),
        origin.z + radius * Math.sin(angle + t * 1.3),
        size, size * 1.55, Math.min(1, age * 10) * (1 - age * age) * flicker);
    });
    sparks.commit(time);

    // Stagger soft banks in depth and height, leaving the hot center clear.
    for (let i = 0; i < 24; i++) {
      const a = i * 2.4;
      const radius = 2.1 + (i % 5) * 1.18;
      mist.set(i,
        origin.x + Math.cos(a) * radius + .65 * Math.sin(time * .09 + i),
        origin.y + .22 + .09 * Math.sin(a + time * .13),
        origin.z + Math.sin(a) * radius,
        4.8 + i % 3, .64 + .14 * (i % 4), .15);
    }
    mist.commit(time);

    if (!head || !shepherd.visible) {
      cycle = 0;
      for (const puff of puffs) puff.age = Infinity;
      vapor.commit(time, false);
      return;
    }
    // Sample the animated head only at emission. Exhaled air then drifts independently.
    const previous = cycle;
    cycle += dt;
    if (cycle >= breathInterval) {
      cycle -= breathInterval;
      breathInterval = nextBreathInterval();
    }
    let active = false;
    puffs.forEach((puff, i) => {
      const release = .25 + i * .12;
      if (previous < release && cycle >= release) {
        head.getWorldPosition(mouth);
        forward.copy(faceAxis).transformDirection(head.matrixWorld);
        puff.start.copy(mouth).addScaledVector(forward, .16);
        puff.start.y -= .012;
        puff.direction.copy(forward);
        puff.age = 0;
      }
      puff.age += dt;
      const t = puff.age;
      if (t >= 1.55) {
        vapor.set(i, 0, 0, 0, 0, 0, 0);
        return;
      }
      active = true;
      const d = .42 * (1 - Math.exp(-2.2 * t));
      const size = .075 + .31 * t;
      vapor.set(i,
        puff.start.x + d * puff.direction.x + t * (.055 + .035 * Math.sin(i * 4)),
        puff.start.y + d * puff.direction.y + .09 * t * t,
        puff.start.z + d * puff.direction.z,
        size, size * .82, .3 * Math.min(1, t * 6) * (1 - t / 1.55));
    });
    vapor.commit(time, active);
  };
}
