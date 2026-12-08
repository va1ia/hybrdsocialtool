// Exact frames from the existing HYBRD STUDIO transparent animation.
export const LOGO_FPS = 30;
export const LOGO_LAST_FRAME = 76;
export const LOGO_DURATION = LOGO_LAST_FRAME / LOGO_FPS;
export const LOGO_HOLD = 2;
export function animationTimeline(sourceDuration) {
  const ending = LOGO_DURATION + LOGO_HOLD;
  return { start: Math.max(0, sourceDuration - ending), duration: Math.max(sourceDuration, ending), animationDuration: LOGO_DURATION, hold: LOGO_HOLD };
}
export function logoFrame(time, sourceDuration) {
  const elapsed = time - animationTimeline(sourceDuration).start;
  return elapsed < 0 ? null : Math.min(LOGO_LAST_FRAME, Math.floor(Math.max(0, elapsed) * LOGO_FPS + 1e-7));
}
let pending;
const ASSET_REVISION = 'drop-v2';
export function loadLogoAnimation() {
  if (!pending) pending = Promise.all([
    Promise.all([0, 1].map(page => new Promise((resolve, reject) => {
      const image = new Image(); image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('The logo animation could not load. Refresh and try again.'));
      image.src = `./assets/logo-animation/mask-${page}.png?v=${ASSET_REVISION}`;
    }))),
    fetch(`./assets/logo-animation/manifest.json?v=${ASSET_REVISION}`).then(response => {
      if (!response.ok) throw new Error('The logo animation could not load. Refresh and try again.');
      return response.json();
    })
  ]).then(([sheets, geometry]) => ({ sheets, geometry, tile: document.createElement('canvas'), cached: '' })).catch(error => { pending = null; throw error; });
  return pending;
}
// The source emblem already descends 200/3 source pixels over 0.7 s.
// Add three matching displacements to the embedded source motion, for four times the original total travel.
const ORIGINAL_DROP_RATIO = (200 / 3) / 3176;
export function logoPlacement(frame, width, height, geometry = {}) {
  const frameWidth = geometry.frameWidth ?? 512, frameHeight = geometry.frameHeight ?? 511;
  const bounds = geometry.settledBounds ?? { x: 0, y: 0, width: frameWidth, height: frameHeight };
  const scale = Math.min(width * .55, height * .55) / bounds.width;
  const progress = Math.max(0, Math.min(1, frame / (LOGO_FPS * .7)));
  const ease = progress * progress * (3 - 2 * progress);
  const offsetY = progress === 1 ? 0 : -bounds.width * scale * ORIGINAL_DROP_RATIO * 3 * (1 - ease);
  return { x: width / 2 - (bounds.x + bounds.width / 2) * scale,
    y: height / 2 - (bounds.y + bounds.height / 2) * scale + offsetY,
    width: frameWidth * scale, height: frameHeight * scale, offsetY };
}
export function drawLogoAnimation(ctx, animation, frame, width, height, color) {
  if (frame === null || !animation) return;
  const index = Math.min(LOGO_LAST_FRAME, Math.max(0, frame));
  const key = `${index}:${color}`;
  if (animation.cached !== key) {
    const tile = animation.tile;
    const frameWidth = animation.geometry?.frameWidth ?? 512, frameHeight = animation.geometry?.frameHeight ?? 511;
    if (tile.width !== frameWidth || tile.height !== frameHeight) { tile.width = frameWidth; tile.height = frameHeight; }
    const context = tile.getContext('2d'); context.clearRect(0, 0, frameWidth, frameHeight);
    const local = index % 64;
    context.drawImage(animation.sheets[Math.floor(index / 64)], local % 8 * 512, Math.floor(local / 8) * 512, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
    context.globalCompositeOperation = 'source-in'; context.fillStyle = color === 'black' ? '#000' : '#fff'; context.fillRect(0, 0, frameWidth, frameHeight);
    context.globalCompositeOperation = 'source-over'; animation.cached = key;
  }
  const position = logoPlacement(index, width, height, animation.geometry);
  ctx.drawImage(animation.tile, position.x, position.y, position.width, position.height);
}
