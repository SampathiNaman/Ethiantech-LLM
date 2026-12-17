import * as tus from "tus-js-client";
import { createVideoUpload, deleteVideo, resignVideoUpload } from "src/services/tutorCourse.js";

function abortError() {
  return new DOMException("Aborted", "AbortError");
}

function normalizeUploadError(err, signal) {
  if (signal?.aborted || err?.name === "AbortError") return abortError();
  if (err instanceof Error) return err;
  const status = err?.originalResponse?.getStatus?.();
  const normalized = new Error(err?.message || (status ? `Upload failed (${status})` : "Upload failed"));
  if (status) normalized.status = status;
  return normalized;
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
  name,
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

  const fingerprint = { name: file.name, size: file.size, lastModified: file.lastModified, type: file.type };
  const payload = {
    name,
    lessonId,
    fileType: file.type,
    ...(thumbnailTime != null ? { thumbnailTime } : {}),
  };

  const cred = bunnyVideoId
    ? await resignVideoUpload(courseId, bunnyVideoId, payload)
    : await createVideoUpload(courseId, payload);

  const done = cred?.alreadyUploaded || cred?.outcome === "uploaded" || cred?.outcome === "processing";
  if (cred?.outcome === "failed" || done) {
    if (cred?.outcome === "failed") throw new Error(cred.error || "Previous upload failed. Cancel this upload and start again.");
    onCreated?.(cred.video);
    onProgress?.(100);
    return cred.video;
  }

  onCreated?.(cred.video);

  if (signal?.aborted) {
    if (!bunnyVideoId && cred.video?.id) await deleteVideo(courseId, cred.video.id).catch(() => {});
    clearTusResumeEntry(fingerprint);
    throw abortError();
  }

  await new Promise((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: cred.tusEndpoint,
      retryDelays: [0, 3000, 5000],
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
      onError: (err) => reject(normalizeUploadError(err, signal)),
      onSuccess: resolve,
    });

    const onAbort = () => {
      reject(abortError());
      upload.abort(false).catch(() => {});
      clearTusResumeEntry(fingerprint);
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }

    signal?.addEventListener("abort", onAbort, { once: true });

    upload.findPreviousUploads().then((previous) => {
      if (signal?.aborted) { reject(abortError()); return; }
      if (previous.length > 0) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    }).catch((err) => reject(normalizeUploadError(err, signal)))
      .finally(() => signal?.removeEventListener("abort", onAbort));
  });

  return cred.video;
}
