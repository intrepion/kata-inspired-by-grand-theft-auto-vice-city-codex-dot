import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const edges = vi.hoisted(() => ({
  canvas: vi.fn(),
  draw3d: vi.fn(),
  dispose3d: vi.fn(),
}));
vi.mock("../src/game", async (original) => {
  const actual = await original();
  return {
    ...actual,
    Game: class extends actual.Game {
      constructor(...args) {
        super(...args);
        edges.classic = this;
      }
    },
  };
});
vi.mock("../src/streets/game", async (original) => {
  const actual = await original();
  return {
    ...actual,
    StreetGame: class extends actual.StreetGame {
      constructor(...args) {
        super(...args);
        edges.street = this;
      }
    },
  };
});
vi.mock("../src/vendor/three/three.module.min.js", async (original) => {
  const actual = await original();
  return {
    ...actual,
    WebGLRenderer: class {
      constructor() {
        if (edges.failWebGL) throw new Error("WebGL unavailable");
      }
      setPixelRatio() {}
      setSize() {}
      render = edges.draw3d;
      dispose = edges.dispose3d;
    },
  };
});

let dom;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom?.window.close();
});

function page({
  path = "/",
  readDenied = false,
  audioDenied = false,
  failWebGL = false,
} = {}) {
  vi.resetModules();
  edges.canvas.mockClear();
  edges.draw3d.mockClear();
  edges.dispose3d.mockClear();
  edges.failWebGL = failWebGL;
  dom = new JSDOM('<div id="app"></div>', { url: "http://127.0.0.1" + path });
  const { window } = dom;
  const { document, localStorage, location } = window;
  const denied = () => {
    throw new window.DOMException("Storage denied", "SecurityError");
  };
  if (readDenied)
    vi.spyOn(window.Storage.prototype, "getItem").mockImplementation(denied);
  const methods = [
    "fillRect",
    "fillText",
    "setTransform",
    "arc",
    "beginPath",
    "fill",
    "save",
    "restore",
    "translate",
    "scale",
    "rotate",
    "ellipse",
    "moveTo",
    "lineTo",
    "stroke",
    "closePath",
    "setLineDash",
    "strokeRect",
    "roundRect",
    "rect",
    "clip",
    "quadraticCurveTo",
    "clearRect",
  ];
  const ctx = {};
  for (const m of methods)
    ctx[m] = (...args) => {
      // Record only the display-boundary operations used in assertions.
      if (["fillText", "setTransform", "clearRect"].includes(m))
        edges.canvas(m, ...args);
    };
  ctx.createLinearGradient = ctx.createRadialGradient = () => ({
    addColorStop() {},
  });
  window.HTMLCanvasElement.prototype.getContext = () => ctx;
  let width = 940,
    height = 720,
    time = 100,
    frame;
  const captured = vi.fn();
  window.HTMLElement.prototype.setPointerCapture = captured;
  window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({
    width,
    height,
  });
  Object.defineProperties(window.HTMLCanvasElement.prototype, {
    clientWidth: { get: () => width },
    clientHeight: { get: () => height },
  });
  const sound = {
    starts: vi.fn(),
    resume: vi.fn(),
    gain: vi.fn(),
    freq: vi.fn(),
  };
  class Audio {
    constructor() {
      if (audioDenied) throw new Error("Audio unavailable");
    }
    currentTime = 0;
    resume = sound.resume;
    createGain() {
      return {
        gain: { setTargetAtTime: sound.gain },
        connect: (target) => target,
      };
    }
    createOscillator() {
      return {
        frequency: { setTargetAtTime: sound.freq },
        connect: (target) => target,
        start: sound.starts,
      };
    }
  }
  vi.spyOn(performance, "now").mockImplementation(() => time);
  for (const [k, v] of Object.entries({
    window,
    document,
    localStorage,
    location,
    AudioContext: Audio,
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(callback) {
      frame = callback;
    },
  }))
    vi.stubGlobal(k, v);
  const $ = (s) => document.querySelector(s);
  return {
    $,
    document,
    localStorage,
    sound,
    captured,
    tick() {
      frame((time += 100));
    },
    resize(w, h) {
      width = w;
      height = h;
    },
    hidden(value) {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new window.Event("visibilitychange"));
    },
    blur() {
      window.dispatchEvent(new window.Event("blur"));
    },
    click(s) {
      $(s).click();
    },
    press(key, { repeat = false, target = document.body } = {}) {
      const event = new window.KeyboardEvent("keydown", {
        key,
        repeat,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    },
    release(key) {
      window.dispatchEvent(new window.KeyboardEvent("keyup", { key }));
    },
    pointer(s, type, { button = 0, id = 1, movementX = 25 } = {}) {
      const event = new window.PointerEvent(type, {
        pointerId: id,
        button,
        movementX,
        bubbles: true,
        cancelable: true,
      });
      // Explicitly call the handler: some pointer handler properties in JSDOM
      // are only instance props rather than browser-dispatched handlers.
      $(s)["on" + type]?.(event);
      return event.defaultPrevented;
    },
    denyWrite() {
      vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(denied);
    },
  };
}

test("classic campaign preserves settings and stops input on pause, focus loss, or reset", async () => {
  const h = page({ path: "/?mode=classic" });
  h.localStorage.setItem(
    "neon-harbor.settings.v1",
    JSON.stringify({ muted: true, reduced: true }),
  );
  await import("../src/bootstrap");
  await vi.dynamicImportSettled();
  expect(h.$("#mute").getAttribute("aria-label")).toBe("Unmute sound");
  expect(h.$("#motion-setting").checked).toBe(true);
  h.press("P");
  expect(h.$("#settings").classList.contains("hidden")).toBe(true);
  h.click("#interact");
  h.click("#play");
  expect(h.document.activeElement.id).toBe("city");
  expect(h.sound.starts).toHaveBeenCalledTimes(4);
  expect(h.press("ArrowUp")).toBe(true);
  h.press("W");
  h.press("S");
  h.press("A");
  h.press("D");
  h.press(" ");
  h.press("M", { repeat: true });
  h.press("M", { target: h.$("#motion-setting") });
  h.press("M");
  expect(h.$("#mute").getAttribute("aria-label")).toBe("Mute sound");
  h.click("#mute");
  h.$("#sound-setting").click();
  h.$("#motion-setting").click();
  h.tick();
  for (const key of ["W", "S", "A", "D", " "]) h.release(key);
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowDown"]) h.press(key);
  h.tick();
  const forward = '[data-input="up"]';
  h.pointer(forward, "pointerdown");
  expect(h.$(forward).classList.contains("pressed")).toBe(true);
  h.pointer(forward, "pointerup");
  expect(h.$(forward).classList.contains("pressed")).toBe(false);
  h.pointer(forward, "pointerdown");
  h.blur();
  expect(h.document.activeElement.id).toBe("resume");
  expect(h.$(forward).classList.contains("pressed")).toBe(false);
  h.pointer(forward, "pointerdown");
  expect(h.$(forward).classList.contains("pressed")).toBe(false);
  h.click("#resume");
  h.press("E");
  h.press("T");
  h.press("R");
  h.tick();
  expect(h.sound.resume).toHaveBeenCalled();
  h.hidden(true);
  expect(h.document.activeElement.id).toBe("resume");
  h.hidden(false);
  h.click("#new-campaign");
  expect(h.$("#new-campaign").textContent).toMatch(/confirm/i);
  h.click("#new-campaign");
  expect(h.$("#welcome").classList.contains("hidden")).toBe(false);
});

test("classic HUD and renderer show active jobs, patrol phases, bodywork and save failure", async () => {
  const h = page({
    path: "/?mode=classic",
    readDenied: true,
    audioDenied: true,
  });
  const { JOBS } = await import("../src/game");
  await import("../src/main");
  const game = edges.classic;
  const state = game.view();
  const view = vi.spyOn(game, "view").mockImplementation(() => state);
  vi.spyOn(game, "update").mockImplementation(() => {});
  const saved = vi.spyOn(game, "save");
  h.click("#play");
  h.resize(550, 440);
  h.tick();
  expect(h.$("#mode").textContent).toBe("ON FOOT");
  expect(edges.canvas).toHaveBeenCalledWith("setTransform", 1, 0, 0, 1, 0, 0);
  let car = state.cars[0];
  Object.assign(car, { speed: -42, kind: "police", health: 0 });
  state.player.vehicle = car.id;
  Object.assign(state, {
    active: true,
    remaining: 12,
    failed: true,
    heat: 2,
    unseen: 0,
    target: null,
    elapsed: 0.4,
  });
  h.tick();
  expect(h.$("#mode").textContent).toBe(car.id.toUpperCase());
  expect(h.$("#condition-label").textContent).toBe("BODYWORK");
  expect(h.$("#heat-label").textContent).toBe("In pursuit");
  expect(h.$("#retry").getAttribute("aria-disabled")).toBe("false");
  expect(h.$("#timer").classList.contains("urgent")).toBe(true);
  Object.assign(state, {
    active: false,
    completed: JOBS.length,
    unseen: 3,
    target: { x: 170, y: 850 },
  });
  h.resize(880, 660);
  h.denyWrite();
  saved.mockReturnValueOnce("new progress");
  h.tick();
  expect(h.$("#heat-label").textContent).toBe("Cooling down");
  expect(h.$("#job-title").textContent).toBe("The city is on air.");
  expect(h.$("#message").textContent).toMatch(/storage is unavailable/i);
  view.mockRestore();
});

test("street keyboard and pointer controls pause cleanly; HUD reflects the playable scene", async () => {
  const h = page();
  await import("../src/bootstrap");
  await vi.dynamicImportSettled();
  const street = edges.street;
  h.click("#pause-street");
  h.click("#start-street");
  const canvas = h.$("#street-view");
  expect(h.press(" ", { target: h.$("#start-street") })).toBe(false);
  expect(h.press(" ", { target: canvas })).toBe(true);
  h.press("e");
  h.press("1");
  h.press("2");
  h.press("f");
  h.press("r");
  h.press("v", { target: h.$("#start-street") });
  h.press("d", { repeat: true });
  h.press("w");
  h.press("s");
  h.press("a");
  h.press("d");
  h.press("l");
  h.press("j");
  h.press("shift");
  h.press("z");
  h.tick();
  for (const k of ["w", "s", "a", "d", "l", "j", "z"]) h.release(k);
  for (const k of ["arrowup", "arrowdown", "arrowleft", "arrowright", "x"])
    h.press(k);
  expect(h.pointer("#street-view", "pointerdown", { button: 2 })).toBe(true);
  h.pointer("#street-view", "pointermove");
  h.pointer("#street-view", "pointerdown");
  h.tick();
  expect(h.captured).toHaveBeenCalled();
  h.pointer("#street-view", "pointerup");
  h.pointer("#street-view", "pointerup", { button: 2 });
  h.pointer("#street-view", "pointercancel");
  h.pointer("#street-view", "pointermove");
  h.blur();
  expect(street.view().paused).toBe(true);
  expect(h.document.activeElement.id).toBe("resume-street");
  h.click("#resume-street");
  h.hidden(true);
  expect(street.view().paused).toBe(true);
  h.hidden(false);
  h.click("#retry-street");
  expect(street.view().paused).toBe(false);
  h.tick();
  expect(h.$("#speed").textContent).toBe("ON FOOT");
});

test("street HUD picks the right vehicle, weapon, repaint and arrest indicators", async () => {
  const h = page({ readDenied: true });
  await import("../src/streets/main");
  const street = edges.street;
  const view = street.view();
  vi.spyOn(street, "view").mockImplementation(() => view);
  vi.spyOn(street, "update").mockImplementation(() => {});
  const saved = vi.spyOn(street, "save");
  const car = view.cars[0];
  Object.assign(car, { kind: "police", speed: -11, health: 45 });
  Object.assign(view, {
    elapsed: 0.2,
    wanted: 2,
    unseen: 3,
    garageTime: 1.25,
    phase: "fight",
  });
  view.player.vehicle = car.id;
  h.tick();
  expect(h.$("#reserve-label").textContent).toMatch(/bodywork/i);
  expect(h.$("#proximity").textContent).toMatch(/repainting 50%/);
  expect(h.$("#speed").textContent).toBe("40 km/h");
  view.player.vehicle = null;
  Object.assign(view, {
    aiming: true,
    targetEnemy: view.enemies[0].id,
    garageTime: 0,
    bust: 0.7,
    weapon: "pistol",
    reload: 1,
    phase: "tape",
  });
  view.enemies[0].health = 0;
  h.denyWrite();
  saved.mockReturnValueOnce("updated progress");
  h.tick();
  expect(h.$("#weapon").textContent).toMatch(/reloading/i);
  expect(h.$("#proximity").textContent).toMatch(/police close/i);
  expect(h.$("#reticle").classList.contains("street-locked")).toBe(true);
  Object.assign(view, {
    reload: 0,
    wanted: 0,
    unseen: 0,
    phase: "complete",
    targetEnemy: null,
  });
  saved.mockReturnValueOnce("different updated progress");
  h.tick();
  expect(h.$("#weapon").textContent).toMatch(/pistol/i);
});

test("Three view updates a real scene graph and falls back cleanly if its renderer is unavailable", async () => {
  const h = page({ path: "/?view=three" });
  await import("../src/streets/main");
  await vi.dynamicImportSettled();
  h.tick();
  expect(h.$("#street-three")).not.toBeNull();
  expect(edges.draw3d).toHaveBeenCalled();
  expect(edges.canvas).toHaveBeenCalledWith(
    "clearRect",
    0,
    0,
    expect.any(Number),
    expect.any(Number),
  );
  const { createStreetThree } = await import("../src/streets/three-view");
  const three = createStreetThree(h.$("#street-three"));
  const view = edges.street.view();
  three.render(view, 800, 600);
  Object.assign(view, {
    aiming: true,
    phase: "fight",
    targetEnemy: view.enemies[0].id,
    traces: [
      { from: { x: 3, z: 4 }, to: { x: 5, z: 7 }, hostile: false },
      { from: { x: 5, z: 7 }, to: { x: 3, z: 4 }, hostile: true },
    ],
  });
  three.render(view, 800, 600);
  view.player.vehicle = view.cars[0].id;
  view.cars = [];
  view.enemies[0].health = 0;
  view.traces = [];
  view.phase = "tape";
  three.render(view, 800, 600);
  three.dispose();
  expect(edges.dispose3d).toHaveBeenCalledOnce();
});

test("failed WebGL initialization keeps the default canvas renderer running", async () => {
  const h = page({ path: "/?view=three", failWebGL: true });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await import("../src/streets/main");
  await vi.dynamicImportSettled();
  expect(warn).toHaveBeenCalledWith(
    expect.stringMatching(/original view/i),
    expect.any(Error),
  );
  expect(h.$("#street-three")).toBeNull();
  h.tick();
  expect(edges.canvas).toHaveBeenCalledWith("setTransform", 1, 0, 0, 1, 0, 0);
});

test("Street Signal keyboard pause and weapon selector keep the UI state in sync", async () => {
  const h = page();
  await import("../src/streets/main");
  h.click("#start-street");
  h.press("p");
  expect(h.$("#street-pause").classList.contains("street-hidden")).toBe(false);
  expect(h.document.activeElement.id).toBe("resume-street");
  h.press("Escape");
  expect(h.$("#street-pause").classList.contains("street-hidden")).toBe(true);
  h.press("1");
  h.tick();
  expect(h.$("#weapon").textContent).toMatch(/UNARMED/);
  h.press("2");
  h.tick();
  expect(h.$("#weapon").textContent).toMatch(/PISTOL/);
});

test("classic view persists completed progress only once and keeps the brand link in place", async () => {
  const h = page({ path: "/?mode=classic" });
  await import("../src/main");
  const brand = h.$(".brand");
  const event = new h.document.defaultView.MouseEvent("click", {
    bubbles: true,
    cancelable: true,
  });
  expect(brand.dispatchEvent(event)).toBe(false);
  h.click("#play");
  const save = vi
    .spyOn(edges.classic, "save")
    .mockReturnValueOnce("committed checkpoint")
    .mockReturnValue("committed checkpoint");
  const setItem = vi.spyOn(h.document.defaultView.Storage.prototype, "setItem");
  h.tick();
  const stored = setItem.mock.calls.filter(
    ([, value]) => value === "committed checkpoint",
  );
  h.tick();
  expect(save).toHaveBeenCalled();
  expect(stored).toHaveLength(1);
  expect(
    setItem.mock.calls.filter(([, value]) => value === "committed checkpoint"),
  ).toHaveLength(1);
});
