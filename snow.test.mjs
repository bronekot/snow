import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("./snow.html", import.meta.url), "utf8");
const [, script] = html.match(/<script type="module">([\s\S]*?)<\/script>/);

function snowfall(random, count = 200) {
  let nextFrame;
  let circles;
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
    performance: { now: () => 0 },
    requestAnimationFrame(callback) { nextFrame = callback; },
    window: {
      innerWidth: 1920, innerHeight: 1080,
      location: { search: `?count=${count}` },
      addEventListener() {},
    },
    document: {
      createElement: () => ({ getContext: () => ctx }),
      body: { append() {} },
      addEventListener(event, callback) {
        if (event === "DOMContentLoaded") callback();
      },
    },
  });
  return (timestamp) => {
    nextFrame(timestamp);
    return circles;
  };
}

test("snow starts at its sustained density", () => {
  let seed = 12345;
  const render = snowfall(() => {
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
  const render = snowfall(() => 0.55, 1);
  const before = render(16);
  assert.ok(before.length > 0);
  assert.deepEqual(render(30016), before);
  assert.ok(render(30033)[0][1] > before[0][1]);
});

test("snow fades as its radius crosses three pixels", () => {
  const render = snowfall(() => 0.625, 1);
  for (const [timestamp, expectedRadius] of [[0, 2.875], [50000 / 60, 3], [1000, 3.025]]) {
    const [, , radius, alpha] = render(timestamp)[0];
    assert.ok(Math.abs(radius - expectedRadius) < 1e-12);
    assert.ok(Math.abs(alpha - Math.min(1, 81 / radius ** 4)) < 1e-12);
  }
});

test("wind carries snow the same distance at 30 and 60 FPS", () => {
  function drift(fps) {
    const render = snowfall(() => 0.55, 1);
    const start = render(0)[0][0];
    let x = start;
    for (let frame = 1; frame <= fps; frame++) {
      x = render(frame * 1000 / fps)[0][0];
    }
    return x - start;
  }
  const at30 = drift(30);
  assert.ok(at30 > 10);
  assert.ok(Math.abs(at30 - drift(60)) < 1e-8);
});
