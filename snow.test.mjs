import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("./snow.html", import.meta.url), "utf8");
const [, script] = html.match(/<script type="module">([\s\S]*?)<\/script>/);

function snowfall(random, search = "", width = 1920) {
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
      createElement: () => ({ getContext: () => ctx }),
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
  const render = snowfall(() => 0.5); // All flakes spawn in the center.
  assert.equal(render(0).length, 300);
});

test("invalid settings fall back to defaults and zero is preserved", () => {
  for (const count of ["", "-1", "1.5", "200px", "10001", "Infinity"]) {
    assert.equal(snowfall(() => 0.5, `?count=${count}`)(0).length, 300);
  }
  assert.equal(snowfall(() => 0.5, "?count=0")(0).length, 0);

  function drift(maxWind) {
    const render = snowfall(() => 0.55, `?count=1&maxWind=${maxWind}`);
    const start = render(0)[0][0];
    return render(1000)[0][0] - start;
  }
  for (const value of ["", "-5", "0,5", "Infinity"]) {
    assert.equal(drift(value), drift(10));
  }
  assert.equal(drift(0), 3);
});

test("resizing preserves relative positions even after a zero-sized viewport", () => {
  const render = snowfall(() => 0.5, "?count=1");
  const before = render(0);
  assert.deepEqual(render(0, 1280, 720)[0].slice(0, 2), [640, 360]);
  render(0, 0, 0);
  assert.deepEqual(render(0, 1920, 1080), before);
});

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
  const render = snowfall(() => 0.55, "?count=1");
  const before = render(16);
  assert.ok(before.length > 0);
  assert.deepEqual(render(30016), before);
  assert.ok(render(30033)[0][1] > before[0][1]);
});

test("snow fades as its radius crosses three pixels", () => {
  const render = snowfall(() => 0.625, "?count=1");
  for (const [timestamp, expectedRadius] of [[0, 2.875], [50000 / 60, 3], [1000, 3.025]]) {
    const [, , radius, alpha] = render(timestamp)[0];
    assert.ok(Math.abs(radius - expectedRadius) < 1e-12);
    assert.ok(Math.abs(alpha - Math.min(1, 81 / radius ** 4)) < 1e-12);
  }
});

test("snow travels the same distance at 30 and 60 FPS", () => {
  function displacement(fps) {
    const render = snowfall(() => 0.55, "?count=1");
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
  const render = snowfall(() => 0.55, "?count=1");
  for (let frame = 0; frame < 131; frame++) render(frame * 1000 / 60);
  const [[, y, radius]] = render(131 * 1000 / 60);
  assert.ok(y > 1080 && y - radius < 1080);
  assert.equal(render(132 * 1000 / 60).length, 0);
});

test("snow wraps in both directions even across multiple widths in one frame", () => {
  for (const value of [0.25, 0.75]) {
    const render = snowfall(() => value, "?count=1", 10);
    const [[, y]] = render(0);
    const wrapped = render(500);
    assert.equal(wrapped.length, 2);
    const [nextX, nextY] = wrapped[0];
    assert.ok(nextX > 0 && nextX < 10);
    assert.ok(nextY > y);
  }
});
