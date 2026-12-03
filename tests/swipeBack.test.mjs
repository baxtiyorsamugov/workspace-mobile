import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finishesBackSwipe } from '../src/swipeBack.ts';

test('accepts a deliberate rightward swipe and a short, fast flick', () => {
  assert.equal(finishesBackSwipe(90, 8, 150), true);
  assert.equal(finishesBackSwipe(36, -5, 750), true);
});

test('ignores short, vertical, diagonal and leftward movement', () => {
  assert.equal(finishesBackSwipe(18, 2, 800), false);
  assert.equal(finishesBackSwipe(50, 4, 100), false);
  assert.equal(finishesBackSwipe(24, 110, 50), false);
  assert.equal(finishesBackSwipe(75, -48, 700), false);
  assert.equal(finishesBackSwipe(-150, 0, -900), false);
});
