// Generates original demo footage, music and thumbnails for Resolve Studio.
// All images are procedural SVG artwork rendered with sharp. All audio is synthesized here.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import ffmpegPath from 'ffmpeg-static';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.join(root, 'data');
const mediaDir = path.join(data, 'media');
const thumbDir = path.join(data, 'thumbs');
for (const d of [data, mediaDir, thumbDir, path.join(data, 'exports'), path.join(data, 'proxies'), path.join(data, 'tmp')]) fs.mkdirSync(d, { recursive: true });
const FORCE = process.argv.includes('--force');

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function ridge(seed, base, amp, color, opacity = 1) {
  const r = rng(seed); const pts = [];
  const n = 14; const phases = Array.from({ length: 4 }, () => r() * Math.PI * 2);
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * 1280;
    const y = base - amp * (0.45 * Math.sin(i * 0.82 + phases[0]) + 0.3 * Math.sin(i * 1.91 + phases[1]) + 0.18 * Math.sin(i * 3.7 + phases[2]) + 0.12 * Math.sin(i * 6.9 + phases[3]));
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `<polygon points="0,720 ${pts.join(' ')} 1280,720" fill="${color}" opacity="${opacity}"/>`;
}
function stars(seed, count, maxY) {
  const r = rng(seed); let s = '';
  for (let i = 0; i < count; i++) { const x = r() * 1280, y = r() * maxY, rad = r() * 1.3 + 0.2, o = r() * 0.7 + 0.15; s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad.toFixed(2)}" fill="#fff" opacity="${o.toFixed(2)}"/>`; }
  return s;
}
function pine(x, base, h, color) {
  const w = h * 0.34;
  return `<polygon points="${x},${base - h} ${x - w},${base - h * 0.38} ${x - w * 0.45},${base - h * 0.42} ${x - w * 0.95},${base} ${x + w * 0.95},${base} ${x + w * 0.45},${base - h * 0.42} ${x + w},${base - h * 0.38}" fill="${color}"/>`;
}
const grain = `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><filter id="blur30" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="30"/></filter><filter id="blur12" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="12"/></filter><filter id="blur5" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter>`;

const scenes = [
  {
    key: 'ridge', file: 'A001_C003_ridge_first_light.mp4', title: 'Ridge at First Light', dur: 6.5, durFrames: 156, panX: 0.4, panY: -0.2, root: 110, chord: [110, 164.81, 220, 277.18],
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${grain}
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#06111f"/><stop offset="0.38" stop-color="#173851"/><stop offset="0.66" stop-color="#8a4d47"/><stop offset="0.82" stop-color="#e89a58"/><stop offset="1" stop-color="#f6c17d"/></linearGradient>
      <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff7dc"/><stop offset="0.35" stop-color="#ffd38c"/><stop offset="1" stop-color="#ff9b4a" stop-opacity="0"/></radialGradient>
      <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a6f84"/><stop offset="1" stop-color="#1b3548"/></linearGradient>
      <linearGradient id="m2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27546a"/><stop offset="1" stop-color="#0d2233"/></linearGradient>
      <linearGradient id="m3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#143245"/><stop offset="1" stop-color="#06121d"/></linearGradient>
      <linearGradient id="fg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1822"/><stop offset="1" stop-color="#03070c"/></linearGradient>
      <linearGradient id="fog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd9a0" stop-opacity="0"/><stop offset="0.5" stop-color="#ffd9a0" stop-opacity="0.32"/><stop offset="1" stop-color="#ffd9a0" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#sky)"/>${stars(4, 90, 260)}
    <circle cx="885" cy="430" r="300" fill="url(#sun)" opacity="0.85"/><circle cx="885" cy="430" r="62" fill="#fff1cc"/>
    <ellipse cx="760" cy="330" rx="350" ry="22" fill="#ffb06b" opacity="0.20" filter="url(#blur12)"/>
    <ellipse cx="430" cy="410" rx="280" ry="16" fill="#ffe1b0" opacity="0.18" filter="url(#blur12)"/>
    ${ridge(11, 505, 190, 'url(#m1)')}${ridge(17, 548, 170, 'url(#m2)')}
    <rect x="0" y="430" width="1280" height="150" fill="url(#fog)"/>
    ${ridge(23, 592, 110, 'url(#m3)')}
    <rect x="0" y="520" width="1280" height="130" fill="url(#fog)" opacity="0.8"/>
    <path d="M0 720 L0 572 C120 558 210 578 330 590 C430 600 520 612 610 650 C660 672 700 700 720 720 Z" fill="url(#fg)"/>
    <path d="M0 720 L0 610 C150 600 280 625 410 655 C520 680 560 700 590 720 Z" fill="#050c12"/>
    <g transform="translate(300 552)"><circle cx="0" cy="-49" r="8" fill="#071018"/><path d="M-7 -40 L8 -40 L11 -13 L5 -13 L5 6 L0 6 L-1 -10 L-4 6 L-9 6 L-7 -13 Z" fill="#071018"/><path d="M8 -38 L20 -26 L25 -12" stroke="#071018" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="20" y="-16" width="8" height="18" rx="2" fill="#071018"/></g>
    <path d="M300 574 C330 600 380 640 430 676" stroke="#0a161f" stroke-width="3" fill="none" opacity="0.6"/>
    <g fill="none" stroke="#0c1720" stroke-width="2.2" opacity="0.8"><path d="M980 250 q7 -7 14 0 q7 -7 14 0"/><path d="M1020 275 q5 -5 10 0 q5 -5 10 0"/><path d="M944 286 q4 -4 8 0 q4 -4 8 0"/></g>
    <rect width="1280" height="720" filter="url(#grain)" opacity="0.07"/>
    <rect width="1280" height="720" fill="url(#sun)" opacity="0.08" style="mix-blend-mode:screen"/></svg>`
  },
  {
    key: 'neon', file: 'A002_C011_rain_meridian.mp4', title: 'Rain on Meridian St', dur: 5.5, durFrames: 132, panX: -0.35, panY: 0.1, root: 82.41, chord: [82.41, 123.47, 185, 246.94],
    svg: (() => {
      const r = rng(77); let b = ''; let rain = '';
      for (let i = 0; i < 24; i++) { const x = (i * 57 + r() * 30) % 1280; const w = 48 + r() * 70; const top = 70 + r() * 300; b += `<rect x="${x}" y="${top}" width="${w}" height="${560 - top}" fill="${['#0b1020', '#10152a', '#0c1224', '#141a30'][i % 4]}"/>`; for (let j = 0; j < 9; j++) { const wy = top + 18 + j * 26; if (wy > 500) break; const cols = Math.floor(w / 15); for (let k = 0; k < cols; k++) { if (r() > 0.55) b += `<rect x="${x + 7 + k * 14}" y="${wy}" width="5" height="9" fill="${r() > 0.45 ? '#ffc66b' : '#6ad9ff'}" opacity="${(0.25 + r() * 0.65).toFixed(2)}"/>`; } } }
      for (let i = 0; i < 120; i++) { const x = r() * 1280, y = r() * 560; rain += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - 9).toFixed(0)}" y2="${(y + 26).toFixed(0)}" stroke="#bfe4ff" stroke-width="1" opacity="${(0.08 + r() * 0.18).toFixed(2)}"/>`; }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${grain}
        <linearGradient id="nsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050713"/><stop offset="0.5" stop-color="#17102e"/><stop offset="1" stop-color="#2b1740"/></linearGradient>
        <linearGradient id="street" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a0d1a"/><stop offset="1" stop-color="#03040a"/></linearGradient>
        <linearGradient id="mag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4fd8"/><stop offset="1" stop-color="#8b2cff"/></linearGradient>
        <linearGradient id="cyan" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#58f0ff"/><stop offset="1" stop-color="#1887ff"/></linearGradient>
        <radialGradient id="pinkGlow"><stop offset="0" stop-color="#ff4fd8" stop-opacity="0.65"/><stop offset="1" stop-color="#ff4fd8" stop-opacity="0"/></radialGradient>
        <radialGradient id="cyanGlow"><stop offset="0" stop-color="#42e6ff" stop-opacity="0.6"/><stop offset="1" stop-color="#42e6ff" stop-opacity="0"/></radialGradient>
        <radialGradient id="amberGlow"><stop offset="0" stop-color="#ffaf52" stop-opacity="0.6"/><stop offset="1" stop-color="#ffaf52" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#nsky)"/>
      ${b}
      <ellipse cx="250" cy="250" rx="260" ry="210" fill="url(#pinkGlow)"/><ellipse cx="960" cy="280" rx="300" ry="220" fill="url(#cyanGlow)"/><ellipse cx="640" cy="180" rx="210" ry="160" fill="url(#amberGlow)"/>
      <g filter="url(#blur5)"><rect x="196" y="190" width="22" height="170" rx="8" fill="url(#mag)"/><rect x="888" y="160" width="24" height="210" rx="8" fill="url(#cyan)"/><rect x="486" y="130" width="58" height="110" rx="6" fill="none" stroke="#ffb45c" stroke-width="4"/><rect x="1080" y="210" width="18" height="150" rx="7" fill="url(#mag)"/></g>
      <rect x="192" y="186" width="30" height="180" rx="8" fill="url(#mag)"/><rect x="884" y="156" width="32" height="220" rx="8" fill="url(#cyan)"/><rect x="486" y="126" width="66" height="118" rx="8" fill="#1b1224" stroke="#ffb45c" stroke-width="5"/><rect x="502" y="142" width="34" height="10" fill="#ffb45c"/><rect x="502" y="164" width="34" height="10" fill="#ffb45c" opacity="0.7"/><rect x="502" y="186" width="34" height="10" fill="#ffb45c" opacity="0.4"/>
      <rect x="0" y="500" width="1280" height="220" fill="url(#street)"/>
      <ellipse cx="250" cy="580" rx="140" ry="24" fill="#ff4fd8" opacity="0.35" filter="url(#blur12)"/><ellipse cx="900" cy="560" rx="170" ry="22" fill="#42e6ff" opacity="0.35" filter="url(#blur12)"/><ellipse cx="640" cy="610" rx="200" ry="18" fill="#ffb45c" opacity="0.26" filter="url(#blur12)"/>
      <g opacity="0.5"><rect x="190" y="524" width="34" height="100" fill="#ff4fd8" opacity="0.18" filter="url(#blur12)"/><rect x="880" y="520" width="42" height="140" fill="#42e6ff" opacity="0.16" filter="url(#blur12)"/></g>
      <ellipse cx="640" cy="512" rx="480" ry="10" fill="#8f7cff" opacity="0.16" filter="url(#blur5)"/>
      ${rain}
      <g transform="translate(620 430)"><path d="M-84 16 C-72 -42 72 -42 84 16 Z" fill="#070912" stroke="#4d5878" stroke-width="2"/><path d="M0 -34 L0 64" stroke="#222a44" stroke-width="3"/><circle cx="0" cy="70" r="8" fill="#0a0d18"/><path d="M-10 78 L10 78 L6 130 L18 178 L8 178 L0 134 L-8 178 L-18 178 L-6 130 Z" fill="#070912"/></g>
      <ellipse cx="620" cy="608" rx="86" ry="10" fill="#000" opacity="0.6" filter="url(#blur5)"/>
      <rect width="1280" height="720" filter="url(#grain)" opacity="0.08"/>
      <rect width="1280" height="720" fill="#2a1550" opacity="0.08" style="mix-blend-mode:screen"/></svg>`;
    })()
  },
  {
    key: 'ocean', file: 'A003_C002_tide_basalt.mp4', title: 'Tide Against Basalt', dur: 5.5, durFrames: 132, panX: 0.25, panY: 0.3, root: 98, chord: [98, 146.83, 196, 293.66],
    svg: (() => {
      const r = rng(303); let spray = ''; for (let i = 0; i < 80; i++) { spray += `<circle cx="${(700 + (r() - 0.5) * 330).toFixed(0)}" cy="${(500 + (r() - 0.5) * 150).toFixed(0)}" r="${(r() * 4 + 1).toFixed(1)}" fill="#fff6e6" opacity="${(0.2 + r() * 0.55).toFixed(2)}"/>`; }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${grain}
        <linearGradient id="osky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b3346"/><stop offset="0.5" stop-color="#3a7c88"/><stop offset="0.8" stop-color="#e9b27a"/><stop offset="1" stop-color="#f9d7a1"/></linearGradient>
        <radialGradient id="osun"><stop offset="0" stop-color="#fff4d6"/><stop offset="0.3" stop-color="#ffd38c"/><stop offset="1" stop-color="#ff9f5a" stop-opacity="0"/></radialGradient>
        <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d7e88"/><stop offset="0.45" stop-color="#135164"/><stop offset="1" stop-color="#062230"/></linearGradient>
        <linearGradient id="wave" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#77c3c4"/><stop offset="0.45" stop-color="#1f7382"/><stop offset="1" stop-color="#0a3a4c"/></linearGradient>
        <linearGradient id="rock" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a2329"/><stop offset="1" stop-color="#05090c"/></linearGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#osky)"/>
      <circle cx="960" cy="356" r="280" fill="url(#osun)" opacity="0.8"/><circle cx="960" cy="356" r="58" fill="#fff2d0"/>
      <ellipse cx="700" cy="250" rx="300" ry="24" fill="#ffe4be" opacity="0.24" filter="url(#blur12)"/><ellipse cx="1030" cy="290" rx="200" ry="16" fill="#ffd5a0" opacity="0.3" filter="url(#blur12)"/>
      <rect x="0" y="408" width="1280" height="312" fill="url(#sea)"/>
      <path d="M820 408 L1100 408" stroke="#fff0c9" stroke-width="16" opacity="0.25" filter="url(#blur5)"/>
      <g fill="none" stroke="#bfe8e2" opacity="0.35"><path d="M80 452 q60 -8 120 0" stroke-width="3"/><path d="M300 470 q70 -8 140 0" stroke-width="2"/><path d="M930 446 q60 -6 120 0" stroke-width="2"/><path d="M160 500 q90 -10 180 0" stroke-width="2"/><path d="M1000 486 q70 -6 140 0" stroke-width="3"/></g>
      <path d="M0 574 C130 522 240 556 350 540 C450 526 500 492 590 504 C690 518 730 560 840 556 C960 552 1060 526 1280 548 L1280 720 L0 720 Z" fill="url(#wave)"/>
      <path d="M420 548 C500 488 620 480 694 528 C630 514 552 528 510 566 Z" fill="#d9f1e8" opacity="0.8"/>
      <path d="M690 534 C770 498 850 492 930 542 C860 522 790 528 744 560 Z" fill="#e9f6ef" opacity="0.7"/>
      <path d="M0 620 C120 566 230 592 330 602 C450 614 520 566 640 586 C760 604 850 590 960 592 C1090 596 1180 580 1280 604 L1280 720 L0 720 Z" fill="#0a3445"/>
      <path d="M60 640 C170 612 270 616 372 642 C280 632 190 640 110 664 Z" fill="#cdebe4" opacity="0.65"/>
      <path d="M700 640 C810 612 910 612 1010 638 C910 626 820 640 748 668 Z" fill="#cdebe4" opacity="0.6"/>
      <path d="M760 720 L820 620 C860 580 900 610 930 540 C960 600 1010 590 1040 550 C1090 620 1160 640 1230 720 Z" fill="url(#rock)"/>
      <path d="M0 720 L0 650 C90 626 180 652 250 674 C320 696 410 686 470 720 Z" fill="url(#rock)"/>
      <path d="M880 720 L900 620 C940 628 980 590 1010 566 C1040 616 1080 638 1120 720 Z" fill="#070c10"/>
      <path d="M930 544 C950 590 1000 600 1040 560 C1010 620 960 600 920 620 Z" fill="#f3fbf6" opacity="0.72"/>
      ${spray}
      <g fill="none" stroke="#0b2635" stroke-width="2.4" opacity="0.75"><path d="M250 250 q8 -8 16 0 q8 -8 16 0"/><path d="M300 278 q6 -6 12 0 q6 -6 12 0"/><path d="M190 292 q5 -5 10 0 q5 -5 10 0"/></g>
      <rect width="1280" height="720" filter="url(#grain)" opacity="0.07"/></svg>`;
    })()
  },
  {
    key: 'camera', file: 'B001_C007_the_operator.mp4', title: 'The Operator', dur: 4.5, durFrames: 108, panX: -0.2, panY: -0.25, root: 92.5, chord: [92.5, 138.59, 185, 233.08],
    svg: (() => {
      const r = rng(404); let dust = ''; for (let i = 0; i < 60; i++) dust += `<circle cx="${(r() * 1280).toFixed(0)}" cy="${(r() * 560).toFixed(0)}" r="${(r() * 3.5 + 0.5).toFixed(1)}" fill="#ffe2ad" opacity="${(0.1 + r() * 0.5).toFixed(2)}"/>`;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${grain}
        <linearGradient id="csky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1420"/><stop offset="0.35" stop-color="#7d3129"/><stop offset="0.68" stop-color="#d86a33"/><stop offset="1" stop-color="#f8c47b"/></linearGradient>
        <radialGradient id="csun"><stop offset="0" stop-color="#fff0c2"/><stop offset="0.35" stop-color="#ffc066"/><stop offset="1" stop-color="#ff8a3d" stop-opacity="0"/></radialGradient>
        <linearGradient id="dune1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9c4a2c"/><stop offset="1" stop-color="#3a1817"/></linearGradient>
        <linearGradient id="dune2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a241d"/><stop offset="1" stop-color="#15090b"/></linearGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#csky)"/>
      <circle cx="770" cy="380" r="360" fill="url(#csun)" opacity="0.88"/><circle cx="770" cy="380" r="96" fill="#ffe6ad"/>
      <ellipse cx="480" cy="230" rx="340" ry="20" fill="#ffbd7d" opacity="0.28" filter="url(#blur12)"/>
      <path d="M0 520 C200 430 420 470 640 488 C850 506 1030 438 1280 470 L1280 720 L0 720 Z" fill="url(#dune1)"/>
      <path d="M0 600 C230 520 420 570 650 588 C880 606 1060 552 1280 560 L1280 720 L0 720 Z" fill="url(#dune2)"/>
      <g transform="translate(690 300)">
        <g transform="translate(0 120)"><path d="M-6 0 L-88 196 M6 0 L88 196 M0 0 L0 200 M-100 196 L100 196 M-18 -6 L18 -6" stroke="#160c0d" stroke-width="11" stroke-linecap="round" fill="none"/><path d="M-52 108 L52 108" stroke="#160c0d" stroke-width="7"/></g>
        <rect x="-74" y="8" width="148" height="104" rx="12" fill="#150c0e"/><rect x="-52" y="22" width="70" height="76" rx="5" fill="#221316" stroke="#4a2a22" stroke-width="2"/>
        <circle cx="58" cy="28" r="26" fill="#0c0709" stroke="#3b201c" stroke-width="3"/><circle cx="58" cy="28" r="15" fill="#1e1a25" stroke="#ff9f58" stroke-width="3" opacity="0.85"/><circle cx="58" cy="28" r="6" fill="#0a070c"/>
        <path d="M-150 -14 L-22 -38 L-22 76 L-150 58 Z" fill="#10090b"/><path d="M-122 -18 L-40 -34 L-40 68 L-122 55 Z" fill="#1c1020" stroke="#472921" stroke-width="2"/>
        <rect x="-200" y="-8" width="58" height="62" rx="8" fill="#120a0c"/><rect x="-70" y="112" width="140" height="14" rx="7" fill="#120a0c"/>
        <rect x="-30" y="-34" width="46" height="20" rx="6" fill="#1b0f11"/><rect x="98" y="42" width="36" height="8" rx="4" fill="#1b0f11"/><path d="M-152 66 L-90 152" stroke="#120a0c" stroke-width="8" stroke-linecap="round"/>
      </g>
      ${dust}
      <rect width="1280" height="720" fill="url(#csun)" opacity="0.12" style="mix-blend-mode:screen"/>
      <rect width="1280" height="720" filter="url(#grain)" opacity="0.09"/></svg>`;
    })()
  },
  {
    key: 'desert', file: 'A004_C019_last_road_out.mp4', title: 'Last Road Out', dur: 5.5, durFrames: 132, panX: 0.15, panY: -0.3, root: 73.42, chord: [73.42, 110, 146.83, 220],
    svg: (() => {
      const r = rng(505); let dash = ''; for (let i = 0; i < 8; i++) { const t = i / 8; const y = 470 + Math.pow(t, 1.8) * 260; const h = 6 + t * 30; dash += `<rect x="${638 - t * 11}" y="${y}" width="${5 + t * 11}" height="${h}" fill="#f6dfa1" opacity="${0.55 + t * 0.35}"/>`; }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${grain}
        <linearGradient id="dsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1030"/><stop offset="0.36" stop-color="#3b2758"/><stop offset="0.62" stop-color="#a8475c"/><stop offset="0.8" stop-color="#ef8a55"/><stop offset="1" stop-color="#ffce86"/></linearGradient>
        <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c2238"/><stop offset="0.5" stop-color="#17101f"/><stop offset="1" stop-color="#07060d"/></linearGradient>
        <linearGradient id="road" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#211b2e"/><stop offset="1" stop-color="#090912"/></linearGradient>
        <radialGradient id="redglow"><stop offset="0" stop-color="#ff3b3b" stop-opacity="0.85"/><stop offset="1" stop-color="#ff3b3b" stop-opacity="0"/></radialGradient>
        <radialGradient id="dsun"><stop offset="0" stop-color="#ffd9a3" stop-opacity="0.8"/><stop offset="1" stop-color="#ff8d57" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#dsky)"/>${stars(51, 110, 250)}
      <ellipse cx="640" cy="490" rx="520" ry="120" fill="url(#dsun)"/>
      <path d="M0 486 L150 466 L260 478 L338 452 L420 460 L430 500 L0 510 Z" fill="#2c1a35"/><path d="M880 492 L960 452 L1030 470 L1120 440 L1280 470 L1280 512 L880 512 Z" fill="#2b1832"/>
      <path d="M520 500 L548 452 L610 452 L628 480 L664 482 L690 508 Z" fill="#3e2140" opacity="0.85"/>
      <rect x="0" y="498" width="1280" height="222" fill="url(#ground)"/>
      <path d="M628 498 L652 498 L1110 720 L150 720 Z" fill="url(#road)"/>
      <path d="M628 498 L150 720 M652 498 L1110 720" stroke="#e49b63" stroke-width="2" opacity="0.35"/>
      ${dash}
      <g transform="translate(640 548)"><ellipse cx="0" cy="60" rx="108" ry="20" fill="#000" opacity="0.55" filter="url(#blur5)"/><path d="M-74 52 C-84 22 -58 2 -38 -2 L-30 -30 C-24 -44 24 -44 30 -30 L38 -2 C58 2 84 22 74 52 Z" fill="#080810"/><rect x="-52" y="14" width="104" height="22" rx="8" fill="#1a1c2c"/><rect x="-56" y="-2" width="112" height="8" rx="4" fill="#0d0e18"/><rect x="-70" y="40" width="22" height="12" rx="3" fill="#ff3d3d"/><rect x="48" y="40" width="22" height="12" rx="3" fill="#ff3d3d"/><circle cx="-59" cy="46" r="42" fill="url(#redglow)"/><circle cx="59" cy="46" r="42" fill="url(#redglow)"/></g>
      <g stroke="#1b1424" fill="none" opacity="0.9"><path d="M230 610 L230 476 M206 492 L254 492 M212 512 L248 512" stroke-width="6"/><path d="M1050 604 L1050 472 M1028 488 L1072 488 M1034 506 L1066 506" stroke-width="5"/></g>
      <rect x="0" y="490" width="1280" height="30" fill="#ffb26e" opacity="0.20" filter="url(#blur12)"/>
      <rect width="1280" height="720" filter="url(#grain)" opacity="0.09"/></svg>`;
    })()
  },
  {
    key: 'forest', file: 'A005_C004_forest_from_above.mp4', title: 'Forest From Above', dur: 6.0, durFrames: 144, panX: 0.3, panY: 0.35, root: 65.41, chord: [65.41, 98, 130.81, 196],
    svg: (() => {
      const r = rng(606); let trees = ''; let fog = '';
      const rows = [[230, 28, 100, 150, '#143a3d', 0.95], [300, 36, 100, 150, '#0e2f33', 0.9], [390, 48, 130, 190, '#0a2529', 0.96], [500, 62, 150, 230, '#071b1f', 0.98], [620, 80, 170, 260, '#041216', 1]];
      rows.forEach(([base, step, hmin, hmax, col, op], idx) => { for (let x = -40; x < 1330; x += step) { const h = hmin + r() * (hmax - hmin); trees += pine(x + r() * 26, base + r() * 20, h, col); } if (idx < 3) fog += `<rect x="0" y="${base - 40}" width="1280" height="80" fill="url(#ffog)" opacity="${0.55 - idx * 0.1}"/>`; });
      return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs>${grain}
        <linearGradient id="fsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b2b34"/><stop offset="0.45" stop-color="#2d6462"/><stop offset="0.75" stop-color="#8fc1ad"/><stop offset="1" stop-color="#d9e8cf"/></linearGradient>
        <linearGradient id="ffog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9efe2" stop-opacity="0"/><stop offset="0.5" stop-color="#d9efe2" stop-opacity="0.55"/><stop offset="1" stop-color="#d9efe2" stop-opacity="0"/></linearGradient>
        <linearGradient id="river" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d7f2e8"/><stop offset="0.4" stop-color="#72b8b8"/><stop offset="1" stop-color="#2b6f7c"/></linearGradient>
        <radialGradient id="fsun"><stop offset="0" stop-color="#fff5d8" stop-opacity="0.85"/><stop offset="1" stop-color="#ffe1a5" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="1280" height="720" fill="url(#fsky)"/>
      <circle cx="1010" cy="120" r="240" fill="url(#fsun)"/>
      <g opacity="0.16" fill="#fff6d8"><polygon points="990,130 300,560 430,600"/><polygon points="1010,130 660,620 800,650"/><polygon points="1030,130 1000,680 1120,650"/></g>
      ${rows.slice(0, 1).map(([base, step, hmin, hmax, col]) => '').join('')}
      ${(() => { let s = ''; for (let x = -40; x < 1330; x += 30) { const r2 = rng(x * 7 + 9); s += pine(x, 250 + r2() * 25, 100 + r2() * 90, '#184448'); } return s; })()}
      <rect x="0" y="200" width="1280" height="120" fill="url(#ffog)" opacity="0.55"/>
      <path d="M-20 320 C200 330 260 410 410 420 C560 430 590 510 720 540 C850 570 900 650 980 740 L830 740 C780 650 730 610 620 588 C490 562 460 486 330 466 C200 446 130 380 -20 366 Z" fill="url(#river)"/>
      <path d="M-20 336 C200 344 260 424 410 434 C560 444 590 524 714 556" stroke="#effbf4" stroke-width="5" fill="none" opacity="0.55"/>
      <rect x="0" y="300" width="1280" height="150" fill="url(#ffog)" opacity="0.5"/>
      ${(() => { let s = ''; const rr = rng(717); for (let x = -40; x < 1330; x += 44) { s += pine(x + rr() * 24, 420 + rr() * 24, 130 + rr() * 110, '#0c2e32'); } return s; })()}
      <rect x="0" y="410" width="1280" height="130" fill="url(#ffog)" opacity="0.35"/>
      ${(() => { let s = ''; const rr = rng(818); for (let x = -40; x < 1330; x += 58) { s += pine(x + rr() * 30, 580 + rr() * 30, 160 + rr() * 150, '#071e22'); } return s; })()}
      ${fog}
      <g fill="none" stroke="#f4fff8" stroke-width="2" opacity="0.5"><path d="M520 200 q6 -6 12 0 q6 -6 12 0"/><path d="M570 226 q5 -5 10 0 q5 -5 10 0"/></g>
      <rect width="1280" height="720" filter="url(#grain)" opacity="0.07"/></svg>`;
    })()
  }
];

// Synthesize WAV audio.
function writeWav(file, duration, fn, sampleRate = 44100, channels = 2) {
  const n = Math.floor(duration * sampleRate); const buf = Buffer.alloc(44 + n * channels * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * channels * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(channels, 22); buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * channels * 2, 28); buf.writeUInt16LE(channels * 2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * channels * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / sampleRate; for (let c = 0; c < channels; c++) { const v = Math.max(-1, Math.min(1, fn(t, c, i))); buf.writeInt16LE(Math.round(v * 32767), 44 + (i * channels + c) * 2); } }
  fs.writeFileSync(file, buf);
}
function clipAudioFn(chord, root) {
  const det = [1, 1.003, 0.997, 1.005];
  return (t, c) => {
    const fade = Math.min(1, t / 0.8) * Math.min(1, (6.4 - t) / 1.2);
    let v = 0; chord.forEach((f, i) => { const amp = i === 0 ? 0.16 : 0.075; v += amp * Math.sin(2 * Math.PI * f * det[i] * t + c * 0.3) * (0.75 + 0.25 * Math.sin(2 * Math.PI * (0.11 + i * 0.07) * t)); });
    v += 0.025 * Math.sin(2 * Math.PI * root * 0.5 * t);
    return v * fade * 0.7;
  };
}

function synthScore(file, duration) {
  const chords = [[130.81, 196, 246.94, 329.63], [110, 164.81, 220, 261.63], [98, 146.83, 196, 246.94], [123.47, 185, 220, 293.66]];
  const scale = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];
  const seq = [0, 2, 4, 3, 5, 4, 2, 1, 0, 3, 5, 7, 6, 4, 2, 0, 2, 5, 4, 3, 1, 2, 0, 4, 3, 5, 7, 6, 4, 2, 1, 0];
  writeWav(file, duration, (t, c) => {
    const bar = Math.floor(t / 4) % chords.length; const ch = chords[bar]; const lt = t % 4;
    const padEnv = Math.min(1, lt / 1.2) * Math.min(1, (4 - lt) / 1.0);
    let v = 0; ch.forEach((f, i) => { v += (i === 0 ? 0.10 : 0.035) * Math.sin(2 * Math.PI * f * (c ? 1 + 0.0015 : 1) * t) * padEnv; v += 0.012 * Math.sin(2 * Math.PI * f * 2 * t + i); });
    const step = Math.floor(t / 0.5); const st = t % 0.5; const note = scale[seq[step % seq.length]];
    const pluck = Math.exp(-st * 7) * Math.min(1, st * 80) * 0.075 * Math.sin(2 * Math.PI * note * t + (c ? 0.4 : 0)) + 0.018 * Math.exp(-st * 5) * Math.sin(2 * Math.PI * note * 2 * t);
    v += pluck;
    const master = Math.min(1, t / 1.0) * Math.min(1, (duration - t) / 2.0);
    return v * master * 0.9;
  });
}
function synthAmbience(file, duration) {
  const r = rng(1234); const noiseL = []; let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < 44100 * 4; i++) { const w = r() * 2 - 1; b0 = 0.997 * b0 + 0.029 * w; b1 = 0.985 * b1 + 0.032 * w; b2 = 0.95 * b2 + 0.048 * w; noiseL.push((b0 + b1 + b2) * 0.32); }
  writeWav(file, duration, (t, c) => {
    const idx = Math.floor(t * 44100) % noiseL.length; const swell = 0.35 + 0.3 * Math.sin(2 * Math.PI * 0.07 * t + c * 0.7) + 0.15 * Math.sin(2 * Math.PI * 0.19 * t);
    const wind = noiseL[(idx + (c ? 4400 : 0)) % noiseL.length] * swell * 0.75;
    const low = 0.04 * Math.sin(2 * Math.PI * 55 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.09 * t));
    const fade = Math.min(1, t / 1.5) * Math.min(1, (duration - t) / 2.0);
    return (wind + low) * fade * 0.8;
  });
}
function synthRiser(file, duration) {
  writeWav(file, duration, (t, c) => {
    const x = t / duration; const env = Math.pow(x, 2.4) * Math.min(1, (duration - t) / 0.12); const f = 180 + 780 * x * x;
    const v = 0.26 * Math.sin(2 * Math.PI * f * t) + 0.12 * Math.sin(2 * Math.PI * f * 2.01 * t) + 0.06 * Math.sin(2 * Math.PI * 70 * t * (1 + 0.5 * Math.sin(6.28 * 3 * t)));
    return v * env * (c ? 0.9 : 1);
  });
}
function ff(args) { execFileSync(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] }); }
function toM4a(wav, m4a) { ff(['-y', '-i', wav, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', m4a]); fs.rmSync(wav, { force: true }); }

async function main() {
  console.log('Resolve Studio demo asset setup…');
  // Scene renders
  for (const s of scenes) {
    const out = path.join(mediaDir, s.file); const poster = path.join(thumbDir, s.key + '.jpg');
    if (!FORCE && fs.existsSync(out) && fs.existsSync(poster)) { console.log('  ✓', s.file); continue; }
    const png = path.join(data, 'tmp', s.key + '.png');
    await sharp(Buffer.from(s.svg)).png().toFile(png);
    // Poster with light cinematic grade.
    await sharp(png).resize(480, 270).jpeg({ quality: 84 }).toFile(poster);
    const wav = path.join(data, 'tmp', s.key + '.wav'); writeWav(wav, s.dur + 0.3, clipAudioFn(s.chord, s.root));
    const frames = Math.round(s.dur * 24);
    // 1280x720 picture with slow Ken Burns move, plus AAC stereo audio.
    ff(['-y', '-loop', '1', '-framerate', '24', '-i', png, '-i', wav, '-filter_complex',
      `[0:v]scale=1536:864,zoompan=z='min(zoom+0.00035,1.12)':x='iw/2-(iw/zoom/2)+(${s.panX})*on/1.2':y='ih/2-(ih/zoom/2)+(${s.panY})*on/1.5':d=1:s=1280x720:fps=24,format=yuv420p[v]`,
      '-map', '[v]', '-map', '1:a', '-t', String(s.dur), '-r', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', out]);
    fs.rmSync(png, { force: true }); fs.rmSync(wav, { force: true });
    console.log('  ✓ rendered', s.file);
  }

  const audioItems = [
    ['music_first_light.m4a', synthScore, 28, 'music_first_light.jpg', '#d9a45b'],
    ['amb_wind_and_water.m4a', synthAmbience, 28, 'amb_wind_and_water.jpg', '#59b6a5'],
    ['sfx_neon_riser.m4a', synthRiser, 2.5, 'sfx_neon_riser.jpg', '#f26a8d'],
  ];
  for (const [name, fn, dur, poster, color] of audioItems) {
    const m4a = path.join(mediaDir, name); const jpg = path.join(thumbDir, poster);
    if (FORCE || !fs.existsSync(m4a) || !fs.existsSync(jpg)) {
      const wav = path.join(data, 'tmp', name + '.wav'); fn(wav, dur); toM4a(wav, m4a);
      const r = rng(name.length * 97); let bars = '';
      for (let i = 0; i < 64; i++) { const h = 12 + r() * 76 * (0.4 + 0.6 * Math.abs(Math.sin(i * 0.35))); bars += `<rect x="${14 + i * 7.05}" y="${134 - h / 2}" width="4" height="${h}" rx="2" fill="${color}" opacity="${0.45 + r() * 0.5}"/>`; }
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#11161d"/><rect x="0" y="0" width="480" height="4" fill="${color}"/>${bars}<rect x="14" y="180" width="150" height="8" rx="4" fill="#ffffff" opacity="0.28"/><rect x="14" y="198" width="92" height="8" rx="4" fill="#ffffff" opacity="0.14"/></svg>`;
      await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toFile(jpg);
      console.log('  ✓ audio', name);
    }
  }

  // Subtitle-style preview frames (used by colour gallery).
  for (const key of ['ridge', 'neon', 'ocean']) {
    const src = path.join(thumbDir, key + '.jpg');
    if (fs.existsSync(src)) { await sharp(src).resize(480, 270).modulate({ brightness: 1.04 }).jpeg({ quality: 86 }).toFile(path.join(thumbDir, `look_${key}.jpg`)); }
  }
  console.log('Demo assets ready.');
}
main().catch(err => { console.error(err?.stderr?.toString?.() || err); process.exit(1); });
