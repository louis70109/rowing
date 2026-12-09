import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StrokeDetector } from '../js/input.js';

// Feed speeds (deg/s) at 60 Hz. Returns the powers that came out.
function feed(det, speeds, t0 = 0) {
  const out = [];
  speeds.forEach((s, i) => {
    const p = det.push(s, t0 + i / 60);
    if (p != null) out.push(p);
  });
  return out;
}

const swing = (peak) => [10, 60, 130, peak * 0.7, peak, peak * 0.85, peak * 0.5, 120, 60, 20, 5];

test('one swing gives one stroke', () => {
  assert.equal(feed(new StrokeDetector(), swing(400)).length, 1);
});

test('a harder swing gives a stronger stroke, within 0.25..1', () => {
  const soft = feed(new StrokeDetector(), swing(150))[0];
  const hard = feed(new StrokeDetector(), swing(800))[0];
  assert.ok(hard > soft);
  assert.ok(soft >= 0.25 && hard <= 1);
});

test('hand noise below the threshold gives no stroke', () => {
  assert.equal(feed(new StrokeDetector(), [20, 60, 90, 100, 80, 40, 10]).length, 0);
});

test('two swings give two strokes', () => {
  const det = new StrokeDetector();
  assert.equal(feed(det, [...swing(300), ...swing(300)]).length, 2);
});

test('the tail of one swing does not count twice', () => {
  const tail = [400, 380, 300, 250, 200, 180, 150, 130, 115, 112, 60, 20];
  assert.equal(feed(new StrokeDetector(), [10, 100, ...tail]).length, 1);
});

test('a swing that never slows still gives a stroke', () => {
  const det = new StrokeDetector();
  const steady = Array.from({ length: 60 }, () => 300);
  assert.ok(feed(det, steady).length >= 1);
});
