import * as THREE from "three";

// Tileable 3D noise. Hardware interpolation keeps each octave to one lookup.
function makeNoise() {
  const size = 48;
  // Keep the flame pattern consistent between scene loads without changing global RNG state.
  let seed = 173;
  const bytes = Uint8Array.from({ length: size ** 3 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  const texture = new THREE.Data3DTexture(bytes, size, size, size);
  texture.format = THREE.RedFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createFireVolume(scene, origin) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      field: { value: makeNoise() },
      seconds: { value: 0 },
      power: { value: 1 },
      steps: { value: 32 }
    },
    vertexShader: `
      varying vec3 eye;
      varying vec3 exitPoint;
      void main() {
        eye = (inverse(modelViewMatrix) * vec4(0., 0., 0., 1.)).xyz;
        exitPoint = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      precision highp sampler3D;
      uniform sampler3D field;
      uniform float seconds;
      uniform float power;
      uniform int steps;
      varying vec3 eye;
      varying vec3 exitPoint;

      float noise3(vec3 p) {
        return texture(field, p / 48.).r - .5;
      }

      // Approximate the three main logs in the splat, in unit-box coordinates.
      float logDistance(vec3 p, vec3 a, vec3 b, float radius) {
        vec3 axis = b - a;
        float t = clamp(dot(p - a, axis) / dot(axis, axis), 0., 1.);
        return length(p - a - t * axis) - radius;
      }

      float woodDistance(vec3 p) {
        float crossbar = logDistance(p, vec3(-.44, -.395, -.065), vec3(.38, -.39, -.025), .075);
        float left = logDistance(p, vec3(-.207, -.40, .39), vec3(-.046, -.286, -.19), .073);
        float right = logDistance(p, vec3(.154, -.408, .225), vec3(.036, -.326, -.225), .068);
        return min(crossbar, min(left, right));
      }

      float heat(vec3 p) {
        float h = p.y + .5;
        // Bend the plume coherently across each horizontal slice, then fray the edges.
        float lift = smoothstep(.08, .53, h);
        float rise = h * 5.6 - seconds * 2.65;
        vec2 bend = vec2(noise3(vec3(rise, 1., 5.)), noise3(vec3(rise, 7., 2.)));
        vec2 xz = p.xz - lift * (.23 * bend + vec2(.07 * h, 0.));
        vec3 q = vec3(xz.x * 11., rise, xz.y * 11.);
        float curl = noise3(q * .67);
        q.xz += vec2(curl, -curl) * 1.6;
        float turbulence = noise3(q) + .47 * noise3(q * 2.24) + .19 * noise3(q * 4.7);
        // Uneven, tapering ribbons which converge as the hot air rises.
        float y = h / power;
        vec2 root = xz / (1. - .43 * h);
        float core = .183 - .20 * y - length(root * vec2(1.05, 1.27));
        core = max(core, .142 - .21 * y - length(root - vec2(.223, .09)));
        core = max(core, .15 - .205 * y - length(root - vec2(-.21, .044)));
        core = max(core, .13 - .23 * y - length(root - vec2(.09, -.21)));
        core = max(core, .108 - .20 * y - length(root - vec2(-.068, .209)));
        float tongue = core + mix(.05, .235, smoothstep(.07, .35, h)) * turbulence;
        // A low bed of coals fills the gaps even as individual tongues die out.
        float coal = (1. - smoothstep(.025, .115, h))
                   * (1. - smoothstep(.18, .37, length(p.xz)))
                   * (.32 + .19 * turbulence);
        float edge = 1. - smoothstep(.34, .49, length(p.xz));
        float grain = noise3(q * vec3(3.8, 2.6, 3.8));
        return max(coal, smoothstep(.014, .156, tongue) * (.84 + .47 * grain)) * edge * smoothstep(0., .025, h)
               * (1. - smoothstep(.78, 1., h));
      }

      void main() {
        // Trace only the segment inside the unit cube, from the near face to the far face.
        vec3 ray = normalize(exitPoint - eye);
        vec3 entry = (mix(vec3(.5), vec3(-.5), step(vec3(0.), ray)) - eye) / (ray + vec3(1e-8));
        float nearT = max(0., max(entry.x, max(entry.y, entry.z)));
        float span = length(exitPoint - eye) - nearT;
        float stride = span / float(steps);
        float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))));
        vec3 p = eye + ray * (nearT + stride * mix(.5, jitter, .35));
        float energy = 0.;
        float peak = 0.;
        float heightSum = 0.;
        float transmission = 1.;
        float glow = 0.;
        for (int i = 0; i < 32; ++i) {
          if (i >= steps) break;
          float density = heat(p);
          if (p.y < -.135) {
            float wood = woodDistance(p);
            float contact = 1. - smoothstep(.015, .104, abs(wood));
            float warmth = 1. - smoothstep(.18, .45, length(p.xz));
            // Accumulate front to back so foreground wood hides the fire behind it.
            transmission *= smoothstep(-.044, .014, wood);
            density *= smoothstep(-.01, .045, wood);
            if (contact > 0.) {
              float grain = noise3(p * vec3(24., 36., 10.));
              float fissure = smoothstep(.19, .39, grain);
              glow += transmission * contact * warmth * stride * (.27 + 2.1 * fissure) * power;
              density += contact * warmth * smoothstep(.008, .06, wood) * (.24 + grain * .44);
            }
          }
          float weight = transmission * density * stride;
          peak = max(peak, transmission * density);
          energy += weight;
          heightSum += weight * (p.y + .5);
          if (transmission < .015) break;
          p += ray * stride;
        }
        // Copper shadows, amber body and a small honey-coloured core.
        float height = heightSum / max(energy, .0001);
        // Preserve small bright ridges that would disappear in the integrated density.
        float fire = .79 * (1. - exp(-energy * 11.)) + .21 * peak;
        float tip = smoothstep(.42, .89, height);
        vec3 rgb = mix(vec3(.54, .061, .016), vec3(.94, .188, .028), smoothstep(.12, .43, fire));
        rgb = mix(rgb, vec3(1., .414, .074), smoothstep(.37, .73, fire));
        rgb = mix(rgb, vec3(1., .756, .32), smoothstep(.62, .97, fire));
        float alpha = smoothstep(.052, .71, fire) * (.86 - .2 * tip);
        float coalAlpha = (1. - alpha) * (1. - exp(-glow * 6.));
        vec3 coalColor = vec3(.85, .12, .019);
        gl_FragColor = vec4((rgb * alpha + coalColor * coalAlpha) / max(.0001, alpha + coalAlpha),
                            alpha + coalAlpha);
        #include <colorspace_fragment>
      }
    `
  });
  const volume = new THREE.Mesh(new THREE.BoxGeometry(), material);
  volume.name = "Volumetric campfire";
  volume.scale.set(1.32, 1.34, 1.32);
  volume.position.copy(origin);
  volume.position.y += volume.scale.y * .5 + .09;
  volume.renderOrder = 11;
  volume.raycast = () => {};
  scene.add(volume);

  return (time, intensity, xr) => {
    material.uniforms.seconds.value = time;
    material.uniforms.power.value = intensity;
    material.uniforms.steps.value = xr ? 18 : 32;
  };
}
