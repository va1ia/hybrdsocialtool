export const WIDTH = 612;
export const HEIGHT = 792;
export const EVENT_LAYOUTS = ['center', 'top', 'bottom'];
export function defaults() {
  return {
    version: 1, template: 'center', stroke: 'lined', color: 'white', textMode: 'tags', gradient: true,
    archivePosition: 'center', left: '', center: '', right: '', sentence: '', archiveText: '',
    caption: '', location: '', crop: { zoom: 1, x: 0, y: 0, angle: 0 },
    imageKind: 'empty', step: 'templates', previewTab: 'main'
  };
}
export function restoreState(value) {
  const state = defaults();
  if (!value || value.version !== 1) return state;
  for (const key of ['left', 'center', 'right', 'sentence', 'archiveText', 'caption', 'location']) {
    if (typeof value[key] === 'string') state[key] = value[key].slice(0, key === 'caption' ? 2200 : 700);
  }
  for (const [key, options] of Object.entries({
    template: [...EVENT_LAYOUTS, 'archive'], stroke: ['lined', 'filled'], color: ['white', 'black'],
    textMode: ['none', 'tags', 'sentence'], archivePosition: ['top', 'center'],
    imageKind: ['empty', 'upload'], step: ['templates', 'customize', 'preview'], previewTab: ['main', 'post']
  })) if (options.includes(value[key])) state[key] = value[key];
  if (typeof value.gradient === 'boolean') state.gradient = value.gradient;
  if (value.crop) state.crop = {
    zoom: Math.max(1, Math.min(6, Number(value.crop.zoom) || 1)),
    x: Number.isFinite(value.crop.x) ? value.crop.x : 0,
    y: Number.isFinite(value.crop.y) ? value.crop.y : 0,
    angle: Number.isFinite(value.crop.angle) ? Math.max(-45, Math.min(45, value.crop.angle)) : 0
  };
  // Older demo drafts should open as neutral blocks rather than restore sample content.
  if (value.imageKind === 'sample') {
    for (const key of ['left', 'center', 'right', 'sentence', 'archiveText']) state[key] = '';
    state.crop = { ...defaults().crop };
  }
  return state;
}
export function cropGeometry(crop, imageWidth, imageHeight) {
  const zoom = Math.max(1, Math.min(6, Number(crop.zoom) || 1));
  const angle = Math.max(-45, Math.min(45, Number(crop.angle) || 0));
  const radians = angle * Math.PI / 180;
  const cosine = Math.cos(radians), sine = Math.sin(radians);
  // Project the frame into the image's axes. Covering its bounding rectangle prevents corner gaps.
  const projectedWidth = WIDTH * Math.abs(cosine) + HEIGHT * Math.abs(sine);
  const projectedHeight = WIDTH * Math.abs(sine) + HEIGHT * Math.abs(cosine);
  const scale = Math.max(projectedWidth / imageWidth, projectedHeight / imageHeight) * zoom;
  const width = imageWidth * scale, height = imageHeight * scale;
  const x = Number.isFinite(crop.x) ? crop.x : 0, y = Number.isFinite(crop.y) ? crop.y : 0;
  const boundX = Math.max(0, (width - projectedWidth) / 2), boundY = Math.max(0, (height - projectedHeight) / 2);
  const localX = Math.max(-boundX, Math.min(boundX, cosine * x + sine * y));
  const localY = Math.max(-boundY, Math.min(boundY, -sine * x + cosine * y));
  return { zoom, angle, x: cosine * localX - sine * localY, y: sine * localX + cosine * localY,
    width, height, scale, radians };
}
export function clampCrop(crop, imageWidth, imageHeight) {
  const { zoom, angle, x, y } = cropGeometry(crop, imageWidth, imageHeight);
  return { zoom, angle, x, y };
}
export function imageRect(crop, imageWidth, imageHeight) {
  const c = cropGeometry(crop, imageWidth, imageHeight);
  return { x: (WIDTH - c.width) / 2 + c.x, y: (HEIGHT - c.height) / 2 + c.y,
    width: c.width, height: c.height, radians: c.radians };
}
export function shuffleStyle(state, random = Math.random) {
  const possibilities = [];
  for (const template of EVENT_LAYOUTS) for (const stroke of ['lined', 'filled'])
    for (const color of ['white', 'black']) for (const textMode of ['none', 'tags', 'sentence']) {
      if (template !== state.template || color !== state.color || textMode !== state.textMode ||
        (template !== 'center' && stroke !== state.stroke)) possibilities.push({ template, stroke, color, textMode });
    }
  // The explicit gradient preference remains unchanged while exploring other styles.
  return { ...state, ...possibilities[Math.floor(random() * possibilities.length) % possibilities.length] };
}
