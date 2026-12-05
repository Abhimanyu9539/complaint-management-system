import { test, expect } from '@playwright/test';
import { speedSegments, mapTime, frameDurations, clipRanges, fillBlankFrames } from '../recording/timeline.mjs';

// The recording speeds up model waits; captions, clips and frame timings must follow the
// compressed (output) clock, not the wall clock they were recorded on.
const markers = [
  { t: 2, type: 'clip-start', name: 'intake' },
  { t: 10, type: 'speed-start', factor: 4 }, { t: 30, type: 'speed-end' },
  { t: 35, type: 'clip-end', name: 'intake' },
];
const seg = speedSegments(markers);

test('speed segments pair up', () => expect(seg).toEqual([{ start: 10, end: 30, factor: 4 }]));

test('mapTime compresses only inside segments', () => {
  expect(mapTime(5, seg)).toBe(5);
  expect(mapTime(20, seg)).toBe(12.5);
  expect(mapTime(40, seg)).toBe(25);
});

test('frame durations are in output time', () => {
  expect(frameDurations([{ file: 'a', t: 0 }, { file: 'b', t: 10 }, { file: 'c', t: 20 }], 30, seg).map((f) => f.duration))
    .toEqual([10, 2.5, 2.5]);
});

test('frames too brief to show are dropped without changing the length', () => {
  // A spinner inside a 4× wait: frames 4 ms apart would last 1 ms each in the output.
  const frames = [{ file: 'a', t: 0 }, { file: 'b', t: 10 }, { file: 'c', t: 10.004 }, { file: 'd', t: 10.008 }, { file: 'e', t: 20 }];
  const out = frameDurations(frames, 30, seg);
  expect(out.every((f) => f.duration >= 1 / 60)).toBe(true);
  expect(out.reduce((s, f) => s + f.duration, 0)).toBeCloseTo(mapTime(30, seg), 6);
});

test('clip ranges are in output time', () => {
  expect(clipRanges(markers, seg)).toEqual([{ name: 'intake', start: 2, end: 20 }]);
});

// A blank frame is the white page between two documents; it holds the frame before it instead.
test('blank frames show the frame before them, or the first good one at the start', () => {
  const frames = ['a', 'b', 'c', 'd', 'e', 'f'].map((file, i) => ({ file, t: i }));
  const out = fillBlankFrames(frames, new Set(['a', 'b', 'e']));
  expect(out.map((f) => f.file)).toEqual(['c', 'c', 'c', 'd', 'd', 'f']);
  expect(out.map((f) => f.t)).toEqual([0, 1, 2, 3, 4, 5]);
});

test('a recording with no good frame is left as it is', () => {
  const frames = [{ file: 'a', t: 0 }, { file: 'b', t: 1 }];
  expect(fillBlankFrames(frames, new Set(['a', 'b']))).toEqual(frames);
});
