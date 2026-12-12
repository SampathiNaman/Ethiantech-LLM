import * as tus from "tus-js-client";
import { createVideoUpload, deleteVideo, resignVideoUpload } from "src/services/tutorCourse.js";

function abortError() {
  return new DOMException("Aborted", "AbortError");
}

export function clearTusResumeEntry(fingerprint) {
  if (!fingerprint || typeof localStorage === "undefined") return;
  const marker = `tus-br-${fingerprint.name}-${fingerprint.type}-${fingerprint.size}-${fingerprint.lastModified}`;
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith("tus::") && key.includes(marker)) localStorage.removeItem(key);
  }
}

export async function uploadLessonVideo({
  courseId,
  lessonId,
  title,
  file,
  thumbnailTime,
  bunnyVideoId,
  onProgress,
  onCreated,
  onRetry,
  signal,
}) {
  if (!file || !file.type.startsWith("video/")) throw new Error("A video/* file is required");
  if (!lessonId) throw new Error("lessonId is required");
  if (!courseId) throw new Error("courseId is required");

  const payload = {
    title,
    lessonId,
    fileType: file.type,
    ...(thumbnailTime != null ? { thumbnailTime } : {}),
  };

  const cred = bunnyVideoId
    ? await resignVideoUpload(courseId, bunnyVideoId, payload)
    : await createVideoUpload(courseId, payload);

  if (cred?.outcome === "failed") throw new Error(cred.error || "Previous upload failed. Cancel this upload and start again.");

  if (cred?.alreadyUploaded || cred?.outcome === "uploaded" || cred?.outcome === "processing") {
    onCreated?.(cred.video);
    onProgress?.(100);
    return cred.video;
  }

  onCreated?.(cred.video);

  if (signal?.aborted) {
    if (!bunnyVideoId && cred.video?.id) await deleteVideo(courseId, cred.video.id).catch(() => {});
    clearTusResumeEntry({ name: file.name, size: file.size, lastModified: file.lastModified, type: file.type });
    throw abortError();
  }

  await new Promise((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: cred.tusEndpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: cred.headers,
      metadata: cred.metadata,
      removeFingerprintOnSuccess: true,
      onProgress: (bytesUploaded, bytesTotal) => {
        onProgress?.(bytesTotal ? Math.round((bytesUploaded / bytesTotal) * 100) : 0);
      },
      onShouldRetry: (error, retryAttempt) => {
        const status = error.originalResponse?.getStatus();
        const shouldRetry = !(status >= 400 && status < 500 && status !== 409 && status !== 423);
        if (shouldRetry) onRetry?.({ retryAttempt, status, message: error?.message || "Network issue" });
        return shouldRetry;
      },
      onError: (err) => reject(signal?.aborted ? abortError() : err),
      onSuccess: resolve,
    });

    let removeAbort = () => {};
    if (signal) {
      const onAbort = () => {
        reject(abortError());
        upload.abort(false).catch(() => {});
        clearTusResumeEntry({ name: file.name, size: file.size, lastModified: file.lastModified, type: file.type });
      };
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener("abort", onAbort, { once: true });
      removeAbort = () => signal.removeEventListener("abort", onAbort);
    }

    upload.findPreviousUploads().then((previous) => {
      if (signal?.aborted) { reject(abortError()); return; }
      if (previous.length > 0) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    }).catch((err) => reject(signal?.aborted ? abortError() : err))
      .finally(removeAbort);
  });

  return cred.video;
}
