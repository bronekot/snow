import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

function readScript(file) {
  const html = readFileSync(new URL(file, import.meta.url), "utf8");
  return html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
}

const classic = readScript("./snow.html");
const snow2 = readScript("./snow2.html");

function snowfall(script, random, search = "", width = 1920, webgl = null) {
  let nextFrame;
  let resize;
  let circles;
  const window = {
    innerWidth: width, innerHeight: 1080,
    location: { search },
    addEventListener(event, callback) {
      if (event === "resize") resize = callback;
    },
  };
  const ctx = {
    globalAlpha: 1,
    clearRect() { circles = []; },
    arc(x, y, radius) { circles.push([x, y, radius]); },
    beginPath() {},
    fill() { circles.at(-1).push(this.globalAlpha); },
  };
  runInNewContext(script, {
    Math: Object.assign(Object.create(Math), { random }),
    URLSearchParams,
    requestAnimationFrame(callback) { nextFrame = callback; },
    window,
    document: {
      createElement: () => ({
        getContext(type) {
          if (type === "2d") return ctx;
          assert.equal(type, "webgl2");
          return webgl;
        },
        addEventListener() {},
        cloneNode() { return { ...this }; },
        replaceWith() {},
      }),
      body: { append() {} },
      addEventListener(event, callback) {
        if (event === "DOMContentLoaded") callback();
      },
    },
  });
  return (timestamp, newWidth, newHeight) => {
    if (newWidth !== undefined) {
      window.innerWidth = newWidth;
      window.innerHeight = newHeight;
      resize();
    }
    const frame = nextFrame;
    nextFrame = undefined;
    frame(timestamp);
    return circles;
  };
}

test("snow reserves 50% extra flakes for the two side margins", () => {
  const render = snowfall(classic, () => 0.5); // All flakes spawn in the center.
  assert.equal(render(0).length, 300);
});

test("Snow 2 defaults to 3D WebGL with focus and submits all visible flakes in one draw", () => {
  let focus;
  let uploaded;
  const draws = [];
  const gl = {
    createProgram() { return {}; },
    createShader() { return {}; },
    shaderSource() {}, compileShader() {}, attachShader() {}, deleteShader() {},
    getShaderParameter() { return true; },
    linkProgram() {}, useProgram() {},
    getProgramParameter() { return true; },
    getUniformLocation(program, name) { return name; },
    uniform1i(name, value) { if (name === "focus") focus = Boolean(value); },
    uniform1f() {}, uniform2f() {}, viewport() {}, enable() {}, disable() {}, blendFunc() {},
    createBuffer() { return {}; },
    bindBuffer() {}, bufferData() {}, enableVertexAttribArray() {},
    vertexAttribPointer() {}, vertexAttribDivisor() {}, clear() {},
    bufferSubData(target, offset, data, start, length) {
      uploaded = Array.from(data.subarray(start, start + length));
    },
    drawArraysInstanced(mode, first, vertices, count) { draws.push([vertices, count]); },
  };
  snowfall(snow2, () => 0.5, "", 1920, gl)(0);
  assert.equal(focus, true);
  assert.deepEqual(draws, [[4, 318]]);
  assert.equal(uploaded.length, 318 * 12);
  assert.deepEqual(uploaded.slice(0, 2), [960, 540]);
  assert.ok(uploaded[5] > 0 && uploaded[6] > 0); // Downward exposure path and defocus.
  const before = uploaded;
  snowfall(snow2, () => 0.5, "?size=2&count=1", 1920, gl)(0);
  assert.equal(uploaded[2], 2 * before[2]);
  assert.deepEqual(uploaded.slice(3, 12), before.slice(3, 12));
  assert.deepEqual(draws.at(-1), [4, 2]);
  snowfall(snow2, () => 0.5, "?count=0&focus=0", 1920, gl)(0);
  assert.equal(focus, false);
  assert.equal(draws.length, 2);

  const flat = snowfall(snow2, () => 0.5, "?perspective=0&count=1", 1920, gl);
  flat(0);
  assert.deepEqual(uploaded, [960, 540, 2.5, 1, 960, 540, 2.5, 1]);
  flat(0, 1280, 720);
  assert.deepEqual(uploaded, [640, 360, 2.5, 1, 640, 360, 2.5, 1]);
});

test("Snow 2 preserves 3D motion on Canvas when WebGL is unavailable", () => {
  const settings = "?seed=1376&count=50";
  const canvas = snowfall(snow2, Math.random, settings + "&mode=canvas");
  const fallback = snowfall(snow2, Math.random, settings);
  for (const time of [0, 250, 500]) {
    const expected = canvas(time);
    assert.ok(expected.length);
    assert.deepEqual(fallback(time), expected);
  }
});

test("invalid settings fall back to defaults and zero is preserved", () => {
  for (const count of ["", "-1", "1.5", "200px", "10001", "Infinity"]) {
    assert.equal(snowfall(classic, () => 0.5, `?count=${count}`)(0).length, 300);
  }
  assert.equal(snowfall(classic, () => 0.5, "?count=0")(0).length, 0);

  function drift(maxWind) {
    const render = snowfall(classic, () => 0.55, `?count=1&maxWind=${maxWind}`);
    const start = render(0)[0][0];
    return render(1000)[0][0] - start;
  }
  for (const value of ["", "-5", "0,5", "Infinity"]) {
    assert.equal(drift(value), drift(10));
  }
  assert.equal(drift(0), 3);
});

test("resizing preserves relative positions even after a zero-sized viewport", () => {
  const render = snowfall(classic, () => 0.5, "?count=1");
  const before = render(0);
  assert.deepEqual(render(0, 1280, 720)[0].slice(0, 2), [640, 360]);
  render(0, 0, 0);
  assert.deepEqual(render(0, 1920, 1080), before);
});

test("snow starts at its sustained density", () => {
  let seed = 12345;
  const render = snowfall(classic, () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  });
  const initial = render(0).length;
  let settled;
  for (let frame = 1; frame <= 420; frame++) {
    settled = render(frame * 1000 / 60).length;
  }
  assert.ok(Math.abs(initial - 200) < 40, `initial count: ${initial}`);
  assert.ok(Math.abs(initial - settled) < 40, `settled count: ${settled}`);
});

test("snow resumes from the previous frame after a long pause", () => {
  const render = snowfall(classic, () => 0.55, "?count=1");
  const before = render(16);
  assert.ok(before.length > 0);
  assert.deepEqual(render(30016), before);
  assert.ok(render(30033)[0][1] > before[0][1]);
});

test("snow fades as its radius crosses three pixels", () => {
  const render = snowfall(classic, () => 0.625, "?count=1");
  for (const [timestamp, expectedRadius] of [[0, 2.875], [50000 / 60, 3], [1000, 3.025]]) {
    const [, , radius, alpha] = render(timestamp)[0];
    assert.ok(Math.abs(radius - expectedRadius) < 1e-12);
    assert.ok(Math.abs(alpha - Math.min(1, 81 / radius ** 4)) < 1e-12);
  }
});

test("snow travels the same distance at 30 and 60 FPS", () => {
  function displacement(fps) {
    const render = snowfall(classic, () => 0.55, "?count=1");
    const [x, y] = render(0)[0];
    let end;
    for (let frame = 1; frame <= fps; frame++) {
      end = render(frame * 1000 / fps)[0];
    }
    return [end[0] - x, end[1] - y];
  }
  const [dx, dy] = displacement(30);
  const [dx60, dy60] = displacement(60);
  assert.ok(dx > 10 && dy > 0);
  assert.ok(Math.abs(dx - dx60) < 1e-8);
  assert.ok(Math.abs(dy - dy60) < 1e-8);
});

test("snow resets only after the entire flake leaves the bottom edge", () => {
  const render = snowfall(classic, () => 0.55, "?count=1");
  for (let frame = 0; frame < 131; frame++) render(frame * 1000 / 60);
  const [[, y, radius]] = render(131 * 1000 / 60);
  assert.ok(y > 1080 && y - radius < 1080);
  assert.equal(render(132 * 1000 / 60).length, 0);
});

test("snow wraps in both directions even across multiple widths in one frame", () => {
  for (const value of [0.25, 0.75]) {
    const render = snowfall(classic, () => value, "?count=1", 10);
    const [[, y]] = render(0);
    const wrapped = render(500);
    assert.equal(wrapped.length, 2);
    const [nextX, nextY] = wrapped[0];
    assert.ok(nextX > 0 && nextX < 10);
    assert.ok(nextY > y);
  }
});

function volume(options = "") {
  return runInNewContext(snow2 + "\nnew SnowVolume(1920, 1080)", {
    window: { location: { search: `?${options}&count=1` } },
    Math: Object.assign(Object.create(Math), { random: () => 0.5 }),
    URLSearchParams,
    document: { addEventListener() {} },
  });
}

function project(scene, ticks = 0) {
  const visible = [];
  scene.draw(ticks, 1920, 1080, { draw: (...instance) => visible.push(instance) });
  return visible;
}

test("camera projects positions, sizes and exposure at inverse depth", () => {
  const scene = volume("windZ=0");
  const [a, b] = scene.flakes;
  Object.assign(a, { x: 0.2, y: -0.1, z: 1.2, vx: 0.15 });
  Object.assign(b, { x: 0.2, y: -0.1, z: 2.4, vx: 0.15 });
  const [near, far] = project(scene);
  assert.ok(Math.abs((near[0] - 960) - 2 * (far[0] - 960)) < 1e-9);
  assert.ok(Math.abs((near[1] - 540) - 2 * (far[1] - 540)) < 1e-9);
  for (const i of [2, 4, 5]) assert.equal(near[i], 2 * far[i]);
  assert.ok(near[6] > 0 && far[6] === 0);
  a.z = 3.6;
  a.radius = b.radius * 1.5;
  const [distant, focused] = project(scene);
  assert.ok(Math.abs(distant[2] - focused[2]) < 1e-9);
  assert.ok(distant[6] > 0 && focused[6] === 0);
});

test("focus distance, aperture and shutter have separate optical effects", () => {
  function optics(settings) {
    const scene = volume(settings);
    const [p] = scene.flakes;
    Object.assign(p, { x: 0.1, y: 0, z: 2, vx: 0.2, vy: 0.4, vz: 0 });
    return project(scene)[0];
  }
  const normal = optics("fStop=2&shutter=160");
  const changed = optics("fStop=4&shutter=80");
  assert.equal(optics("focusDistance=2")[6], 0);
  assert.equal(changed[6] * 2, normal[6]);
  assert.equal(changed[4], normal[4] * 2);
  assert.equal(changed[5], normal[5] * 2);
  assert.equal(optics("shutter=0")[5], 0);
  assert.equal(optics("speed=0.5")[5], normal[5] / 2);
  assert.equal(optics("speed=0")[5], 0);
  assert.ok(optics("fov=90")[2] < normal[2]);
});

test("invalid Snow 2 settings fall back to defaults without changing the seeded scene", () => {
  const clean = volume("seed=0");
  const invalid = volume("seed=0&minDiameter=8&maxDiameter=2&windX=NaN&windY=2&windZ=-2" +
    "&maxWindZ=-5&fov=0&focusDistance=Infinity&shutter=4&fStop=0&size=0" +
    "&turbulence=3&gusts=-1&compactness=2&speed=-1");
  const frames = scene => project(scene, 90).map(p => p.slice(0, 8));
  const expected = frames(clean);
  assert.ok(expected.length);
  assert.deepEqual(frames(invalid), expected);
  assert.equal(volume("count=0").flakes.length, 0);
});

test("depth wind changes distance and projected size while preserving physical size", () => {
  const control = volume("windZ=0&maxWind=0");
  control.flakes[0].x = 0.7;
  const [[driftX]] = project(control, 30);
  for (const direction of [-1, 1]) {
    const scene = volume(`windZ=${direction}&maxWind=0`);
    const flake = scene.flakes[0];
    flake.x = 0.7;
    const { z, radius } = flake;
    const [[, , r]] = project(scene);
    const [[nextX, , nextR]] = project(scene, 30);
    assert.ok((z - flake.z) * direction > 0);
    assert.ok((nextR - r) * direction > 0);
    assert.ok((nextX - driftX) * direction > 0);
    assert.equal(flake.radius, radius);
  }
});

test("seeded wind changes smoothly and is independent of particle count", () => {
  const a = volume("seed=31415");
  const b = volume("seed=31415&count=12");
  for (let i = 0; i < 1800; i++) {
    const previous = a.wind.z;
    a.step();
    b.step();
    assert.ok(Math.abs(a.wind.z - previous) < 0.02);
    for (const axis of ["x", "y", "z"]) assert.equal(a.wind[axis], b.wind[axis]);
  }
  const steady = volume("gusts=0");
  for (let i = 0; i < 600; i++) steady.step();
  for (const axis of ["x", "y", "z"]) assert.equal(Math.abs(steady.wind[axis]), 0);
});

test("automatic wind keeps its heading across gusts and turns gradually over a minute", () => {
  const turns = [];
  const minuteTurns = [];
  const speedChanges = [];
  for (const seed of [0, 7, 42, 31415, 123456, 987654]) {
    const { wind } = volume("count=0&seed=" + seed);
    const samples = [];
    for (let second = 0; second < 180; second++) {
      for (let i = 0; i < 60; i++) wind.step();
      const { x, y, z } = wind;
      const speed = Math.hypot(x, y, z);
      samples.push({ x, y, z, speed });
      for (const lag of [10, 60]) {
        const earlier = samples[second - lag];
        if (!earlier || Math.min(earlier.speed, speed) < 0.15) continue;
        const dot = x * earlier.x + y * earlier.y + z * earlier.z;
        const cosine = dot / (speed * earlier.speed);
        const degrees = Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
        if (lag === 10) {
          turns.push(degrees);
          speedChanges.push(Math.abs(speed - earlier.speed));
        } else {
          minuteTurns.push(degrees);
        }
      }
    }
  }
  const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const short = median(turns);
  const long = median(minuteTurns);
  assert.ok(short > 1 && short < 18, `10 s turn: ${short}°`);
  assert.ok(long > short && long < 40, `60 s turn: ${long}°`);
  assert.ok(median(speedChanges) > 0.01);
  assert.ok(turns.filter(angle => angle > 90).length < 0.02 * turns.length);
});

test("a strong gust can reverse a light flow continuously through a lull", () => {
  const { wind } = volume("seed=1376");
  const { x, z } = wind;
  let minimum = Math.hypot(x, z);
  for (let i = 0; i < 5 * 60; i++) {
    const previousX = wind.x;
    const previousZ = wind.z;
    wind.step();
    assert.ok(Math.hypot(wind.x - previousX, wind.z - previousZ) < 0.02);
    minimum = Math.min(minimum, Math.hypot(wind.x, wind.z));
  }
  assert.ok(Math.hypot(x, z) > 0.15 && Math.hypot(wind.x, wind.z) > 0.15);
  assert.ok(minimum < 0.12);
  assert.ok(x * wind.x + z * wind.z < 0);
});

test("gusts on a prescribed wind vary its strength without reversing it", () => {
  const steady = volume("seed=72&windX=-1&windZ=1");
  const gusty = volume("seed=72&windX=-1&windZ=1&maxWindZ=10&gusts=2");
  const first = gusty.wind.x;
  for (let i = 0; i < 240; i++) {
    steady.step();
    gusty.step();
    assert.equal(steady.wind.x, -1);
    assert.ok(Math.abs(steady.wind.z + 0.105) < 1e-10);
    assert.ok(gusty.wind.x >= -1 && gusty.wind.x < 0);
    assert.equal(gusty.wind.x, gusty.wind.z);
  }
  assert.notEqual(gusty.wind.x, first);
});

test("gravity and drag restore the fall speed from rest or overspeed", () => {
  const scene = volume("gusts=0&turbulence=0&minDiameter=5&maxDiameter=5&compactness=1");
  const [a, b] = scene.flakes;
  a.vy = 0;
  b.vy = 2 * b.terminal;
  scene.step();
  assert.ok(a.vy > 0 && a.vy < a.terminal);
  assert.ok(b.vy > b.terminal && b.vy < 2 * b.terminal);
  for (let i = 0; i < 60; i++) scene.step();
  for (const p of scene.flakes) assert.ok(Math.abs(p.vy - p.terminal) < 0.02);
});

test("lateral gusts accelerate flakes gradually, with more lag for dense snow", () => {
  function response(compactness) {
    const scene = volume("windX=0.4&windY=0&windZ=0&turbulence=0&minDiameter=5&maxDiameter=5" +
      "&compactness=" + compactness);
    const [p] = scene.flakes;
    assert.equal(p.radius, 0.0025);
    p.vx = 0;
    scene.step();
    const first = p.vx;
    assert.ok(first > 0 && first < 0.4);
    for (let i = 0; i < 30; i++) scene.step();
    assert.ok(p.vx > first);
    assert.ok(Math.abs(Math.hypot(p.nx, p.ny, p.nz) - 1) < 1e-10);
    return { first, terminal: p.terminal };
  }
  const loose = response(0);
  const dense = response(1);
  assert.ok(loose.first > dense.first);
  assert.ok(loose.terminal > 0.35 && loose.terminal < 0.45);
  assert.ok(dense.terminal > 1.1 && dense.terminal < 1.3);
});

test("specified wind axes and local turbulence act independently", () => {
  const options = "windX=-0.5&windY=1&windZ=0&maxWind=6&seed=2&";
  const calm = volume(options + "turbulence=0");
  const rough = volume(options + "turbulence=2");
  const [a] = calm.flakes;
  const [b] = rough.flakes;
  assert.equal(a.vy, a.terminal - 0.2);
  assert.equal(a.vy, b.vy);
  for (let i = 0; i < 180; i++) {
    calm.step();
    rough.step();
    assert.ok(Math.abs(calm.wind.x + 0.3) < 1e-10);
    assert.equal(calm.wind.y, -0.2);
    assert.equal(Math.abs(calm.wind.z), 0);
  }
  assert.notEqual(a.vy, b.vy);
});

test("Snow 2 speed scales the whole animation in both motion modes", () => {
  for (const perspective of [0, 1]) {
    const query = `?mode=canvas&count=12&seed=1376&perspective=${perspective}`;
    const normal = snowfall(snow2, () => 0.55, query);
    const slow = snowfall(snow2, () => 0.55, query + "&speed=0.5");
    const paused = snowfall(snow2, () => 0.55, query + "&speed=0");
    const first = paused(0);
    assert.ok(first.length);
    for (const t of [0, 125, 500, 1000, 1500]) {
      assert.deepEqual(slow(t), normal(t / 2));
      assert.deepEqual(paused(t), first);
    }
  }
});

test("Snow 2 follows the same trajectory at 30, 60 and 144 FPS and resumes after pauses", () => {
  function simulate(fps) {
    const render = snowfall(snow2, () => 0.5, "?mode=canvas&count=1");
    let frame;
    for (let i = 0; i <= fps; i++) frame = render(i * 1000 / fps);
    assert.ok(frame.length > 0);
    assert.deepEqual(render(30000), frame);
    return frame[0];
  }
  const reference = simulate(60);
  for (const fps of [30, 144]) {
    simulate(fps).forEach((value, i) => assert.ok(Math.abs(value - reference[i]) < 1e-8));
  }
});

test("Snow 2 in flat mode reproduces the original motion", () => {
  const original = snowfall(classic, () => 0.6, "?count=1");
  const unchanged = snowfall(snow2, () => 0.6,
    "?mode=canvas&perspective=0&count=1&windX=1&windY=1&windZ=1&size=2&fov=90&gusts=0&seed=43");
  for (const t of [0, 500, 1000]) assert.deepEqual(unchanged(t), original(t));
});

test("the side margins carry flakes outside the picture before recycling", () => {
  for (const sign of [-1, 1]) {
    const scene = volume("windX=" + sign + "&windZ=0&gusts=0&turbulence=0");
    const [p] = scene.flakes;
    const edge = scene.halfWidth * p.z / 1.5;
    p.x = sign * edge;
    scene.step();
    assert.ok(sign * p.x > edge && sign * p.x < scene.halfWidth * p.z);
    const { z, radius } = p;
    scene.resize(960, 1080);
    assert.ok(sign * p.x > edge / 2 && sign * p.x < scene.halfWidth * z);
    assert.equal(p.radius, radius);
    p.x = sign * scene.halfWidth * p.z;
    scene.random = () => 0.01;
    scene.step();
    assert.ok(-sign * p.x > scene.halfWidth * p.z / 1.5);
  }
});

test("steady wind in either depth direction preserves density throughout the volume", () => {
  const expected = (2 ** 3 - 0.65 ** 3) / (4 ** 3 - 0.65 ** 3);
  for (const windZ of [-1, 1]) {
    const scene = volume("seed=348&count=200&maxWindZ=10&windZ=" + windZ);
    const counts = [0, 0, 0, 0];
    let near = 0;
    let total = 0;
    let samples = 0;
    for (let frame = 0; frame < 900; frame++) {
      if (frame % 10 === 0) {
        samples++;
        for (const [x, y, , , , , , , p] of project(scene)) {
          if (x < 0 || x >= 1920 || y < 0 || y >= 1080) continue;
          counts[Math.floor(x / 480)]++;
          if (p.z >= 0.65 && p.z < 4) {
            total++;
            if (p.z < 2) near++;
          }
        }
      }
      scene.step();
    }
    for (const n of counts) assert.ok(Math.abs(n / samples - 50) < 6);
    assert.ok(Math.abs(near / total - expected) < 0.025);
  }
});
