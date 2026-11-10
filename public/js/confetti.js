/* Confettis : un seul canvas plein écran, arrêté dès qu'il n'y a plus de particules. */

import { reducedMotion } from './dom.js';

const COLORS = ['#ffd60a', '#ff3d9a', '#19d3ff', '#b8ff3c', '#ffffff', '#ff8a1f', '#6a3dff'];
const MAX_PARTICLES = 420;

let canvas;
let ctx;
let particles = [];
let raf = 0;
let last = 0;
let dpr = 1;

function setup() {
  canvas ??= document.getElementById('confetti');
  if (!canvas) return false;
  ctx ??= canvas.getContext('2d');
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  return true;
}

const rand = (a, b) => a + Math.random() * (b - a);

function spawn({ x, y, angle, spread, power, count, colors }) {
  for (let i = 0; i < count && particles.length < MAX_PARTICLES; i += 1) {
    const a = angle + rand(-spread / 2, spread / 2);
    const speed = rand(0.45, 1) * power;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      size: rand(7, 14),
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: rand(0, Math.PI * 2),
      vr: rand(-0.35, 0.35),
      shape: Math.random() < 0.3 ? 'circle' : 'rect',
      flip: rand(0, Math.PI * 2),
      life: 0,
      ttl: rand(1800, 3200),
    });
  }
}

function frame(now) {
  const dt = Math.min(48, now - last || 16);
  last = now;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  particles = particles.filter((p) => p.life < p.ttl && p.y < h + 40);
  for (const p of particles) {
    p.life += dt;
    p.vy += 0.0016 * dt * 60 * 0.6; // gravité
    p.vx *= 0.992; // frottement de l'air
    p.vy *= 0.992;
    p.x += p.vx * dt * 0.06;
    p.y += p.vy * dt * 0.06;
    p.rot += p.vr;
    p.flip += 0.18;
    const fade = Math.min(1, (p.ttl - p.life) / 500);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.scale(1, Math.cos(p.flip)); // effet « papier qui tourne »
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    }
    ctx.restore();
  }

  if (particles.length > 0) raf = requestAnimationFrame(frame);
  else {
    raf = 0;
    ctx.clearRect(0, 0, w, h);
  }
}

function ensureRunning() {
  if (raf) return;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}

/** Explosion depuis un point (coordonnées en fraction de l'écran). */
export function burst({ x = 0.5, y = 0.5, count = 90, power = 15, spread = Math.PI * 2, angle = -Math.PI / 2, colors = COLORS } = {}) {
  if (reducedMotion() || !setup()) return;
  spawn({ x: x * window.innerWidth, y: y * window.innerHeight, angle, spread, power, count, colors });
  ensureRunning();
}

/** Deux canons depuis les coins du bas, pour les grosses trouvailles. */
export function cannons({ count = 70, power = 26 } = {}) {
  if (reducedMotion() || !setup()) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  spawn({ x: 0, y: h * 0.9, angle: -Math.PI / 3, spread: 0.7, power, count, colors: COLORS });
  spawn({ x: w, y: h * 0.9, angle: (-2 * Math.PI) / 3, spread: 0.7, power, count, colors: COLORS });
  ensureRunning();
}

export function clearConfetti() {
  particles = [];
}
