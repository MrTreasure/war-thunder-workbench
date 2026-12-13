import assert from "node:assert/strict";
import test from "node:test";
import { scheduleHover } from "../src/components/hover-intent.ts";

test("popup opens only after 1.5 seconds of uninterrupted hover", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let opens = 0;
  scheduleHover(() => opens++, new EventTarget());
  context.mock.timers.tick(1499);
  assert.equal(opens, 0);
  context.mock.timers.tick(1);
  assert.equal(opens, 1);
});

test("scrolling or leaving before the delay cancels the popup", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const target = new EventTarget();
  let opens = 0;
  scheduleHover(() => opens++, target);
  context.mock.timers.tick(1000);
  target.dispatchEvent(new Event("scroll"));
  context.mock.timers.tick(1500);
  assert.equal(opens, 0);
  const leave = scheduleHover(() => opens++, target);
  leave();
  context.mock.timers.tick(1500);
  assert.equal(opens, 0);
  scheduleHover(() => opens++, target);
  context.mock.timers.tick(1500);
  assert.equal(opens, 1, "A new deliberate hover can still open the popup");
});
