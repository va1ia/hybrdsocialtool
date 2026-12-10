// Videos stay in memory for the lifetime of the current tab.
export const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 300;

export function exportSize(width, height) {
  const scale = Math.min(1, 1920 / Math.max(width, height));
  return { width: Math.max(2, Math.round(width * scale / 2) * 2), height: Math.max(2, Math.round(height * scale / 2) * 2) };
}
export function mp4Type(recorder = globalThis.MediaRecorder, muted = false) {
  const types = muted ? ['video/mp4;codecs=avc1.42E028', 'video/mp4']
    : ['video/mp4;codecs=avc1.42E028,mp4a.40.2', 'video/mp4'];
  return types.find(type => recorder?.isTypeSupported(type)) || null;
}
function waitFor(target, event, signal, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer); target.removeEventListener(event, done); target.removeEventListener('error', fail); signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolve();
    };
    const done = () => finish();
    const fail = () => finish(new Error(target.error?.code === 4 || target.error?.code === 3
      ? 'This browser could not decode the video. Re-export it as MP4 with H.264 video and AAC audio, or try another browser.'
      : 'This video could not be read. Make sure the file is fully downloaded, then try an MP4 with H.264 video and AAC audio.'));
    const abort = () => finish(signal.reason || new DOMException('Cancelled', 'AbortError'));
    const timer = setTimeout(() => finish(new Error('The video did not finish opening within 60 seconds. Make sure it is fully downloaded, or re-export it as MP4 with H.264 video.')), timeout);
    target.addEventListener(event, done, { once: true }); target.addEventListener('error', fail, { once: true }); signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}
export function disposeVideo(video) {
  video.pause(); video.removeAttribute('src'); video.load(); video.remove();
}
export async function loadVideo(url, signal, onProgress = () => {}) {
  const video = document.createElement('video');
  video.playsInline = true; video.preload = 'auto'; video.muted = true; video.className = 'video-source'; video.setAttribute('aria-hidden', 'true');
  document.body.append(video);
  // Buffered ranges describe actual available media, not elapsed time or estimated bytes.
  const reportProgress = () => {
    const ranges = video.buffered;
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !ranges?.length) return onProgress(null);
    let buffered = 0;
    for (let i = 0; i < ranges.length; i++) {
      buffered += Math.max(0, Math.min(video.duration, ranges.end(i)) - Math.max(0, ranges.start(i)));
    }
    onProgress(Math.min(1, buffered / video.duration));
  };
  const progressEvents = ['loadedmetadata', 'durationchange', 'progress', 'loadeddata'];
  for (const event of progressEvents) video.addEventListener(event, reportProgress);
  const ready = waitFor(video, 'loadeddata', signal);
  video.src = url; video.load();
  try {
    await ready;
    if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) || video.duration <= 0) throw new Error('This video has no readable duration or dimensions. Try an H.264 MP4.');
    if (video.duration > MAX_VIDEO_SECONDS) throw new Error('Choose a video up to 5 minutes long. Trim it before uploading.');
    return video;
  } catch (error) { disposeVideo(video); throw error; }
  finally { for (const event of progressEvents) video.removeEventListener(event, reportProgress); }
}
export async function recordVideo({ url, muted, draw, signal, onProgress, outputDuration = duration => duration }) {
  const mimeType = mp4Type(undefined, muted);
  if (!mimeType || !HTMLCanvasElement.prototype.captureStream) throw new Error('MP4 export is unavailable in this browser. Try the latest Safari or Chrome.');
  let video, audio, source, destination, stream, recorder, animation, watchdog, result;
  const chunks = [];
  const canvas = document.createElement('canvas');
  // Resume audio inside the Save gesture before waiting on video loading.
  try {
    if (!muted) {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) throw new Error('Audio export is unavailable in this browser. Try another browser or mute the video.');
      audio = new Audio(); await audio.resume();
      if (audio.state !== 'running') throw new Error('Audio could not start. Try saving again.');
    }
    video = await loadVideo(url, signal);
    const size = exportSize(video.videoWidth, video.videoHeight);
    const totalDuration = Math.max(video.duration, outputDuration(video.duration));
    let tailStart = null;
    draw(canvas, video, size, 0);
    stream = canvas.captureStream(30);
    if (!muted) {
      source = audio.createMediaElementSource(video); destination = audio.createMediaStreamDestination(); source.connect(destination);
      for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
      video.muted = false;
    }
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000, audioBitsPerSecond: 128000 });
    let finished = false, settled = false;
    const stopped = new Promise((resolve, reject) => {
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        if (settled) return;
        settled = true;
        if (!video.ended || !finished) reject(new Error('The encoder stopped before the video finished. Please try again.'));
        else resolve();
      };
      recorder.onerror = () => fail(new Error('Video encoding failed. Try a smaller video or another browser.'));
      result = { resolve, reject };
    });
    // Attach a handler before playback so a synchronous playback failure cannot leave a rejected promise unhandled.
    stopped.catch(() => {});
    function fail(error) {
      if (settled) return;
      settled = true; finished = true; result.reject(error);
      if (recorder.state !== 'inactive') recorder.stop();
    }
    const abort = () => fail(signal.reason || new DOMException('Cancelled', 'AbortError'));
    const visibility = () => { if (document.hidden) fail(new Error('Export stopped because the page was hidden. Keep it visible and try again.')); };
    const mediaError = () => fail(new Error('Video playback failed during export. Try an H.264 MP4.'));
    const tick = () => {
      if (finished || signal.aborted) return;
      const time = tailStart === null ? video.currentTime : Math.min(totalDuration, video.duration + (performance.now() - tailStart) / 1000);
      try { draw(canvas, video, size, time); onProgress(Math.min(99, time / totalDuration * 100)); }
      catch (error) { fail(error); return; }
      if (tailStart !== null && time >= totalDuration) { finished = true; if (recorder.state !== 'inactive') recorder.stop(); return; }
      animation = requestAnimationFrame(tick);
    };
    signal.addEventListener('abort', abort, { once: true });
    document.addEventListener('visibilitychange', visibility);
    video.addEventListener('error', mediaError);
    video.onended = () => {
      if (finished) return;
      if (totalDuration > video.duration) { tailStart = performance.now(); return; }
      try { draw(canvas, video, size, video.duration); } catch (error) { fail(error); return; }
      finished = true;
      if (recorder.state !== 'inactive') recorder.stop();
    };
    try {
      if (signal.aborted) throw signal.reason;
      if (document.hidden) throw new Error('Keep this page visible while exporting.');
      recorder.start(1000);
      watchdog = setTimeout(() => fail(new Error('Export timed out. Try a shorter video and keep this page visible.')), (totalDuration + 45) * 1000);
      await video.play(); tick(); await stopped;
      if (signal.aborted) throw signal.reason;
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
      if (!blob.size) throw new Error('The video export was empty. Please try again.');
      onProgress(100); return { blob, ...size };
    } finally {
      finished = true; signal.removeEventListener('abort', abort); document.removeEventListener('visibilitychange', visibility); video.removeEventListener('error', mediaError);
    }
  } finally {
    clearTimeout(watchdog); cancelAnimationFrame(animation);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (recorder) { recorder.ondataavailable = null; recorder.onstop = null; recorder.onerror = null; }
    stream?.getTracks().forEach(track => track.stop());
    source?.disconnect(); destination?.disconnect();
    if (video) disposeVideo(video);
    if (audio) await audio.close().catch(() => {});
    chunks.length = 0;
  }
}
