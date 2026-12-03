export const WIDTH = 612;
export const HEIGHT = 792;
export const EVENT_LAYOUTS = ['center', 'top', 'bottom'];
export function defaults() {
  return {
    version: 1, template: 'center', stroke: 'lined', color: 'white', textMode: 'tags',
    archivePosition: 'center', left: 'US Open week', center: 'NYC, NY', right: '@skullcandy',
    sentence: '', archiveText: 'Upcycled golf bags transformed into jackets by Nicole McLaughlin', caption: '', location: '',
    crop: { zoom: 1, x: 0, y: 0 }, imageKind: 'sample', step: 'templates', previewTab: 'main'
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
    imageKind: ['sample', 'upload'], step: ['templates', 'customize', 'preview'], previewTab: ['main', 'post']
  })) if (options.includes(value[key])) state[key] = value[key];
  if (value.crop) state.crop = {
    zoom: Math.max(1, Math.min(6, Number(value.crop.zoom) || 1)),
    x: Number.isFinite(value.crop.x) ? value.crop.x : 0,
    y: Number.isFinite(value.crop.y) ? value.crop.y : 0
  };
  return state;
}
export function clampCrop(crop, imageWidth, imageHeight) {
  const zoom = Math.max(1, Math.min(6, crop.zoom));
  const scale = Math.max(WIDTH / imageWidth, HEIGHT / imageHeight) * zoom;
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { zoom, x: Math.max(-(width - WIDTH) / 2, Math.min((width - WIDTH) / 2, crop.x)),
    y: Math.max(-(height - HEIGHT) / 2, Math.min((height - HEIGHT) / 2, crop.y)) };
}
export function imageRect(crop, imageWidth, imageHeight) {
  const c = clampCrop(crop, imageWidth, imageHeight);
  const scale = Math.max(WIDTH / imageWidth, HEIGHT / imageHeight) * c.zoom;
  return { x: (WIDTH - imageWidth * scale) / 2 + c.x, y: (HEIGHT - imageHeight * scale) / 2 + c.y,
    width: imageWidth * scale, height: imageHeight * scale };
}
export function shuffleStyle(state, random = Math.random) {
  const pick = list => list[Math.floor(random() * list.length) % list.length];
  const possibilities = [];
  for (const template of EVENT_LAYOUTS) for (const stroke of ['lined', 'filled'])
    for (const color of ['white', 'black']) for (const textMode of ['none', 'tags', 'sentence']) {
      if (template !== state.template || color !== state.color || textMode !== state.textMode ||
        (template !== 'center' && stroke !== state.stroke)) possibilities.push({ template, stroke, color, textMode });
    }
  return { ...state, ...pick(possibilities) };
}
