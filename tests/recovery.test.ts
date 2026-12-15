import { expect, it } from "vitest";
import { Game } from "../src/game";
import { SAFE } from "../src/city";
import { StreetGame } from "../src/streets/game";
import {
  BOUNDS,
  CONTACT,
  HOME,
  blocked,
  cameraFraction,
} from "../src/streets/world";

it("classic vehicle recovery preserves job prizes and requires a retry for interrupted jobs", () => {
  const game = new Game(
    JSON.stringify({ version: 1, completed: 1, money: 450 }),
  );
  game.command("interact");
  const car = {
    ...game.view().cars.find((c) => c.id === "sunbird")!,
    x: 180,
    y: 1000,
    health: 0,
    speed: 60,
  };
  Object.assign(game, {
    player: { x: car.x, y: car.y, angle: 0, vehicle: car.id },
    cars: [car],
  });
  game.update(1 / 60, { up: true });
  expect(game.view().cars[0].speed).toBe(0);
  expect(game.view().message).toMatch(/Vehicle disabled/);
  game.command("recover");
  expect(game.view().failed).toBe(true);
  game.command("interact");
  expect(game.view().message).toMatch(/Use Retry/);
  game.command("retry");
  expect(game.view().active).toBe(true);
  expect(game.view().failed).toBe(false);
  expect(game.view().money).toBe(450);
});

it("classic cargo handoff waits for the car to stop and for the correct vehicle", () => {
  const game = new Game(
    JSON.stringify({ version: 1, completed: 1, money: 450 }),
  );
  game.command("interact");
  let car = {
    ...game.view().cars.find((c) => c.id === "sunbird")!,
    ...SAFE,
    speed: 60,
  };
  Object.assign(game, {
    stage: 1,
    player: { ...SAFE, angle: 0, vehicle: car.id },
    cars: [car],
  });
  game.command("interact");
  expect(game.view().stage).toBe(1);
  expect(game.view().money).toBe(450);
  car.speed = 0;
  game.command("interact");
  expect(game.view().completed).toBe(2);
  expect(game.view().money).toBe(1150);

  Object.assign(game, {
    player: { x: 1550, y: 1140, angle: 0, vehicle: null },
  });
  game.command("interact");
  expect(game.view().message).toMatch(/Move closer/);
  car = { ...car, id: "sunbird", x: 1550, y: 1140 };
  const ring = Array.from({ length: 16 }, (_, i) => ({
    ...car,
    id: "car" + i,
    x: car.x + 38 * Math.cos((i * Math.PI) / 8),
    y: car.y + 38 * Math.sin((i * Math.PI) / 8),
  }));
  Object.assign(game, {
    player: { x: car.x, y: car.y, angle: 0, vehicle: car.id },
    cars: [car, ...ring],
  });
  game.command("interact");
  expect(game.view().message).toMatch(/No safe exit/);
});

it("street driving reports a blocked exit and recovers a disabled car without spending saved rewards", () => {
  const game = new StreetGame(
    JSON.stringify({ version: 1, completed: true, money: 950 }),
  );
  game.command("start");
  const car = { ...game.view().cars[0], ...HOME, speed: 4 };
  const player = { ...HOME, y: 0, yaw: 0, vehicle: car.id };
  Object.assign(game, { player, cars: [car] });
  game.command("interact");
  expect(game.view().message).toMatch(/Slow down before getting out/);
  car.speed = 0;
  const ring = Array.from({ length: 4 }, (_, i) => ({
    ...car,
    id: "fixture" + i,
    x: car.x + 2.8 * Math.sin(car.yaw + (i * Math.PI) / 2),
    z: car.z + 2.8 * Math.cos(car.yaw + (i * Math.PI) / 2),
  }));
  Object.assign(game, { cars: [car, ...ring] });
  game.command("interact");
  expect(game.view().message).toMatch(/Door blocked/);
  car.health = 0;
  game.update(1 / 60, {});
  expect(game.view().phase).toBe("failed");
  expect(game.view().message).toMatch(/WRECKED/);
  game.command("interact");
  expect(game.view().phase).toBe("failed");
  game.command("retry");
  expect(game.view().money).toBe(950);
  expect(game.view().phase).toBe("contact");
});

it("a replay of the finished tape delivery cannot pay a second reward", () => {
  const game = new StreetGame(
    JSON.stringify({ version: 1, completed: true, money: 950 }),
  );
  game.command("start");
  game.command("retry");
  game.command("pause");
  game.command("retry");
  expect(game.view().paused).toBe(true);
  game.command("pause");
  Object.assign(game, {
    phase: "return",
    player: { ...HOME, y: 0, yaw: 0, vehicle: null },
  });
  game.command("interact");
  expect(game.view().phase).toBe("complete");
  expect(game.view().money).toBe(950);
  expect(game.view().message).toMatch(/original reward is already saved/);
});

it("the camera and walking boundary keep the far edges of the city in range", () => {
  expect(blocked(BOUNDS.left - 2, CONTACT.z)).toBe(true);
  expect(blocked(BOUNDS.right + 2, CONTACT.z)).toBe(true);
  expect(blocked(0, BOUNDS.bottom - 2)).toBe(true);
  expect(blocked(0, BOUNDS.top + 2)).toBe(true);
  expect(
    cameraFraction(
      { x: BOUNDS.left + 2, z: 0, y: 20 },
      { x: BOUNDS.left - 18, z: 0, y: 20 },
    ),
  ).toBeLessThan(0.3);
});

it("street HUD returns to fresh controls after a depleted-health failure", () => {
  const game = new StreetGame();
  game.command("start");
  Object.assign(game, { health: 0 });
  game.update(1 / 60, {});
  expect(game.view().phase).toBe("failed");
  expect(game.view().message).toMatch(/WASTED/);
  game.command("retry");
  expect(game.view().phase).toBe("contact");
  expect(game.view().health).toBe(100);
});

it("equipment selection and retry do not change saved rewards", () => {
  const game = new StreetGame(
    JSON.stringify({ version: 1, completed: true, money: 950 }),
  );
  game.command("start");
  const saved = game.save();
  game.command("pistol");
  game.command("fists");
  expect(game.view().weapon).toBe("fists");
  game.command("retry");
  expect(game.view().weapon).toBe("pistol");
  expect(game.save()).toBe(saved);
});

it("each driving mode chooses the nearest eligible parked car", () => {
  const street = new StreetGame();
  street.command("start");
  const starter = street.view().cars[0];
  const near = { ...starter, id: "near", x: HOME.x + 1, z: HOME.z, speed: 0 };
  const far = { ...starter, id: "far", x: HOME.x + 3, z: HOME.z, speed: 0 };
  Object.assign(street, { cars: [far, near] });
  street.command("interact");
  expect(street.view().player.vehicle).toBe("near");
  const classic = new Game();
  const c = classic.view().cars[0];
  const point = { x: 590, y: 1140 };
  Object.assign(classic, {
    player: { ...point, angle: 0, vehicle: null },
    cars: [
      { ...c, id: "far", x: point.x + 40, y: point.y },
      { ...c, id: "near", x: point.x + 5, y: point.y },
    ],
  });
  classic.command("interact");
  expect(classic.view().player.vehicle).toBe("near");
});

it("a Street Signal jump lands and restores ordinary movement", () => {
  const street = new StreetGame();
  street.command("start");
  street.command("jump");
  for (let i = 0; i < 18; i++) street.update(1 / 60, {});
  expect(street.view().player.y).toBeGreaterThan(0.4);
  for (let i = 0; i < 60; i++) street.update(1 / 60, {});
  expect(street.view().player.y).toBe(0);
  street.update(1 / 60, { aim: true, side: 1 });
  expect(street.view().player.yaw).toBeCloseTo(street.view().cameraYaw);
});
