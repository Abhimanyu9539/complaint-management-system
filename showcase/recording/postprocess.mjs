// Turns recording/out (frames and timeline.json from record.mjs) into the page's video, the
// workflow clips, their posters, and contact sheets for the privacy review.
//
//   npm run post
import ffmpegPath from 'ffmpeg-static';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { clipRanges, frameDurations, mapTime, speedSegments } from './timeline.mjs';

const HERE = import.meta.dirname;
const OUT = path.join(HERE, 'out');
const ASSETS = path.resolve(HERE, '../site/assets');
const MB = 2 ** 20;
const DEMO_BUDGET = 25 * MB;
const CLIP_BUDGET = 3 * MB;

const ff = (...args) => execFileSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
const size = (f) => fs.statSync(f).size;
const mb = (f) => `${(size(f) / MB).toFixed(2)} MB`;
const posix = (f) => f.replaceAll('\\', '/');

const timeline = JSON.parse(fs.readFileSync(path.join(OUT, 'timeline.json'), 'utf8'));
const segments = speedSegments(timeline.markers);

// The concat demuxer shows each file for its duration; it ignores the last duration
// unless the last file is listed once more.
const frames = frameDurations(timeline.frames, timeline.end, segments);
const list = frames.flatMap((f) => [`file '${posix(path.join(OUT, 'frames', f.file))}'`, `duration ${f.duration.toFixed(4)}`]);
list.push(`file '${posix(path.join(OUT, 'frames', frames.at(-1).file))}'`);
const concat = path.join(OUT, 'concat.txt');
fs.writeFileSync(concat, `${list.join('\n')}\n`);

// ffmpeg holds the repeated last frame for one more frame interval; -t cuts it back.
const length = mapTime(timeline.end, segments);
const demo = path.join(ASSETS, 'demo.mp4');
const encodeDemo = (crf) => ff('-f', 'concat', '-safe', '0', '-i', concat, '-t', length.toFixed(3), '-fps_mode', 'cfr', '-r', '30',
  '-vf', 'scale=1920:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p',
  '-movflags', '+faststart', demo);
encodeDemo(22);
if (size(demo) > DEMO_BUDGET) encodeDemo(25);
console.log(`demo.mp4 ${mb(demo)}, ${length.toFixed(0)} s`);

const posterAt = mapTime(timeline.markers.find((m) => m.type === 'poster')?.t ?? 3, segments);
ff('-ss', posterAt.toFixed(2), '-i', demo, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '4',
  path.join(ASSETS, 'demo-poster.jpg'));

fs.mkdirSync(path.join(ASSETS, 'clips'), { recursive: true });
for (const { name, start, end } of clipRanges(timeline.markers, segments)) {
  const clip = path.join(ASSETS, 'clips', `${name}.mp4`);
  const encodeClip = (crf) => ff('-ss', start.toFixed(2), '-to', end.toFixed(2), '-i', demo, '-an',
    '-vf', 'scale=1280:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', clip);
  encodeClip(28);
  if (size(clip) > CLIP_BUDGET) encodeClip(32);
  ff('-i', clip, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '6', path.join(ASSETS, 'clips', `${name}.jpg`));
  console.log(`clips/${name}.mp4 ${mb(clip)}, ${(end - start).toFixed(0)} s`);
}

// One sheet per 72 s of video: a frame every 2 s, 36 to a sheet.
for (const f of fs.readdirSync(OUT).filter((n) => n.startsWith('contact-'))) fs.rmSync(path.join(OUT, f));
ff('-i', demo, '-vf', 'fps=1/2,scale=480:-2,tile=6x6', path.join(OUT, 'contact-%02d.jpg'));
console.log(`Contact sheets in ${OUT}: check every frame for real names, addresses and keys.`);
