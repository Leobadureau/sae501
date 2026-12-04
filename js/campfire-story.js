import * as THREE from "three";

const FR3_EFFECT_START = 40;
const DURATION = 16;
const WIDTH = 864;
const HEIGHT = 688;
const SCALE = 240;
const FIRE_X = WIDTH / 2;
const FIRE_Y = 664;
const PIXEL_TO_WORLD = 1.18 / SCALE;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (x) => {
  x = clamp(x);
  return x * x * (3 - 2 * x);
};
const rand = (a, b) => a + Math.random() * (b - a);

function surface(width, height, readback = false) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", { willReadFrequently: readback });
}

// Seeded multi-scale turbulent density from aldila_v5b.
let seed = 17;
const grid = Array.from({ length: 128 * 128 }, () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
});

function gridValue(x, y) {
  return grid[(x & 127) + (y & 127) * 128];
}

function noise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(x - i);
  const w = smooth(y - j);
  return (gridValue(i, j) * (1 - u) + gridValue(i + 1, j) * u) * (1 - w)
    + (gridValue(i, j + 1) * (1 - u) + gridValue(i + 1, j + 1) * u) * w;
}

function bakeParticles() {
  return Array.from({ length: 8 }, (_, k) => {
    const ctx = surface(192, 192);
    const image = ctx.createImageData(192, 192);
    for (let y = 0; y < 192; y++) {
      for (let x = 0; x < 192; x++) {
        const X = (x - 96) / 96;
        const Y = (y - 96) / 96;
        let n = 0;
        let amp = .55;
        for (let octave = 0; octave < 5; octave++) {
          const f = 2.3 * 2 ** octave;
          n += amp * noise(X * f + k * 13 + 44, Y * f + 22);
          amp *= .48;
        }
        const edge = smooth((1 - Math.hypot(X, Y)) / .48);
        const i = (y * 192 + x) * 4;
        image.data[i] = 222;
        image.data[i + 1] = 188;
        image.data[i + 2] = 150;
        image.data[i + 3] = clamp((n - .25) * 2.1) * edge * 180;
      }
    }
    ctx.putImageData(image, 0, 0);
    return ctx.canvas;
  });
}

const paths = new Map();
function path(ctx, outline, color) {
  if (!paths.has(outline)) paths.set(outline, new Path2D(outline));
  ctx.fillStyle = color;
  ctx.fill(paths.get(outline));
}

// Individually articulated, cut-paper shapes; angular joints and tapered ink edges.
function animal(g,x,y,z,t,dog=false,opacity=1){
 g.save();g.translate(x,y+Math.sin(t*2)*4*z);g.scale(z,z);g.rotate(Math.sin(t)*.065);const ink='#20150d';g.globalAlpha=opacity;
 const fill=d=>path(g,d,ink);
 function limb(x,y,phase,front,far){g.save();g.translate(x,y);let a=Math.sin(phase)*.85+(front?.13:-.13);g.rotate(a);g.globalAlpha=opacity*(far?.68:1);let l=dog?25:21;fill(`M-7 -8 Q-9 5 -4 ${l} L3 ${l+2} Q8 8 7 -8 Z`);g.translate(0,l);g.rotate((front?1:-1)*(.35+Math.max(0,Math.cos(phase))*.9));fill(`M-4 -3 L3 -3 L1 ${l*.78} L-5 ${l*.89} L-12 ${l*.87} L-11 ${l*.68} L-4 ${l*.66} Z`);g.restore()}
 let f=-29,h=31;limb(f,0,t+1.1,true,true);limb(h,0,t+3.1,false,true);
 if(dog){
 fill('M-33 -12 L-44 -24 Q-49 -36 -62 -34 L-71 -30 L-85 -25 L-91 -20 L-84 -16 L-72 -18 L-80 -11 L-68 -12 L-60 -19 L-49 -12 L-43 1 L-38 -3 L-35 12 L-30 6 L-24 13 L-19 6 Q-5 5 8 -1 L18 -5 Q29 13 40 6 L44 -5 Q43 -17 29 -21 Q8 -18 -7 -23 L-22 -25 Z');
 fill('M-58 -34 L-51 -50 L-43 -45 L-46 -25 L-54 -18 L-59 -23 Z');
 g.save();g.translate(37,-16);g.rotate(Math.sin(t*.6)*.18);fill('M0 0 Q15 -8 24 -17 Q35 -24 51 -20 L44 -16 L52 -16 L43 -11 L47 -10 L35 -5 L39 -4 L25 2 L13 3 L2 8 Z');g.restore();
 }else{
 fill('M-35 -20 L-43 -29 L-50 -43 L-60 -45 L-65 -41 L-76 -34 L-75 -29 L-69 -25 L-58 -28 L-53 -18 L-48 -6 L-44 -3 L-39 9 L-32 6 L-26 13 L-18 9 L-11 13 L-4 9 L4 14 L12 8 L20 12 L27 7 L34 9 L41 1 L45 -7 L42 -13 L46 -20 L38 -25 L35 -33 L26 -32 L19 -38 L10 -35 L4 -40 L-6 -36 L-14 -39 L-21 -33 L-31 -34 Z');
 fill('M-59 -41 L-77 -48 L-82 -44 L-74 -39 L-62 -36 Z M-51 -40 L-38 -49 L-34 -45 L-44 -36 Z M40 -21 L52 -25 L49 -15 L43 -11 Z');
 }
 limb(f,3,t,true,false);limb(h,3,t+2.25,false,false);
 // Carved slits: restrained internal strokes like cut paper, not cartoon outlines.
 g.globalCompositeOperation='destination-out';g.globalAlpha=.22*opacity;g.strokeStyle='#000';g.lineWidth=.9;g.beginPath();if(dog){g.moveTo(-38,-12);g.quadraticCurveTo(-31,-3,-28,3);g.moveTo(20,-12);g.quadraticCurveTo(29,-8,32,1)}else{for(let k=0;k<6;k++){let xx=-28+k*11;g.moveTo(xx,-23);g.quadraticCurveTo(xx-5,-16,xx+2,-12)}}g.stroke();g.restore();}

const ground = (x) => 290 + 18 * Math.sin(x * .008 + 1) + 7 * Math.sin(x * .021);

function drawLandscape(q) {
 q.fillStyle='#24170f';q.beginPath();q.moveTo(0,ground(0));for(let x=0;x<=640;x+=4)q.lineTo(x,ground(x)+noise(x*.15,8)*5);q.lineTo(640,350);q.quadraticCurveTo(320,385,0,350);q.fill();
 for(let k=0;k<170;k++){let x=(k*97.31)%640,y=ground(x)+3;let len=4+noise(k,12)*18;q.beginPath();q.moveTo(x-1,y);q.quadraticCurveTo(x+2,y-len*.6,x+len*.45,y-len);q.lineTo(x+2,y);q.fill()}
 q.save();q.translate(535,ground(535));q.globalAlpha=.88;path(q,'M-13 5 Q-2 -34 -13 -61 L-33 -83 L-54 -93 L-55 -97 L-28 -90 L-7 -72 L-2 -100 L-13 -121 L-8 -123 L5 -108 L13 -130 L18 -129 L11 -103 L8 -75 L30 -98 L55 -107 L57 -103 L35 -92 L13 -66 Q10 -33 17 5 Z','#24170f');q.restore();
}

function createVision(divisor) {
  const w = 640 / divisor;
  const h = 416 / divisor;
  const mist = surface(w, h, true);
  const shade = surface(w, h, true);
  const landscape = surface(w, h);
  landscape.scale(1 / divisor, 1 / divisor);
  drawLandscape(landscape);
  const image = mist.createImageData(w, h);
  const fine = new Float32Array(w * h);
  const radius = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x * divisor;
      const py = y * divisor;
      const i = y * w + x;
      fine[i] = noise(px * .7, py * .7);
      radius[i] = Math.hypot((px - 320) / 320, (py - 205) / 150);
    }
  }

  return function vision(ctx, back, t, elapsed, story) {
    const bw = SCALE * 2.7;
    const bh = SCALE * 1.65;
    const bx = FIRE_X - bw / 2;
    const by = FIRE_Y - SCALE * 2.15;
    shade.clearRect(0, 0, w, h);
    shade.drawImage(landscape.canvas, 0, 0);
    shade.save();
    shade.scale(1 / divisor, 1 / divisor);
    const animalOpacity = .67;
    const shift = 48 - clamp((elapsed - 3) / 10) * 115;
    for (let j = 0; j < 3; j++) {
      const x = 160 + j * 105 + shift;
      animal(shade, x, ground(x) - 37, .72 + (j % 2) * .08, elapsed * 7 + j * 1.8, false, animalOpacity);
    }
    const dogOpacity = animalOpacity * smooth((elapsed - 10) / .45);
    if (dogOpacity > 0) {
      const x = 485 + shift;
      animal(shade, x, ground(x) - 42, .83, elapsed * 9, true, dogOpacity);
    }
    shade.restore();

    mist.clearRect(0, 0, w, h);
    mist.drawImage(back.canvas, bx, by, bw, bh, 0, 0, w, h);
    const density = mist.getImageData(0, 0, w, h).data;
    const mask = shade.getImageData(0, 0, w, h).data;
    const out = image.data;
    out.fill(0);
    for (let y = 0; y < h; y++) {
      const yy = y * divisor;
      const warm = smooth((yy - 110) / 240) * .65;
      for (let x = 0; x < w; x++) {
        const pixel = y * w + x;
        const i = pixel * 4;
        const d = smooth((density[i + 3] / 255 - .01) / .13);
        if (d === 0 || radius[pixel] >= 1.12) continue;
        const xx = x * divisor;
        const borderNoise = noise(xx * .018 + t * .12, yy * .022 - t * .18);
        const edge = smooth((1 - radius[pixel] + (borderNoise - .5) * .24) / .54);
        if (edge < .001) continue;
        const n = noise(xx * .035 + t * .3, yy * .035 - t * .25);
        const glow = edge * d * story * (.42 + .58 * n);
        const ink = clamp(mask[i + 3] / 255 * 1.15 * .96);
        const texture = .72 + .28 * noise(xx * .09 + t * .15, yy * .09 - t * .4);
        const lum = glow * (1 - ink) * .60 * texture;
        const dark = glow * ink;
        const alpha = clamp(lum + dark);
        if (alpha < .001) continue;
        const grain = fine[pixel] * 13;
        out[i] = (lum * (184 + warm * 45 + grain) + dark * 19) / alpha;
        out[i + 1] = (lum * (181 + warm * 14 + grain) + dark * 16) / alpha;
        out[i + 2] = (lum * (178 - warm * 21 + grain) + dark * 14) / alpha;
        out[i + 3] = 255 * alpha;
      }
    }
    mist.putImageData(image, 0, 0);
    ctx.drawImage(mist.canvas, bx, by, bw, bh);
  };
}

function drawSmoke(ctx, textures, particles, t, intensity, front) {
  for (let i = 0; i < particles.length; i++) {
    if ((i % 3 === 0) !== front) continue;
    const p = particles[i];
    const age = (p.phase + t * .12) % 1;
    const spread = SCALE * (.11 + age * (.20 + intensity * .78));
    const x = FIRE_X + Math.sin(age * 5 + t * .35 + p.drift) * SCALE * .09 + p.drift * spread;
    const y = FIRE_Y - SCALE * .09 - age * SCALE * (1.55 + intensity * .5);
    const size = SCALE * (.12 + age * (.32 + intensity * .45)) * p.size;
    const alpha = Math.sin(age * Math.PI) * (.10 + intensity * .15) * (front ? 1 - intensity * .38 : 1);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(p.rot + p.spin * t);
    ctx.globalAlpha = alpha;
    ctx.drawImage(textures[p.tex], -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}

export function createCampfireStory(scene, fire) {
  const ctx = surface(WIDTH, HEIGHT);
  const back = surface(WIDTH, HEIGHT);
  const textures = bakeParticles();
  const particles = Array.from({ length: 125 }, (_, i) => ({
    phase: i / 125,
    drift: rand(-1, 1),
    rot: rand(-3, 3),
    spin: rand(-.23, .23),
    tex: i % 8,
    size: rand(.8, 1.3),
  }));
  const map = new THREE.CanvasTexture(ctx.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const geometry = new THREE.PlaneGeometry(WIDTH * PIXEL_TO_WORLD, HEIGHT * PIXEL_TO_WORLD);
  geometry.translate(0, (FIRE_Y - HEIGHT / 2) * PIXEL_TO_WORLD, 0);
  const plume = new THREE.Mesh(geometry, material);
  fire.getWorldPosition(plume.position);
  plume.position.y += .42;
  plume.renderOrder = 12;
  scene.add(plume);

  const eye = new THREE.Vector3();
  let time = 0;
  let lastFrame = -Infinity;
  let previewAt = null;
  let previousAudioElapsed = -1;
  let releaseAt = null;
  let releaseFrom = 0;
  let desktopVision;
  let vrVision;

  function update(delta, camera, narrationTime, immersive) {
    time += delta;

    // One upright plane for both eyes, rotated around its fixed world-space emitter.
    camera.getWorldPosition(eye).sub(plume.position);
    if (eye.x ** 2 + eye.z ** 2 > .0001) {
      plume.rotation.y = Math.atan2(eye.x, eye.z);
    }

    let audioElapsed = narrationTime === null ? -1 : narrationTime - FR3_EFFECT_START;
    // Finish the fade if FR_3 ends while the effect is still active.
    if (narrationTime === null && previousAudioElapsed >= 0 && previousAudioElapsed < DURATION) {
      releaseAt = time;
      releaseFrom = previousAudioElapsed;
    } else if (narrationTime !== null) {
      releaseAt = null;
    }
    previousAudioElapsed = audioElapsed;
    if (releaseAt !== null) {
      audioElapsed = releaseFrom + time - releaseAt;
      if (audioElapsed >= DURATION) releaseAt = null;
    }
    if (previewAt !== null && time - previewAt >= DURATION) previewAt = null;
    const elapsed = previewAt === null ? audioElapsed : time - previewAt;
    if (lastFrame + 1 / (immersive ? 24 : 30) > time + .001) return;
    lastFrame = time;

    // The existing cues start at 43 s (brebis) and 50 s (Biancone).
    const intensity = smooth(elapsed / 2.5) * (1 - smooth((elapsed - 13) / 3));
    const story = smooth((elapsed - 3) / 1.8) * (1 - smooth((elapsed - 11.5) / 2));
    back.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    drawSmoke(back, textures, particles, time, intensity, false);
    ctx.drawImage(back.canvas, 0, 0);
    if (story > 0) {
      const vision = immersive ? (vrVision ??= createVision(2)) : (desktopVision ??= createVision(1));
      vision(ctx, back, time, elapsed, story);
    }
    drawSmoke(ctx, textures, particles, time, intensity, true);
    map.needsUpdate = true;
  }

  return {
    update,
    preview: () => { previewAt = time; },
    stopPreview: () => { previewAt = null; previousAudioElapsed = -1; releaseAt = null; },
  };
}
