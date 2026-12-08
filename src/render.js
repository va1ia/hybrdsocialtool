import { WIDTH, HEIGHT as IMAGE_HEIGHT, imageRect } from './model.js';
import { drawLogoAnimation, logoFrame, LOGO_LAST_FRAME, animationTimeline } from './logo-animation.js';
const loaded = new Map();
export function loadImage(url) {
  if (url.startsWith('blob:')) return new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('This image could not be opened. Try a JPEG, PNG, or WebP image.')); image.src = url;
  });
  if (!loaded.has(url)) loaded.set(url, new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(image); image.onerror = () => { loaded.delete(url); reject(new Error('This image could not be opened. Try a JPEG, PNG, or WebP image.')); }; image.src = url;
  }));
  return loaded.get(url);
}
export async function loadArt() {
  const [wordmark, lined, filled, archiveLined, archiveFilled, centerWordmark] = await Promise.all(
    ['31ad6.svg', '611b6.svg', '54b76.svg', '74cb5.svg', 'd3e37.svg', '00325.svg'].map(name => loadImage('./assets/' + name)));
  await Promise.all([document.fonts.load('400 25px "Albert Sans"'), document.fonts.load('300 42px "Albert Sans"'), document.fonts.load('500 25px "Albert Sans"')]);
  return { wordmark, lined, filled, archiveLined, archiveFilled, centerWordmark };
}
const tintCache = new WeakMap();
function tinted(image, color) {
  if (color === 'white') return image;
  if (!tintCache.has(image)) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(image.naturalWidth * 4); canvas.height = Math.ceil(image.naturalHeight * 4);
    const context = canvas.getContext('2d'); context.drawImage(image, 0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = 'source-in'; context.fillStyle = '#000'; context.fillRect(0, 0, canvas.width, canvas.height);
    tintCache.set(image, canvas);
  }
  return tintCache.get(image);
}
function drawAsset(ctx, image, x, y, width, height, color) {
  ctx.drawImage(tinted(image, color), x, y, width, height);
}
function wrap(ctx, text, maxWidth) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (ctx.measureText(word).width > maxWidth) {
        if (line) { lines.push(line); line = ''; }
        let chunk = '';
        for (const char of word) {
          if (ctx.measureText(chunk + char).width > maxWidth) { lines.push(chunk); chunk = ''; }
          chunk += char;
        }
        line = chunk;
      } else if (line && ctx.measureText(line + ' ' + word).width > maxWidth) { lines.push(line); line = word; }
      else line += (line ? ' ' : '') + word;
    }
    lines.push(line);
  }
  return lines;
}
function layoutParagraph(ctx, text, { x, y, width, fontSize, lineHeight, maxHeight, centered = false, weight = 400, letterSpacing = 0, opacity = 1 }) {
  let lines;
  ctx.letterSpacing = `${letterSpacing}px`;
  do {
    ctx.font = `${weight} ${fontSize}px "Albert Sans"`; lines = wrap(ctx, text, width);
    if (lines.length * lineHeight <= maxHeight || fontSize <= 12) break;
    fontSize -= 1; lineHeight = fontSize * 1.2;
  } while (fontSize > 11);
  const total = lines.length * lineHeight;
  return { lines, x, top: centered ? y - total / 2 : y, height: total, lineHeight, font: ctx.font, letterSpacing, opacity };
}
function drawParagraph(ctx, layout) {
  ctx.save(); ctx.font = layout.font; ctx.letterSpacing = `${layout.letterSpacing}px`; ctx.globalAlpha *= layout.opacity;
  layout.lines.forEach((line, index) => ctx.fillText(line, layout.x, layout.top + index * layout.lineHeight));
  ctx.restore();
}
function centeredBackdrop(ctx, state, top, bottom, frameHeight = IMAGE_HEIGHT) {
  const center = (top + bottom) / 2;
  const radius = Math.max(250, (bottom - top) / 2 + 180);
  const start = center - radius, end = center + radius;
  const rgb = state.color === 'white' ? '0,0,0' : '255,255,255';
  const opacity = state.color === 'white' ? .26 : .10;
  ctx.save();
  const gradient = ctx.createLinearGradient(0, start, 0, end);
  // A broad cosine falloff avoids a visible band at the text group's edges.
  for (let index = 0; index <= 8; index++) {
    const position = index / 8;
    const alpha = index === 0 || index === 8 ? 0 : opacity * Math.sin(Math.PI * position) ** 2;
    gradient.addColorStop(position, `rgba(${rgb},${alpha})`);
  }
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, WIDTH, frameHeight); ctx.restore();
}

function applyTextBackdrop(ctx, state) {
  if (state.gradient && state.color === 'black') {
    ctx.shadowColor = 'rgba(255,255,255,.45)';
    ctx.shadowBlur = 3; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  }
}
export function render(canvas, state, photo, art, pixels = 1000, overlays = true, pixelHeight = null) {
  const isVideo = Boolean(photo?.videoWidth);
  const HEIGHT = isVideo ? WIDTH * photo.videoHeight / photo.videoWidth : IMAGE_HEIGHT;
  const height = pixelHeight ?? Math.round(pixels * HEIGHT / WIDTH);
  if (canvas.width !== pixels || canvas.height !== height) { canvas.width = pixels; canvas.height = height; }
  const ctx = canvas.getContext('2d'); ctx.setTransform(pixels / WIDTH, 0, 0, height / HEIGHT, 0, 0);
  ctx.globalAlpha = 1; ctx.letterSpacing = '0px';
  ctx.clearRect(0, 0, WIDTH, HEIGHT); ctx.fillStyle = '#747474'; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const animationTime = state.animationTime ?? photo?.currentTime ?? 0;
  const blackTail = isVideo && state.template === 'animation' && animationTime >= photo.duration && animationTimeline(photo.duration).duration > photo.duration;
  if (blackTail) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, WIDTH, HEIGHT); }
  if (photo && !blackTail) {
    const rect = isVideo ? { x: 0, y: 0, width: WIDTH, height: HEIGHT, radians: 0 }
      : imageRect(state.crop, photo.naturalWidth || photo.width, photo.naturalHeight || photo.height);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.save(); ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2); ctx.rotate(rect.radians);
    ctx.drawImage(photo, -rect.width / 2, -rect.height / 2, rect.width, rect.height); ctx.restore();
  }
  if (!overlays) return;
  if (state.template === 'animation') {
    drawLogoAnimation(ctx, art.logoAnimation, isVideo ? logoFrame(animationTime, photo.duration) : LOGO_LAST_FRAME, WIDTH, HEIGHT, state.color);
    return;
  }
  const color = state.color;
  ctx.fillStyle = color === 'white' ? '#fff' : '#000'; ctx.textBaseline = 'top';
  if (state.template === 'archive') {
    const layout = layoutParagraph(ctx, state.archiveText,
      { x: 306, y: state.archivePosition === 'top' ? 16 : HEIGHT / 2 - 41, width: 550, fontSize: 42, lineHeight: 50, maxHeight: 360, centered: state.archivePosition === 'center', weight: 300 });
    if (state.gradient && state.archiveText.trim() && state.archivePosition === 'center') {
      centeredBackdrop(ctx, state, layout.top, layout.top + layout.height, HEIGHT);
    } else if (state.gradient && state.archiveText.trim()) {
      ctx.save();
      const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
      const rgb = color === 'white' ? '0,0,0' : '255,255,255';
      const strength = color === 'white' ? 1 : .38;
      gradient.addColorStop(0, `rgba(${rgb},${(state.archivePosition === 'top' ? .55 : .05) * strength})`);
      gradient.addColorStop(.45, `rgba(${rgb},${(state.archivePosition === 'top' ? .08 : .42) * strength})`);
      gradient.addColorStop(1, `rgba(${rgb},${.06 * strength})`);
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, WIDTH, HEIGHT); ctx.restore();
    }
    ctx.textAlign = 'center';
    ctx.save(); applyTextBackdrop(ctx, state);
    drawParagraph(ctx, layout);
    ctx.restore();
    const logo = state.stroke === 'lined' ? art.archiveLined : art.archiveFilled;
    const width = state.stroke === 'lined' ? 46.394 : 45.532;
    drawAsset(ctx, logo, (WIDTH - width) / 2, HEIGHT - 112, width, 72, color);
    return;
  }
  const hasSentence = state.textMode === 'sentence' && state.sentence.trim();
  const hasTags = state.textMode === 'tags' && [state.left, state.center, state.right].some(t => t.trim());
  const textAtTop = state.template === 'bottom';
  const centerLogo = state.template === 'center';
  const centeredSentence = centerLogo && hasSentence && state.sentencePosition !== 'bottom';
  const wordmarkWidth = centerLogo ? 352 : 558.6;
  const wordmarkHeight = centerLogo ? 47.3023 : wordmarkWidth * 75.0655 / 558.6;
  let wordmarkY = state.template === 'top' ? 20 : state.template === 'bottom' ? HEIGHT - 87.065 : (HEIGHT - wordmarkHeight) / 2;
  const sentenceLayout = hasSentence ? layoutParagraph(ctx, state.sentence,
    { x: 306, y: textAtTop ? 14 : HEIGHT - 92,
      width: centeredSentence ? 399 : 570, fontSize: 25, lineHeight: 30, maxHeight: textAtTop ? 76 : 210, weight: centerLogo ? 500 : 400,
      letterSpacing: centerLogo ? -1.75 : 0, opacity: centeredSentence ? .8 : 1 }) : null;
  if (sentenceLayout && (state.template === 'top' || (centerLogo && !centeredSentence))) {
    // Match the 24 px bottom inset in the Figma event sentence template.
    sentenceLayout.top = HEIGHT - 24 - sentenceLayout.height;
  }
  if (centeredSentence) {
    // Figma node 172:1892: 352 x 47.3023 wordmark, then an 8.0083 px gap.
    const gap = 8.0083;
    const groupHeight = wordmarkHeight + gap + sentenceLayout.height;
    wordmarkY = (HEIGHT - groupHeight) / 2;
    sentenceLayout.top = wordmarkY + wordmarkHeight + gap;
  }
  if (state.gradient && centeredSentence) {
    centeredBackdrop(ctx, state, wordmarkY, sentenceLayout.top + sentenceLayout.height, HEIGHT);
  } else if (state.gradient && (hasTags || hasSentence)) {
    ctx.save();
    const extent = Math.max(color === 'white' ? 142 : 240, sentenceLayout ? sentenceLayout.height + 60 : 0);
    const start = textAtTop ? 0 : HEIGHT - extent;
    const gradient = ctx.createLinearGradient(0, start, 0, textAtTop ? extent : HEIGHT);
    const rgb = color === 'white' ? '0,0,0' : '255,255,255';
    const strength = color === 'white' ? 1 : .38;
    gradient.addColorStop(0, `rgba(${rgb},${textAtTop ? .60 * strength : 0})`);
    gradient.addColorStop(.5, `rgba(${rgb},${(textAtTop ? .16 : .18) * strength})`);
    gradient.addColorStop(1, `rgba(${rgb},${textAtTop ? 0 : .70 * strength})`);
    ctx.fillStyle = gradient; ctx.fillRect(0, start, WIDTH, extent); ctx.restore();
  }
  drawAsset(ctx, centerLogo ? art.centerWordmark : art.wordmark, (WIDTH - wordmarkWidth) / 2, wordmarkY, wordmarkWidth, wordmarkHeight, color);
  if (state.template !== 'center') {
    const height = state.stroke === 'lined' ? 119.963 : 122.235;
    drawAsset(ctx, art[state.stroke], 267.35, (HEIGHT - height) / 2, 77.3, height, color);
  }
  ctx.fillStyle = color === 'white' ? '#fff' : '#000';
  ctx.save(); applyTextBackdrop(ctx, state);
  if (hasTags) {
    const positions = [{ text: state.left, x: 21.13, align: 'left', max: 185 }, { text: state.center, x: 306, align: 'center', max: 160 }, { text: state.right, x: 592.36, align: 'right', max: 185 }];
    for (const { text, x, align, max } of positions) {
      let size = 25; ctx.font = `400 ${size}px "Albert Sans"`;
      while (ctx.measureText(text).width > max && size > 10) { size -= .5; ctx.font = `400 ${size}px "Albert Sans"`; }
      ctx.textAlign = align; ctx.fillText(text, x, textAtTop ? 12 : HEIGHT - 48, max);
    }
  }
  if (hasSentence) {
    ctx.textAlign = 'center';
    drawParagraph(ctx, sentenceLayout);
  }
  ctx.restore();
}
