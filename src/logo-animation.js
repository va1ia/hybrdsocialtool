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
export function loadLogoAnimation() {
  if (!pending) pending = Promise.all([0, 1].map(page => new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The logo animation could not load. Refresh and try again.'));
    image.src = `./assets/logo-animation/mask-${page}.png`;
  }))).then(sheets => ({ sheets, tile: document.createElement('canvas'), cached: '' })).catch(error => { pending = null; throw error; });
  return pending;
}
export function drawLogoAnimation(ctx, animation, frame, width, height, color) {
  if (frame === null || !animation) return;
  const index = Math.min(LOGO_LAST_FRAME, Math.max(0, frame));
  const key = `${index}:${color}`;
  if (animation.cached !== key) {
    const tile = animation.tile;
    if (tile.width !== 512 || tile.height !== 511) { tile.width = 512; tile.height = 511; }
    const context = tile.getContext('2d'); context.clearRect(0, 0, 512, 511);
    const local = index % 64;
    context.drawImage(animation.sheets[Math.floor(index / 64)], local % 8 * 512, Math.floor(local / 8) * 512, 512, 511, 0, 0, 512, 511);
    context.globalCompositeOperation = 'source-in'; context.fillStyle = color === 'black' ? '#000' : '#fff'; context.fillRect(0, 0, 512, 511);
    context.globalCompositeOperation = 'source-over'; animation.cached = key;
  }
  const logoWidth = Math.min(width * .55, height * .55), logoHeight = logoWidth * 511 / 512;
  ctx.drawImage(animation.tile, (width - logoWidth) / 2, (height - logoHeight) / 2, logoWidth, logoHeight);
}
