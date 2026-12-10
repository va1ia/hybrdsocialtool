import { defaults, restoreState, shuffleStyle, clampCrop, WIDTH, HEIGHT } from './model.js';
import { loadImage, loadArt, render as renderBase } from './render.js';
import { readRecord, writeRecord, deleteRecord } from './storage.js';
import { apiURL } from './paths.js';
import { loadVideo, disposeVideo, recordVideo, mp4Type, exportSize, MAX_VIDEO_BYTES } from './video.js';

import { loadLogoAnimation, animationTimeline } from './logo-animation.js';

const $ = id => document.getElementById(id);
const names = { center: 'Logo center', top: 'Logo top', bottom: 'Logo bottom', archive: 'Archive', animation: 'Logo animation' };
const icons = { upload: '65242.svg', shuffle: '03fa7.svg', preview: '202e0.svg', next: '20dbf.svg', back: '8c30f.svg', save: 'ad399.svg', refresh: '216e9.svg' };
let state = defaults();
let art, photo, photoURL = null, profile = null;
let video = null, videoAnimation = null, exportController = null, uploadRevision = 0, mediaLoadController = null;
let syncBusy = false, toastTimer;
let tailTime = null, tailPlaying = false, tailAnchor = 0;
let cropDraft = null;
let templateCanvases = [];
const output = document.createElement('canvas');
const imageAttributes = filename => `./assets/${filename}`;
function iconHTML(name) {
  const icon = `<img src="${imageAttributes(icons[name])}" alt="">`;
  return `<span class="action-icon" aria-hidden="true">${icon}</span>`;
}
function escapeHTML(text) { return String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function showToast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500); }
function showMediaStatus(message = '', error = false) {
  const status = $('media-status'); status.textContent = message; status.hidden = !message;
  status.dataset.state = error ? 'error' : 'loading';
  $('media-load-progress').hidden = true;
}
function showMediaProgress(ratio) {
  const measured = ratio !== null;
  showMediaStatus(measured ? `Opening video… ${Math.floor(ratio * 100)}% buffered.` : 'Opening video… Waiting for video data.');
  const progress = $('media-load-progress');
  progress.value = ratio ?? 0; progress.hidden = false;
  progress.setAttribute('aria-valuetext', measured ? `${Math.floor(ratio * 100)}% buffered` : 'Waiting for video data');
}
function persist() {
  const settings = { ...state, imageKind: 'empty', crop: { ...defaults().crop } };
  try { localStorage.setItem('hybrd-state-v1', JSON.stringify(settings)); } catch { /* Media is intentionally never persisted. */ }
}
function timeLabel(seconds) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
function previewDuration() { return video ? (state.template === 'animation' ? animationTimeline(video.duration).duration : video.duration) : 0; }
function playhead() { return tailTime ?? video?.currentTime ?? 0; }
function render(canvas, design, source, assets, pixels = 1000, overlays = true, pixelHeight = null) {
  const frameState = source === video && design.template === 'animation' && design.animationTime === undefined ? { ...design, animationTime: playhead() } : design;
  return renderBase(canvas, frameState, source, assets, pixels, overlays, pixelHeight);
}
function updateVideoControls() {
  $('video-controls').hidden = !video;
  $('crop-button').hidden = Boolean(video);
  if (!video) return;
  const playLabel = !video.paused || tailPlaying ? 'Pause' : 'Play';
  const playButton = $('video-play');
  // Preserve the pointer target between mousedown and mouseup while frames redraw.
  if (playButton.getAttribute('aria-label') !== playLabel) {
    playButton.setAttribute('aria-label', playLabel); playButton.title = playLabel;
    playButton.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${playLabel === 'Play' ? '<path d="m8 5 11 7-11 7Z" fill="currentColor"/>' : '<path d="M7 5h4v14H7zm6 0h4v14h-4z" fill="currentColor"/>'}</svg>`;
  }
  $('video-muted').checked = video.muted;
  $('video-seek').max = previewDuration(); $('video-seek').value = playhead();
  $('video-time').textContent = `${timeLabel(playhead())} / ${timeLabel(previewDuration())}`;
  $('video-info').textContent = `${video.videoWidth} × ${video.videoHeight}`;
  $('video-support').textContent = mp4Type(undefined, video.muted) ? '' : 'MP4 export is unavailable in this browser. Try the latest Safari or Chrome.';
}
function drawVideoFrame() {
  if (!video || !art) return;
  if (state.step !== 'preview') render($('artwork'), state, video, art);
  const canvas = document.querySelector('#instagram-post .video-post-canvas');
  if (canvas) render(canvas, state, video, art, 600);
  updateVideoControls();
}
function pausePlayback() {
  tailPlaying = false; cancelAnimationFrame(videoAnimation); video?.pause(); updateVideoControls();
}
function animateVideo() {
  cancelAnimationFrame(videoAnimation);
  const tick = () => {
    if (!video || (video.paused && !tailPlaying)) return;
    if (tailPlaying) {
      tailTime = Math.min(previewDuration(), (performance.now() - tailAnchor) / 1000);
      if (tailTime >= previewDuration()) tailPlaying = false;
    }
    drawVideoFrame();
    if (!video.paused || tailPlaying) videoAnimation = requestAnimationFrame(tick);
  };
  tick();
}
function releaseMedia() {
  cancelAnimationFrame(videoAnimation);
  if (video) disposeVideo(video);
  video = null; photo = null; tailTime = null; tailPlaying = false;
  if (photoURL) URL.revokeObjectURL(photoURL);
  photoURL = null;
}
function confirmLandscape() {
  return new Promise(resolve => {
    const dialog = $('landscape-dialog');
    const done = value => { dialog.close(); resolve(value); };
    $('landscape-continue').onclick = () => done(true); $('landscape-cancel').onclick = () => done(false);
    dialog.oncancel = event => { event.preventDefault(); done(false); }; dialog.showModal();
  });
}
async function saveVideo() {
  if (!video || exportController) return;
  pausePlayback();
  const controller = new AbortController(); exportController = controller;
  const dialog = $('export-dialog'); $('export-progress').value = 0;
  $('export-status').textContent = 'Preparing…'; dialog.showModal();
  const cancel = () => controller.abort(new DOMException('Export cancelled', 'AbortError'));
  $('export-cancel').onclick = cancel; dialog.oncancel = event => { event.preventDefault(); cancel(); };
  const snapshot = structuredClone(state);
  const beforeUnload = event => { event.preventDefault(); event.returnValue = ''; };
  window.addEventListener('beforeunload', beforeUnload);
  try {
    const { blob, width, height } = await recordVideo({ url: photoURL, muted: video.muted, signal: controller.signal,
      outputDuration: duration => snapshot.template === 'animation' ? animationTimeline(duration).duration : duration,
      draw: (canvas, source, size, time) => renderBase(canvas, { ...snapshot, animationTime: time }, source, art, size.width, true, size.height),
      onProgress: percent => { $('export-progress').value = percent; $('export-status').textContent = percent === 100 ? 'Finishing…' : `Exporting · ${Math.floor(percent)}%`; }
    });
    downloadFile(new File([blob], `hybrd-${state.template}-${new Date().toISOString().slice(0, 10)}.mp4`, { type: 'video/mp4' }));
    showToast(`MP4 saved · ${width} × ${height} px`);
  } catch (error) { showToast(error.name === 'AbortError' ? 'Export cancelled. Your video is still ready to edit.' : error.message || 'Video export failed. Please try again.'); }
  finally { window.removeEventListener('beforeunload', beforeUnload); dialog.close(); exportController = null; drawVideoFrame(); }
}
function downloadFile(file) {
  const url = URL.createObjectURL(file); const link = document.createElement('a'); link.href = url; link.download = file.name;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function segments(id, key, entries) {
  const parent = $(id); parent.replaceChildren();
  parent.style.setProperty('--segment-count', entries.length);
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
  for (const [id, key] of [['stroke-control', 'stroke'], ['color-control', 'color'], ['text-control', 'textMode'], ['position-control', 'archivePosition'], ['sentence-position-control', 'sentencePosition'], ['preview-tabs', 'previewTab']]) {
    const parent = $(id), buttons = [...parent.querySelectorAll('button')];
    for (const button of buttons) button.setAttribute('aria-pressed', String(state[key] === button.dataset.value));
    parent.style.setProperty('--selected-index', Math.max(0, buttons.findIndex(button => state[key] === button.dataset.value)));
  }
}
function updateControls() {
  updateSegments();
  const archive = state.template === 'archive', animation = state.template === 'animation';
  $('archive-options').hidden = !archive; $('event-options').hidden = archive || animation;
  $('stroke-row').hidden = state.template === 'center' || animation;
  $('gradient-row').hidden = animation || (!archive && state.textMode === 'none');
  $('gradient-toggle').setAttribute('aria-checked', String(state.gradient));
  $('tag-fields').hidden = state.textMode !== 'tags'; $('sentence-field').hidden = state.textMode !== 'sentence';
  $('sentence-position-row').hidden = state.template !== 'center' || state.textMode !== 'sentence';
  const bindings = { 'left-text': 'left', 'center-text': 'center', 'right-text': 'right', 'sentence-text': 'sentence', 'archive-text': 'archiveText' };
  for (const [id, key] of Object.entries(bindings)) if ($(id).value !== state[key]) $(id).value = state[key];
}
function drawAll() {
  if (!art) return;
  render($('artwork'), state, photo, art);
  for (const { canvas, template, button } of templateCanvases) {
    render(canvas, { ...state, template, ...(template === 'animation' ? { animationTime: Number.MAX_SAFE_INTEGER } : {}) }, photo, art, 300);
    button.classList.toggle('selected', state.template === template);
    button.setAttribute('aria-pressed', String(state.template === template));
    button.querySelector('.selection').innerHTML = state.template === template ? '<img src="./assets/ff0ab.svg" alt="">' : '';
  }
  $('crop-button').disabled = !photo || Boolean(video);
  updateVideoControls();
  if (state.step === 'preview') renderPreview();
}
function toolbar() {
  const actions = state.step === 'templates'
    ? [['upload', 'Upload'], ['shuffle', 'Shuffle'], ['preview', 'Preview'], ['next', 'Next']]
    : state.step === 'customize'
      ? [['back', 'Back'], ['shuffle', 'Shuffle'], ['preview', 'Preview'], ['save', 'Save']]
      : [['back', 'Back'], ['shuffle', 'Shuffle'], ['refresh', syncBusy ? 'Refreshing' : 'Refresh'], ['save', 'Save']];
  $('toolbar').replaceChildren();
  for (const [name, label] of actions) {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'action-button' + (['next', 'save'].includes(name) ? ' primary' : '');
    button.innerHTML = iconHTML(name) + `<span class="action-label">${label}</span>`; button.dataset.action = name;
    button.setAttribute('aria-label', name === 'refresh' ? 'Refresh preview data' : label);
    button.disabled = (name === 'refresh' && syncBusy) || (name === 'save' && (!photo || (state.template === 'animation' && !video)));
    button.onclick = () => action(name); $('toolbar').append(button);
  }
  // Upload remains available on the editor while Shuffle keeps its toolbar slot.
  if (state.step === 'customize') {
    const upload = document.createElement('button'); upload.type = 'button'; upload.className = 'text-button';
    upload.id = 'change-photo'; upload.textContent = photo ? 'Change media' : 'Upload photo or video'; upload.onclick = () => action('upload');
    $('art-meta-upload')?.remove();
    const wrapper = document.createElement('span'); wrapper.id = 'art-meta-upload'; wrapper.append(upload);
    $('art-section').querySelector('.art-meta').append(wrapper);
  } else { $('art-meta-upload')?.remove();  }
}
function showStep(step) {
  state.step = step; $('app').classList.toggle('preview-mode', step === 'preview'); $('app').classList.toggle('customize-mode', step === 'customize');
  $('art-section').hidden = step === 'preview'; $('templates-panel').hidden = step !== 'templates';
  $('customize-panel').hidden = step !== 'customize'; $('preview-panel').hidden = step !== 'preview';
  toolbar(); updateControls(); drawAll(); persist();
  window.scrollTo({ top: 0, behavior: 'instant' });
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
async function action(name) {
  if (!art || exportController) return;
  if (name === 'back') {
    if (state.step === 'preview') return showStep('customize');
    const keep = await askKeep(); if (keep === null) return;
    if (!keep) resetSettings(); showStep('templates');
  }
  if (name === 'upload') {
    $('file-input').value = ''; $('file-input').click();
  }
  if (name === 'shuffle') {
    pausePlayback(); tailTime = null;
    state = shuffleStyle(state); updateControls(); drawAll(); toolbar(); persist();
  }
  if (name === 'next') showStep('customize');
  if (name === 'preview') showStep('preview');
  if (name === 'refresh') refreshProfile();
  if (name === 'save') { if (video) await saveVideo(); else await exportJPEG(); }
}
function buildTemplates() {
  for (const template of ['center', 'top', 'bottom', 'archive', 'animation']) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'template-card';
    button.setAttribute('aria-label', names[template] + ' template');
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
    const selection = document.createElement('span'); selection.className = 'selection'; selection.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span'); label.className = 'template-name'; label.textContent = names[template];
    button.append(canvas, selection, label);
    button.onclick = () => { pausePlayback(); tailTime = null; state.template = template; if (template === 'animation') state.color = 'white'; updateControls(); drawAll(); toolbar(); persist(); };
    $(template === 'animation' ? 'animation-templates' : template === 'archive' ? 'archive-templates' : 'event-templates').append(button);
    templateCanvases.push({ button, canvas, template });
  }
  for (const id of ['event-templates', 'archive-templates', 'animation-templates']) {
    const group = $(id);
    for (const label of group.querySelectorAll('.template-name')) label.hidden = group.children.length < 2;
  }
}
async function fileChanged(event) {
  const file = event.target.files[0]; if (!file || exportController) return;
  const revision = ++uploadRevision;
  mediaLoadController?.abort();
  const controller = new AbortController(); mediaLoadController = controller;
  const videoFile = file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
  if (file.size > (videoFile ? MAX_VIDEO_BYTES : 40 * 1024 * 1024)) {
    mediaLoadController = null;
    return showMediaStatus(videoFile ? 'Choose a video up to 250 MB.' : 'Choose an image smaller than 40 MB.', true);
  }
  if (videoFile) showMediaProgress(null); else showMediaStatus('Opening image…');
  let url = URL.createObjectURL(file), decoded;
  try {
    if (videoFile) {
      decoded = await loadVideo(url, controller.signal, ratio => {
        if (revision === uploadRevision && !controller.signal.aborted) showMediaProgress(ratio);
      });
      if (revision !== uploadRevision || exportController) return;
      if (decoded.videoWidth > decoded.videoHeight && !await confirmLandscape()) return;
    } else {
      decoded = await loadImage(url);
      const longest = Math.max(decoded.naturalWidth, decoded.naturalHeight);
      if (longest > 3200) {
        const canvas = document.createElement('canvas'); const factor = 3200 / longest;
        canvas.width = Math.round(decoded.naturalWidth * factor); canvas.height = Math.round(decoded.naturalHeight * factor);
        const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(decoded, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .96));
        if (!blob) throw new Error('This image could not be processed. Try a smaller JPEG.');
        URL.revokeObjectURL(url); url = URL.createObjectURL(blob); decoded = await loadImage(url);
      }
    }
    if (revision !== uploadRevision || exportController) return;
    releaseMedia(); photoURL = url; photo = decoded;
    if (videoFile) {
      video = decoded; video.muted = false;
      video.onplay = animateVideo;
      video.onpause = () => { if (!tailPlaying) cancelAnimationFrame(videoAnimation); drawVideoFrame(); };
      video.onseeked = drawVideoFrame; video.onended = () => {
        if (tailTime !== null) return drawVideoFrame();
        if (state.template === 'animation' && previewDuration() > video.duration) { tailTime = video.duration; tailPlaying = true; tailAnchor = performance.now() - tailTime * 1000; animateVideo(); }
        else drawVideoFrame();
      };
      video.onerror = () => showMediaStatus('This video could not be played. Re-export it as MP4 with H.264 video and AAC audio, or try another browser.', true);
    }
    state.imageKind = 'upload'; state.crop = { zoom: 1, x: 0, y: 0, angle: 0 };
    // Invalidate only the custom post when switching between image and video.
    renderedPostProfile = undefined;
    showMediaStatus();
    drawAll(); updateControls(); toolbar(); persist();
    if (!videoFile) openCrop();
  } catch (error) {
    if (revision === uploadRevision && error.name !== 'AbortError') showMediaStatus(error.message || 'This media format is not supported. Try a JPEG or MP4 with H.264 video.', true);
  } finally {
    if (url !== photoURL) { if (videoFile && decoded) disposeVideo(decoded); URL.revokeObjectURL(url); }
    if (revision === uploadRevision) { mediaLoadController = null; if ($('media-status').dataset.state === 'loading') showMediaStatus(); }
  }
}
async function exportJPEG() {
  if (!photo) return showToast('Upload a photo before saving.');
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
    showToast('JPEG saved · 1000 × 1250 px');
  } catch (error) { showToast(error.message); }
}
function croppedArtwork() { render(output, state, photo, art, 1000); return output.toDataURL('image/jpeg', .94); }
function avatar() { return profile?.avatar ? cachedImage(profile.avatar) : './assets/60487.svg'; }
function cachedImage(url) { return profile?.images?.[url] || (profile?.imageKeys?.[url] ? apiURL('/api/cached-image/' + profile.imageKeys[url]) : `${apiURL('/api/image')}?url=${encodeURIComponent(url)}`); }
function instagramIcon(name) {
  const paths = {
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
    search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
    add: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 7v10M7 12h10"/>',
    reels: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M3 9h18M8 3l4 6m3-6 4 6"/><path d="m10 12 5 3-5 3Z"/>',
    chevron: '<path d="m7 10 5 5 5-5"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}
function instagramBottomNav(avatarURL) {
  return `<div class="ig-bottom-nav" aria-hidden="true">${instagramIcon('home')}${instagramIcon('search')}${instagramIcon('add')}${instagramIcon('reels')}<img src="${escapeHTML(avatarURL)}" class="ig-nav-avatar" alt=""></div>`;
}
let renderedMainProfile, renderedPostProfile, renderedPostCaption;
function renderPreview() {
  const main = state.previewTab === 'main'; $('instagram-main').hidden = !main; $('instagram-post').hidden = main;
  updateSyncStatus();
  const dataURL = croppedArtwork();
  const count = value => value === null || value === undefined ? '—' : typeof value === 'number' ? value.toLocaleString('en-US') : value;
  const avatarURL = profile?.images?.[profile?.avatar] || avatar();
  const avatarHTML = `<img class="ig-avatar" src="${escapeHTML(avatarURL)}" alt="HYBRD profile picture">`;
  const navigation = instagramBottomNav(avatarURL);
  if (main) {
    const customImage = $('instagram-main').querySelector('.new-post img');
    if (renderedMainProfile === profile && customImage) {
      customImage.src = dataURL;
      return;
    }
    renderedMainProfile = profile;
    const media = profile?.media || [];
    const tiles = media.slice(0, 11).map(item => `<div class="ig-grid-tile"><img loading="lazy" src="${escapeHTML(cachedImage(item.thumbnail))}" alt="Existing Instagram post${item.pinned ? ' (pinned)' : ''}"></div>`).join('');
    const placeholders = Array.from({ length: Math.max(0, 5 - media.length) }, () => '<div class="ig-grid-tile ig-unavailable" aria-label="Existing post unavailable"></div>').join('');
    $('instagram-main').innerHTML = `<div class="ig-profile-heading"><span class="ig-account-name">hybrd.studios ${instagramIcon('chevron')}</span><span class="ig-heading-icons" aria-hidden="true">${instagramIcon('add')}<img src="./assets/2d0ad.svg" alt=""></span></div>
      <div class="ig-account-row">${avatarHTML}<div class="ig-stats"><div><strong>${escapeHTML(count(profile?.posts))}</strong><span>posts</span></div><div><strong>${escapeHTML(count(profile?.followers))}</strong><span>followers</span></div><div><strong>${escapeHTML(count(profile?.following))}</strong><span>following</span></div></div></div>
      <div class="ig-bio"><div class="ig-name">${escapeHTML(profile?.name || 'HYBRD')}</div>${profile?.bio ? escapeHTML(profile.bio) : ''}${profile?.website ? `<a href="${escapeHTML(profile.website)}" target="_blank" rel="noopener noreferrer">${escapeHTML(profile.website.replace(/^https?:\/\//, ''))}</a>` : ''}</div>
      <div class="ig-buttons" aria-hidden="true"><span>Follow</span><span>Message</span><span class="ig-suggested">${instagramIcon('chevron')}</span></div>
      <div class="ig-tabs" aria-hidden="true"><span class="ig-tab-active"><img src="./assets/8776c.svg" alt=""></span><span><img src="./assets/9ed5c.svg" alt=""></span><span><img src="./assets/b4202.svg" alt=""></span></div>
      <div class="ig-grid"><button class="ig-grid-tile new-post" type="button" aria-label="Open new post"><img src="${dataURL}" alt="Your image in the profile grid"></button>${tiles}${placeholders}</div>${navigation}`;
    $('instagram-main').querySelector('.new-post').onclick = () => {
      state.previewTab = 'post'; updateSegments(); renderPreview(); persist();
    };
  } else {
    const customImage = $('instagram-post').querySelector('.ig-post-image img');
    const videoCanvas = video && $('instagram-post').querySelector('.video-post-canvas');
    if (renderedPostProfile === profile && renderedPostCaption === state.caption && videoCanvas) { render(videoCanvas, state, video, art, 600); return; }
    if (renderedPostProfile === profile && renderedPostCaption === state.caption && customImage && !video) {
      customImage.src = dataURL;
      return;
    }
    renderedPostProfile = profile; renderedPostCaption = state.caption;
    $('instagram-post').innerHTML = `<div class="ig-detail-nav"><button class="ig-detail-back" aria-label="Back to profile" type="button"><img src="./assets/8c30f.svg" alt=""></button><div><span class="ig-detail-account">HYBRD.STUDIOS</span><strong>Posts</strong></div><span class="ig-nav-spacer"></span></div>
      <div class="ig-post-heading">${avatarHTML}<div class="account">hybrd.studios</div><span class="ig-post-menu" aria-hidden="true">${instagramIcon('more')}</span></div>
      <div class="ig-post-image">${video ? '<canvas class="video-post-canvas" aria-label="Your video with HYBRD effects"></canvas>' : `<img src="${dataURL}" alt="Your full image in the post preview">`}</div>
      <div class="ig-post-actions" aria-hidden="true"><img src="./assets/f6e7d.svg" alt=""><img src="./assets/216f4.svg" alt=""><img src="./assets/5a012.svg" alt=""><img src="./assets/026c7.svg" alt=""></div>
      ${state.caption ? `<div class="ig-caption"><strong>hybrd.studios</strong> ${escapeHTML(state.caption)}</div>` : ''}${navigation}`;
    if (video) render($('instagram-post').querySelector('.video-post-canvas'), state, video, art, 600);
    $('instagram-post').querySelector('.ig-detail-back').onclick = () => {
      state.previewTab = 'main'; updateSegments(); renderPreview(); persist();
    };
  }
  for (const element of document.querySelectorAll('.instagram img')) element.onerror = () => {
    if (element.classList.contains('ig-avatar') || element.classList.contains('ig-nav-avatar')) { element.onerror = null; element.src = './assets/60487.svg'; }
    else if (element.closest('.ig-grid-tile')) { element.replaceWith(Object.assign(document.createElement('span'), { className: 'ig-unavailable' })); }
  };
}
function updateSyncStatus() {
  const status = $('sync-status');
  const refreshedAt = profile?.fetchedAt ? new Date(profile.fetchedAt) : null;
  const validDate = refreshedAt && Number.isFinite(refreshedAt.getTime());
  const date = validDate ? refreshedAt.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : '';
  status.innerHTML = `<strong>Last refreshed: ${date ? `<time datetime="${escapeHTML(refreshedAt.toISOString())}">${escapeHTML(date)}</time>` : 'Never'}</strong>`;

}
async function refreshProfile() {
  if (syncBusy) return; syncBusy = true; toolbar(); updateSyncStatus();
  try {
    let response = await fetch(apiURL('/api/profile/refresh'), { method: 'POST', headers: { 'X-HYBRD-Refresh': '1' }, cache: 'no-store', signal: AbortSignal.timeout(25000) });
    const deadline = Date.now() + 150000;
    while (response.status === 202 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      response = await fetch(apiURL('/api/profile/status'), { cache: 'no-store', signal: AbortSignal.timeout(60000) });
    }
    if (!response.ok || response.status === 202) {
      const message = await response.json().catch(() => ({}));
      throw new Error(message.error || 'Refresh is taking longer than expected. Your saved preview is still available.');
    }
    const next = await response.json(); if (next.username !== 'hybrd.studios') throw new Error('The profile response could not be verified.');
    next.images = {};
    await Promise.allSettled([next.avatar, ...(next.media || []).slice(0, 11).map(item => item.thumbnail)].filter(Boolean).map(async url => {
      const response = await fetch(next.imageKeys?.[url] ? apiURL('/api/cached-image/' + next.imageKeys[url]) : `${apiURL('/api/image')}?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) return;
      const blob = await response.blob(); if (blob.size > 5 * 1024 * 1024) return;
      const dataURL = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => resolve(null); reader.readAsDataURL(blob); });
      if (dataURL) next.images[url] = dataURL;
    }));
    profile = next;
    try { await writeRecord('profile', next); } catch { showToast('Profile refreshed. This browser could not cache it for later.'); }
  } catch (error) { showToast(error.message || 'Could not refresh. Your last saved preview is still available.'); }
  finally { syncBusy = false; toolbar(); if (state.step === 'preview') renderPreview(); }
}
async function loadSharedProfile() {
  try {
    const response = await fetch(apiURL('/api/profile'), { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return;
    const next = await response.json();
    if (next.username !== 'hybrd.studios' || !next.fetchedAt || (profile?.fetchedAt && next.fetchedAt <= profile.fetchedAt)) return;
    if (syncBusy) return;
    profile = next;
    await writeRecord('profile', next).catch(() => {});
    if (state.step === 'preview') renderPreview();
  } catch { /* The local snapshot remains available when shared storage is offline. */ }
}
function openCrop() {
  if (video) return;
  if (!photo) return showToast('Upload a photo to adjust the crop.');
  cropDraft = { ...state.crop }; $('crop-dialog').showModal(); drawCrop();
}
function drawCrop() {
  cropDraft = clampCrop(cropDraft, photo.naturalWidth, photo.naturalHeight);
  $('rotation').value = cropDraft.angle;
  const angle = Math.abs(cropDraft.angle) < .05 ? 0 : Math.round(cropDraft.angle * 10) / 10;
  $('rotation-value').textContent = `${angle > 0 ? '+' : ''}${angle}°`;
  $('rotation').setAttribute('aria-valuetext', `${angle} degrees`);
  render($('crop-canvas'), { ...state, crop: cropDraft }, photo, art, 1000, false);
}
function finishCrop(save) {
  if (save) { state.crop = { ...cropDraft }; persist(); drawAll(); }
  cropDraft = null; pointers.clear(); $('crop-dialog').close();
}
function zoomAt(value, x = WIDTH / 2, y = HEIGHT / 2) {
  const zoom = Math.max(1, Math.min(6, value)); const factor = zoom / cropDraft.zoom;
  cropDraft = { ...cropDraft, zoom, x: x - WIDTH / 2 - (x - WIDTH / 2 - cropDraft.x) * factor,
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
  $('rotation').oninput = event => { cropDraft.angle = Number(event.target.value); drawCrop(); };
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
    await deleteRecord('draft').catch(() => {});
    profile = await readRecord('profile').catch(() => null);
    art = await loadArt(); art.logoAnimation = await loadLogoAnimation();
    state.imageKind = 'empty'; state.crop = { ...defaults().crop };
    buildTemplates();
    segments('stroke-control', 'stroke', [['lined', 'Lined'], ['filled', 'Filled']]);
    segments('color-control', 'color', [['white', 'White'], ['black', 'Black']]);
    segments('text-control', 'textMode', [['none', 'No text'], ['tags', 'Tag text'], ['sentence', 'Sentences']]);
    segments('sentence-position-control', 'sentencePosition', [['center', 'Center'], ['bottom', 'Bottom']]);
    segments('position-control', 'archivePosition', [['top', 'Top'], ['center', 'Center']]);
    segments('preview-tabs', 'previewTab', [['main', 'Main'], ['post', 'Post']]);
    for (const [id, key] of Object.entries({ 'left-text': 'left', 'center-text': 'center', 'right-text': 'right', 'sentence-text': 'sentence', 'archive-text': 'archiveText' })) {
      $(id).oninput = event => { state[key] = event.target.value; drawAll(); persist(); };
    }
    $('gradient-toggle').onclick = () => { state.gradient = !state.gradient; updateControls(); drawAll(); persist(); };
    $('video-play').onclick = async () => {
      if (!video || exportController) return;
      try {
        if (!video.paused || tailPlaying) return pausePlayback();
        if (playhead() >= previewDuration() - .001) { tailTime = null; video.currentTime = 0; }
        if (tailTime !== null && tailTime >= video.duration) { tailPlaying = true; tailAnchor = performance.now() - tailTime * 1000; animateVideo(); }
        else await video.play();
      }
      catch { showToast('Playback could not start. Try an H.264 MP4.'); }
    };
    $('video-seek').oninput = event => { if (video && !exportController) {
      const time = Number(event.target.value), wasPlaying = !video.paused || tailPlaying;
      pausePlayback();
      if (time >= video.duration && previewDuration() > video.duration) { tailTime = time; video.currentTime = video.duration; if (wasPlaying && time < previewDuration()) { tailPlaying = true; tailAnchor = performance.now() - time * 1000; animateVideo(); } }
      else { tailTime = null; video.currentTime = Math.min(time, video.duration); if (wasPlaying) video.play().catch(() => showToast('Playback could not start.')); }
      drawVideoFrame();
    } };
    $('video-muted').onchange = event => { if (video) { video.muted = event.target.checked; updateVideoControls(); } };
    $('file-input').onchange = fileChanged; attachCrop(); showStep(state.step); loadSharedProfile();
    document.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button && !button.matches('.new-post, .segments button, .switch') && !button.disabled && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        button.animate([{ filter: 'brightness(1.45)' }, { filter: 'brightness(1)' }], { duration: 220 });
      }
    });
    window.addEventListener('pagehide', () => { persist(); video?.pause(); exportController?.abort(new DOMException('Page closed', 'AbortError')); });
  } catch (error) {
    showToast('The editor could not load. Refresh this page to try again.'); console.error(error);
  }
}
initialize();
