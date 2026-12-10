# Video upload branch

Video files are selected locally, with no media upload to a server. They keep their original aspect ratio and receive the same fixed HYBRD logo, text and gradient throughout playback. Landscape inputs ask for confirmation; cancelling leaves the previous media intact. Videos have playback, seeking and a mute switch, with original audio on by default. There is no cover selector or timeline editing.

MP4 export uses browser MediaRecorder, canvas capture and Web Audio. H.264/AAC support is checked at runtime; unsupported browsers show an error instead of downloading a mislabeled WebM. Export runs in real time at up to 30 fps, with a maximum long edge of 1920 pixels, no upscaling, and even encoding dimensions (up to one pixel of aspect-ratio rounding). Inputs are limited to 250 MiB and five minutes. Export has progress, cancellation, timeout, playback/encoding failure handling and track/decoder/audio cleanup. Hiding the page stops export with a retry message to avoid saving frozen frames. Refresh/navigation warns during export.

Photo/video media is never saved in browser storage. Small text/style settings remain in localStorage; previous IndexedDB media drafts are removed on startup after migrating their settings if necessary. Profile cache remains independent. Replacing media releases the previous object URL and video decoder; uploaded images are not retained in the image asset cache.

## Validation — December 7, 2026

- Node tests cover existing photo rendering/crop/profile behavior plus original-ratio video geometry, MP4 capability detection, successful export cleanup, cancellation/retry and premature encoder shutdown.
- Browser checks in the desktop in-app browser: portrait 360×640, landscape 640×360 and HD portrait 1080×1920 produced playable MP4 files with matching dimensions and approximately four-second duration. Extracting the unmuted outputs' audio confirmed a nonzero test tone; muted output had no audio track.
- Editor UI verified: upload/play, live effect preview, cancel and retry, landscape cancel/continue, photo crop/JPEG export, switching media types, and refresh removing both photo/video with text/style settings retained and no IndexedDB media draft.
- Build, deployment artifact validation and Pages build pass.

Remaining before merging: real-device iPhone/Safari testing, representative phone MOV/HEVC/HDR clips and longer/larger videos. Support depends on the browser's decoder and MP4 encoder; this branch does not add server transcoding. Tests do not imply all input formats or devices are supported.

## Repeat browser checks locally

Run `npm run dev`. Temporarily copy `tests/browser-video.html` to `public/__video-check.html` and open `http://127.0.0.1:5173/__video-check.html`. Generate synthetic clips, upload them into the embedded editor, save, then inspect the generated file's dimensions, duration and audio. The harness captures the editor's download blob for inspection; it does not publish media or change production code. Remove the temporary public file before building. Keep the page visible while exporting.


## Logo animation ending — December 8, 2026

The template picker now includes **Logo animation**, using the existing HYBRD STUDIO black/white transparent animation. White is selected by default. Original motion frames were sampled at 30 fps into two alpha-mask sheets; one reusable tile applies the selected color. The complete logo group stays centered with preserved proportions. Event/Archive templates retain their existing full-length overlays.

The animation takes 76/30 seconds to settle, then holds its final frame for two seconds. On clips at least 4.533 seconds long, it starts at `source duration - 4.533`; all earlier frames have no template effects and the clip duration stays unchanged. Shorter clips start the logo at zero and continue on black after the source ends, through the same final two-second hold. Original audio ends with the source; no audio is repeated during the black extension. Preview playback, scrubbing and export share this timeline.

UI changes: fixed-width icon-only play/pause with accessible labels; source dimensions only; smaller export status text with extra top padding; removed session-storage footer. The Pages packager includes both video modules, and the Worker policy permits locally selected blob videos.

Browser verification: a 1.2-second test clip exported to approximately 4.54 seconds; sampled frames after the source ended had a black background and centered white logo. A seven-second clip exported to approximately 7.00 seconds with its original background through the ending. Playback preview advanced through the black extension to 4.533 seconds. Button width was 40 px, export status text 12 px and dialog top padding 30 px. No main merge or production publication was performed.


## Proportional editor frame

Removed the logo-ending hint from Customize. The gray editor stage now sizes naturally to the rendered canvas, with 20 px padding and a separate action row. Photo canvas, crop geometry and JPEG output are 4:5 (1000×1250); videos retain their source aspect ratio. Browser verification measured a 402×502.5 photo display and a 402×714.75 portrait-video display, both with 20 px top padding.


## Logo entrance correction

Rebuilt animation masks from the union of all motion-frame alpha bounds, with transparent padding; final-frame-only cropping had clipped the moving logo at the top. Every frame was checked for a minimum three-pixel transparent safety margin. The logo now descends from above over 0.9 seconds using smooth easing, with a starting displacement capped by 14% of frame height / half the settled logo height. Placement uses the settled content bounds, so padding does not alter the final centered size or position. Asset revision queries refresh previously cached masks. Browser frame samples at 0.15, 0.3, 0.45, 0.7, 0.9 and 2.6 seconds verified complete top contours and a clear descent; MP4 export passed. Rebuild masks with scripts/prepare-logo-animation.py and the original renderer path.


Entrance amplitude refined to exactly twice the original emblem travel: the existing source motion plus one matching additional displacement of `(200/3)/3176` of the settled logo width, using the original 0.7-second easing. The padded masks and final centered placement remain unchanged.

Final amplitude adjustment: doubled the previously approved two-times travel to four times the original, by adding three original displacements to the motion already embedded in the frames. Timing, settled size/position and clipping padding are unchanged.


## Video size limits — December 10, 2026

Retained the 250 MiB video input limit following user confirmation, with a persistent message for oversized selections. Removed the separate 160 MiB encoded-output cutoff so valid inputs are not rejected partway through export solely by that lower threshold. Photos retain their 40 MiB limit. The five-minute duration limit, output dimensions, progress/cancel behavior and resource cleanup remain unchanged. Video support still depends on browser codecs and available device memory.

Video selection now shows a persistent opening/error status instead of a short-lived toast. Decoder errors explain the H.264/AAC MP4 fallback; loading allows 60 seconds and replacing a pending selection aborts and disposes the previous decoder. These changes expose load/format failures; they do not provide transcoding for unsupported codecs.

The loading bar measures the sum of actual browser-buffered time ranges divided by source duration, updated on native media progress/metadata events. It excludes unbuffered gaps and never uses a timer, estimated percentage or animated placeholder. Before buffering is measurable it remains empty with “Waiting for video data.” The bar disappears when the first frame is ready for preview, when selection is cancelled, or when an error is shown. It measures available media, not full-file byte reading or decoder work; some local files become ready without intermediate progress events. No extra full-file memory copy is made.
