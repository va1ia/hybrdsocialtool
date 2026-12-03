import { defaults, restoreState, shuffleStyle, clampCrop, WIDTH, HEIGHT } from './model.js';
import { loadImage, loadArt, render } from './render.js';
import { readRecord, writeRecord } from './storage.js';
import { apiURL } from './paths.js';

const $ = id => document.getElementById(id);
const names = { center: 'Logo center', top: 'Logo top', bottom: 'Logo bottom', archive: 'Archive' };
const icons = { upload: '65242.svg', shuffle: '03fa7.svg', preview: '202e0.svg', next: '20dbf.svg', back: '8c30f.svg', save: 'ad399.svg' };
let state = defaults();
let art, photo, photoBlob = null, photoURL = null, profile = null;
let syncBusy = false, syncError = '', saveTimer, saveChain = Promise.resolve(), toastTimer;
let cropDraft = null;
let templateCanvases = [];
const output = document.createElement('canvas');
const imageAttributes = filename => `./assets/${filename}`;
function iconHTML(name) { return name === 'refresh' ? '<span class="refresh-icon" aria-hidden="true">↻</span>' : `<img src="${imageAttributes(icons[name])}" alt="">`; }
function escapeHTML(text) { return String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function showToast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500); }
function persist() {
  try { localStorage.setItem('hybrd-state-v1', JSON.stringify(state)); } catch { $('draft-status').textContent = 'Draft storage unavailable'; }
  clearTimeout(saveTimer); $('draft-status').textContent = 'Saving on this device…';
  saveTimer = setTimeout(saveDraft, 180);
}
function saveDraft() {
  clearTimeout(saveTimer);
  const snapshot = { state: structuredClone(state), photoBlob };
  saveChain = saveChain.catch(() => {}).then(() => writeRecord('draft', snapshot)).then(() => {
    $('draft-status').textContent = 'Saved on this device';
  }).catch(() => {
    $('draft-status').textContent = 'Could not save draft';
    showToast('Browser storage is unavailable or full. Keep this page open to retain your image.');
  });
  return saveChain;
}
function segments(id, key, entries) {
  const parent = $(id); parent.replaceChildren();
  for (const [value, label] of entries) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
    button.setAttribute('aria-pressed', String(state[key] === value)); button.dataset.value = value;
    button.onclick = () => {
      state[key] = value;
      if (key === 'previewTab') { updateSegments(); renderPreview(); persist(); }
      else { updateControls(); drawAll(); persist(); }
    };
    parent.append(button);
  }
}
function updateSegments() {
  for (const [id, key] of [['stroke-control', 'stroke'], ['color-control', 'color'], ['text-control', 'textMode'], ['position-control', 'archivePosition'], ['preview-tabs', 'previewTab']]) {
    for (const button of $(id).querySelectorAll('button')) button.setAttribute('aria-pressed', String(state[key] === button.dataset.value));
  }
}
function updateControls() {
  updateSegments();
  const archive = state.template === 'archive';
  $('archive-options').hidden = !archive; $('event-options').hidden = archive;
  $('stroke-note').hidden = state.template !== 'center';
  $('tag-fields').hidden = state.textMode !== 'tags'; $('sentence-field').hidden = state.textMode !== 'sentence';
  const bindings = { 'left-text': 'left', 'center-text': 'center', 'right-text': 'right', 'sentence-text': 'sentence', 'archive-text': 'archiveText', 'post-caption': 'caption', 'post-location': 'location' };
  for (const [id, key] of Object.entries(bindings)) if ($(id).value !== state[key]) $(id).value = state[key];
}
function drawAll() {
  if (!art || !photo) return;
  render($('artwork'), state, photo, art);
  for (const { canvas, template, button } of templateCanvases) {
    const sampleState = { ...state, template };
    const samplePhoto = state.imageKind === 'sample' ? sampleImages[template === 'archive' ? 'archive' : 'event'] : photo;
    render(canvas, sampleState, samplePhoto, art, 300);
    button.classList.toggle('selected', state.template === template);
    button.setAttribute('aria-pressed', String(state.template === template));
    button.querySelector('.selection').innerHTML = state.template === template ? '<img src="./assets/ff0ab.svg" alt="">' : '';
  }
  $('image-note').textContent = state.imageKind === 'sample' ? 'Sample image · Upload yours' : 'Your photo';
  if (state.step === 'preview') renderPreview();
}
function toolbar() {
  const actions = state.step === 'templates'
    ? [['upload', 'Upload'], ['shuffle', 'Shuffle'], ['preview', 'Preview'], ['next', 'Next']]
    : state.step === 'customize'
      ? [['back', 'Back'], ['shuffle', 'Shuffle'], ['preview', 'Preview'], ['save', 'Save']]
      : [['back', 'Back'], ['shuffle', 'Shuffle'], ['refresh', syncBusy ? 'Refreshing' : syncError ? 'Retry' : 'Refresh'], ['save', 'Save']];
  $('toolbar').replaceChildren();
  for (const [name, label] of actions) {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'action-button' + (['next', 'save'].includes(name) ? ' primary' : '');
    button.innerHTML = iconHTML(name) + `<span>${label}</span>`; button.dataset.action = name;
    button.setAttribute('aria-label', name === 'refresh' ? 'Refresh preview data' : label);
    button.disabled = name === 'refresh' && syncBusy;
    button.onclick = () => action(name); $('toolbar').append(button);
  }
  // Upload remains available on the editor while Shuffle keeps its toolbar slot.
  if (state.step === 'customize') {
    const upload = document.createElement('button'); upload.type = 'button'; upload.className = 'text-button';
    upload.id = 'change-photo'; upload.textContent = 'Change photo'; upload.onclick = () => action('upload');
    $('art-meta-upload')?.remove();
    const wrapper = document.createElement('span'); wrapper.id = 'art-meta-upload'; wrapper.append(upload);
    $('image-note').hidden = true; $('art-section').querySelector('.art-meta').append(wrapper);
  } else { $('art-meta-upload')?.remove(); $('image-note').hidden = false; }
}
function showStep(step, { refresh = true } = {}) {
  state.step = step; $('app').classList.toggle('preview-mode', step === 'preview'); $('app').classList.toggle('customize-mode', step === 'customize');
  $('art-section').hidden = step === 'preview'; $('templates-panel').hidden = step !== 'templates';
  $('customize-panel').hidden = step !== 'customize'; $('preview-panel').hidden = step !== 'preview';
  toolbar(); updateControls(); drawAll(); persist();
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (step === 'preview' && refresh) refreshProfile();
}
function askKeep() {
  return new Promise(resolve => {
    const dialog = $('keep-dialog'); let settled = false;
    function done(value) { if (settled) return; settled = true; dialog.close(); resolve(value); }
    $('keep-edits').onclick = () => done(true); $('reset-edits').onclick = () => done(false);
    $('cancel-navigation').onclick = () => done(null); dialog.oncancel = event => { event.preventDefault(); done(null); };
    dialog.showModal();
  });
}
function resetSettings() {
  state = { ...defaults(), step: state.step, imageKind: state.imageKind, template: state.template };
}
let pendingUploadReset = false;
async function action(name) {
  if (!art || !photo) return;
  if (name === 'back') {
    if (state.step === 'preview') return showStep('customize');
    const keep = await askKeep(); if (keep === null) return;
    if (!keep) resetSettings(); showStep('templates');
  }
  if (name === 'upload') {
    pendingUploadReset = false;
    if (state.step === 'customize') {
      const keep = await askKeep(); if (keep === null) return; pendingUploadReset = !keep;
    }
    $('file-input').value = ''; $('file-input').click();
  }
  if (name === 'shuffle') {
    state = shuffleStyle(state); selectSample(); updateControls(); drawAll(); toolbar(); persist();
    showToast('Style shuffled. Your text is preserved.');
  }
  if (name === 'next') showStep('customize');
  if (name === 'preview') showStep('preview');
  if (name === 'refresh') refreshProfile();
  if (name === 'save') await exportJPEG();
}
let sampleImages = {};
function selectSample() { if (state.imageKind === 'sample') photo = sampleImages[state.template === 'archive' ? 'archive' : 'event']; }
function buildTemplates() {
  for (const template of ['center', 'top', 'bottom', 'archive']) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'template-card';
    button.setAttribute('aria-label', names[template] + ' template');
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
    const selection = document.createElement('span'); selection.className = 'selection'; selection.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span'); label.className = 'template-name'; label.textContent = names[template];
    button.append(canvas, selection, label);
    button.onclick = () => { state.template = template; selectSample(); drawAll(); persist(); };
    $(template === 'archive' ? 'archive-templates' : 'event-templates').append(button);
    templateCanvases.push({ button, canvas, template });
  }
}
async function fileChanged(event) {
  const file = event.target.files[0]; if (!file) return;
  if (file.size > 40 * 1024 * 1024) return showToast('Choose an image smaller than 40 MB.');
  let url;
  try {
    url = URL.createObjectURL(file); const decoded = await loadImage(url);
    const longest = Math.max(decoded.naturalWidth, decoded.naturalHeight);
    let nextBlob = file, nextPhoto = decoded, nextURL = url;
    if (longest > 3200) {
      const canvas = document.createElement('canvas'); const factor = 3200 / longest;
      canvas.width = Math.round(decoded.naturalWidth * factor); canvas.height = Math.round(decoded.naturalHeight * factor);
      const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(decoded, 0, 0, canvas.width, canvas.height);
      nextBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .96));
      if (!nextBlob) throw new Error('This image could not be processed. Try a smaller JPEG.');
      nextURL = URL.createObjectURL(nextBlob); nextPhoto = await loadImage(nextURL); URL.revokeObjectURL(url);
    }
    if (pendingUploadReset) resetSettings();
    if (photoURL) URL.revokeObjectURL(photoURL);
    photo = nextPhoto; photoURL = nextURL; photoBlob = nextBlob;
    state.imageKind = 'upload'; state.crop = { zoom: 1, x: 0, y: 0 };
    drawAll(); updateControls(); persist(); await saveDraft(); openCrop();
  } catch (error) { if (url && url !== photoURL) URL.revokeObjectURL(url); showToast(error.message || 'This image format is not supported. Try a JPEG or PNG.'); }
}
async function exportJPEG() {
  try {
    render(output, state, photo, art, 1000);
    const blob = await new Promise(resolve => output.toBlob(resolve, 'image/jpeg', .95));
    if (!blob) throw new Error('The image could not be saved. Please try again.');
    const file = new File([blob], `hybrd-${state.template}-${new Date().toISOString().slice(0, 10)}.jpg`, { type: 'image/jpeg' });
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'HYBRD image' }); return; }
      catch (error) { if (error.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = file.name;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    showToast('JPEG saved · 1000 × 1294 px');
  } catch (error) { showToast(error.message); }
}
function croppedArtwork() { render(output, state, photo, art, 1000); return output.toDataURL('image/jpeg', .94); }
function avatar() { return profile?.avatar ? `${apiURL('/api/image')}?url=${encodeURIComponent(profile.avatar)}` : './assets/60487.svg'; }
function cachedImage(url) { return profile?.images?.[url] || `${apiURL('/api/image')}?url=${encodeURIComponent(url)}`; }
function renderPreview() {
  const main = state.previewTab === 'main'; $('instagram-main').hidden = !main; $('instagram-post').hidden = main; $('post-fields').hidden = main;
  updateSyncStatus();
  const dataURL = croppedArtwork();
  const count = value => value === null || value === undefined ? '—' : typeof value === 'number' ? value.toLocaleString('en-US') : value;
  const avatarURL = profile?.images?.[profile?.avatar] || avatar();
  const avatarHTML = `<img class="ig-avatar" src="${escapeHTML(avatarURL)}" alt="HYBRD profile picture">`;
  if (main) {
    const media = profile?.media || [];
    const tiles = media.slice(0, 11).map(item => `<div class="ig-grid-tile"><img loading="lazy" src="${escapeHTML(cachedImage(item.thumbnail))}" alt="Existing Instagram post${item.pinned ? ' (pinned)' : ''}"></div>`).join('');
    const placeholders = Array.from({ length: Math.max(0, 5 - media.length) }, () => '<div class="ig-grid-tile ig-unavailable">Post unavailable</div>').join('');
    $('instagram-main').innerHTML = `<div class="ig-profile-heading"><span>hybrd.studios</span><img src="./assets/2d0ad.svg" alt=""></div>
      <div class="ig-account-row">${avatarHTML}<div class="ig-stats"><div><strong>${escapeHTML(count(profile?.posts))}</strong><span>posts</span></div><div><strong>${escapeHTML(count(profile?.followers))}</strong><span>followers</span></div><div><strong>${escapeHTML(count(profile?.following))}</strong><span>following</span></div></div></div>
      <div class="ig-bio"><div class="ig-name">${escapeHTML(profile?.name || 'HYBRD')}</div>${escapeHTML(profile?.bio || (profile ? '' : 'Profile data unavailable'))}${profile?.website ? `<a href="${escapeHTML(profile.website)}" target="_blank" rel="noopener noreferrer">${escapeHTML(profile.website.replace(/^https?:\/\//, ''))}</a>` : ''}</div>
      <div class="ig-buttons" aria-hidden="true"><span>Follow</span><span>Message</span></div><div class="ig-tabs" aria-hidden="true"><img src="./assets/8776c.svg" alt=""><img src="./assets/9ed5c.svg" alt=""><img src="./assets/b4202.svg" alt=""></div>
      <div class="ig-grid"><div class="ig-grid-tile new-post"><img src="${dataURL}" alt="Your new post in the profile grid"><span class="new-label">Your post</span></div>${tiles}${placeholders}</div>
      <p class="ig-grid-note">${media.length ? 'Your image is shown in the first slot. Pinned posts and Instagram crop settings can change its final position.' : 'Existing posts were not returned by Instagram. Empty tiles do not represent the current feed.'}</p>`;
  } else {
    $('instagram-post').innerHTML = `<div class="ig-post-heading">${avatarHTML}<div class="account">hybrd.studios${state.location ? `<small>${escapeHTML(state.location)}</small>` : ''}</div><img src="./assets/2d0ad.svg" alt=""></div>
      <div class="ig-post-image"><img src="${dataURL}" alt="Your full image in the post preview"></div>
      <div class="ig-post-actions" aria-hidden="true"><img src="./assets/f6e7d.svg" alt=""><img src="./assets/216f4.svg" alt=""><img src="./assets/f3b4e.svg" alt=""><img src="./assets/5a012.svg" alt=""><img src="./assets/026c7.svg" alt=""></div>
      <div class="ig-caption"><span class="new-post-note">New post preview · no engagement yet</span>${state.caption ? `<span class="caption-username">hybrd.studios</span>${escapeHTML(state.caption)}` : ''}</div>`;
  }
  for (const element of document.querySelectorAll('.instagram img')) element.onerror = () => {
    if (element.classList.contains('ig-avatar')) { element.onerror = null; element.src = './assets/60487.svg'; }
    else if (element.closest('.ig-grid-tile')) { element.replaceWith(Object.assign(document.createElement('span'), { textContent: 'Image unavailable', className: 'ig-unavailable' })); }
  };
}
function updateSyncStatus() {
  const status = $('sync-status');
  if (syncBusy) { status.innerHTML = '<strong>Refreshing public profile…</strong><span class="sync-detail">Your image preview stays available.</span>'; return; }
  const date = profile?.fetchedAt ? new Date(profile.fetchedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  if (syncError) status.innerHTML = `<strong>${profile ? 'Could not refresh. Showing the last saved profile.' : 'Instagram data is temporarily unavailable.'}</strong>${date ? `<span class="sync-detail">Last synced ${escapeHTML(date)}</span>` : ''}<span class="sync-detail">Use Retry to try again.</span>`;
  else if (profile) status.innerHTML = `<strong>${profile.missing?.length ? 'Public profile partially synced' : 'Public profile synced'}</strong><span class="sync-detail">${escapeHTML(date)}${profile.missing?.length ? ' · Unavailable: ' + escapeHTML(profile.missing.join(', ')) : ''}${profile.source === 'Apify' ? ' · via Apify' : ''}</span>`;
  else status.innerHTML = '<strong>Profile has not been synced.</strong>';
  status.innerHTML += '<a href="https://www.instagram.com/hybrd.studios/" target="_blank" rel="noopener noreferrer">Open current Instagram profile</a>';
}
async function refreshProfile() {
  if (syncBusy) return; syncBusy = true; syncError = ''; toolbar(); updateSyncStatus();
  try {
    const response = await fetch(apiURL('/api/profile'), { cache: 'no-store', signal: AbortSignal.timeout(22000) });
    if (!response.ok) throw new Error('Instagram is not returning public profile data right now.');
    const next = await response.json(); if (next.username !== 'hybrd.studios') throw new Error('The profile response could not be verified.');
    next.images = {};
    await Promise.allSettled([next.avatar, ...(next.media || []).slice(0, 11).map(item => item.thumbnail)].filter(Boolean).map(async url => {
      const response = await fetch(`${apiURL('/api/image')}?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) return;
      const blob = await response.blob(); if (blob.size > 5 * 1024 * 1024) return;
      const dataURL = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => resolve(null); reader.readAsDataURL(blob); });
      if (dataURL) next.images[url] = dataURL;
    }));
    profile = next;
    try { await writeRecord('profile', next); } catch { showToast('Profile refreshed. This browser could not cache it for later.'); }
  } catch (error) { syncError = error.message; }
  finally { syncBusy = false; toolbar(); if (state.step === 'preview') renderPreview(); }
}
function openCrop() {
  cropDraft = { ...state.crop }; $('zoom').value = cropDraft.zoom; $('crop-dialog').showModal(); drawCrop();
}
function drawCrop() {
  cropDraft = clampCrop(cropDraft, photo.naturalWidth, photo.naturalHeight); $('zoom').value = cropDraft.zoom;
  render($('crop-canvas'), { ...state, crop: cropDraft }, photo, art, 1000, false);
}
function finishCrop(save) {
  if (save) { state.crop = { ...cropDraft }; persist(); drawAll(); }
  cropDraft = null; pointers.clear(); $('crop-dialog').close();
}
function zoomAt(value, x = WIDTH / 2, y = HEIGHT / 2) {
  const zoom = Math.max(1, Math.min(6, value)); const factor = zoom / cropDraft.zoom;
  cropDraft = { zoom, x: x - WIDTH / 2 - (x - WIDTH / 2 - cropDraft.x) * factor,
    y: y - HEIGHT / 2 - (y - HEIGHT / 2 - cropDraft.y) * factor };
  drawCrop();
}
const pointers = new Map();
function point(event) { const rect = $('crop-frame').getBoundingClientRect(); return { x: (event.clientX - rect.left) * WIDTH / rect.width, y: (event.clientY - rect.top) * HEIGHT / rect.height }; }
function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function center(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
function attachCrop() {
  $('crop-button').onclick = openCrop; $('crop-done').onclick = () => finishCrop(true); $('crop-cancel').onclick = () => finishCrop(false);
  $('crop-dialog').oncancel = event => { event.preventDefault(); finishCrop(false); };
  $('crop-reset').onclick = () => { cropDraft = { zoom: 1, x: 0, y: 0 }; drawCrop(); };
  $('zoom').oninput = event => zoomAt(Number(event.target.value));
  const frame = $('crop-frame');
  frame.onpointerdown = event => { if (event.button && event.pointerType === 'mouse') return; frame.setPointerCapture(event.pointerId); pointers.set(event.pointerId, point(event)); };
  frame.onpointermove = event => {
    if (!pointers.has(event.pointerId) || !cropDraft) return; event.preventDefault();
    const before = [...pointers.values()]; const oldPoint = pointers.get(event.pointerId); const nextPoint = point(event);
    pointers.set(event.pointerId, nextPoint); const after = [...pointers.values()];
    if (pointers.size === 1) { cropDraft.x += nextPoint.x - oldPoint.x; cropDraft.y += nextPoint.y - oldPoint.y; drawCrop(); }
    else if (pointers.size === 2) {
      const oldCenter = center(...before); const newCenter = center(...after);
      const oldDistance = distance(...before); if (oldDistance < 1) return;
      zoomAt(cropDraft.zoom * distance(...after) / oldDistance, oldCenter.x, oldCenter.y);
      cropDraft.x += newCenter.x - oldCenter.x; cropDraft.y += newCenter.y - oldCenter.y; drawCrop();
    }
  };
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) frame.addEventListener(eventName, event => pointers.delete(event.pointerId));
  frame.addEventListener('wheel', event => { event.preventDefault(); const p = point(event); zoomAt(cropDraft.zoom * Math.exp(-event.deltaY * .002), p.x, p.y); }, { passive: false });
  frame.onkeydown = event => {
    if (!cropDraft) return; const delta = event.shiftKey ? 20 : 5;
    const moves = { ArrowLeft: [-delta, 0], ArrowRight: [delta, 0], ArrowUp: [0, -delta], ArrowDown: [0, delta] };
    if (moves[event.key]) { event.preventDefault(); cropDraft.x += moves[event.key][0]; cropDraft.y += moves[event.key][1]; drawCrop(); }
    else if (['+', '=', '-'].includes(event.key)) { event.preventDefault(); zoomAt(cropDraft.zoom + (event.key === '-' ? -.1 : .1)); }
  };
}
async function initialize() {
  try {
    const storedState = (() => { try { return JSON.parse(localStorage.getItem('hybrd-state-v1')); } catch { return null; } })();
    const draft = await readRecord('draft').catch(() => null); state = restoreState(storedState || draft?.state);
    profile = await readRecord('profile').catch(() => null);
    [art, sampleImages.event, sampleImages.archive] = await Promise.all([loadArt(), loadImage('./assets/87ae4.png'), loadImage('./assets/579bb.png')]);
    if (state.imageKind === 'upload' && draft?.photoBlob) {
      photoBlob = draft.photoBlob; photoURL = URL.createObjectURL(photoBlob);
      try { photo = await loadImage(photoURL); } catch { state.imageKind = 'sample'; photoBlob = null; }
    } else state.imageKind = 'sample';
    selectSample();
    buildTemplates();
    segments('stroke-control', 'stroke', [['lined', 'Lined'], ['filled', 'Filled']]);
    segments('color-control', 'color', [['white', 'White'], ['black', 'Black']]);
    segments('text-control', 'textMode', [['none', 'No text'], ['tags', 'Tag text'], ['sentence', 'Sentences']]);
    segments('position-control', 'archivePosition', [['top', 'Top'], ['center', 'Center']]);
    segments('preview-tabs', 'previewTab', [['main', 'Main'], ['post', 'Post']]);
    for (const [id, key] of Object.entries({ 'left-text': 'left', 'center-text': 'center', 'right-text': 'right', 'sentence-text': 'sentence', 'archive-text': 'archiveText', 'post-caption': 'caption', 'post-location': 'location' })) {
      $(id).oninput = event => { state[key] = event.target.value; drawAll(); persist(); };
    }
    $('file-input').onchange = fileChanged; attachCrop(); showStep(state.step);
    window.addEventListener('pagehide', () => { try { localStorage.setItem('hybrd-state-v1', JSON.stringify(state)); } catch {} saveDraft(); });
  } catch (error) {
    $('draft-status').textContent = 'Could not open editor'; showToast('The editor could not load. Refresh this page to try again.'); console.error(error);
  }
}
initialize();
