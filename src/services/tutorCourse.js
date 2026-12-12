const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

async function api(path, { method = "GET", body, headers } = {}) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    credentials: "include",
    headers: isForm ? headers : { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = data?.error ?? {};
    const err = new Error(error.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = error.code ?? null;
    err.details = error.details ?? null;
    throw err;
  }
  return data;
}

export const LEVEL_MAP = {
  Beginner: "BEGINNER",
  Intermediate: "INTERMEDIATE",
  Advanced: "ADVANCED",
};

export async function createCourse(payload, thumbnailFile) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(payload)) {
    if (k === "curriculum") fd.append("curriculum", JSON.stringify(v));
    else if (v !== undefined && v !== null) fd.append(k, String(v));
  }
  if (thumbnailFile) fd.append("thumbnail", thumbnailFile);
  const data = await api("/tutor-course", { method: "POST", body: fd });
  return data.course;
}

export async function createVideoUpload(courseId, body) {
  return api(`/tutor-course/${courseId}/videos/uploads`, { method: "POST", body });
}

export async function resignVideoUpload(courseId, bunnyVideoId, body) {
  return api(`/tutor-course/${courseId}/videos/uploads/${bunnyVideoId}/sign`, { method: "POST", body });
}

export async function linkVideoToLesson(courseId, courseVideoId, body) {
  const data = await api(`/tutor-course/${courseId}/videos/${courseVideoId}`, { method: "PATCH", body });
  return data.video;
}

export async function getCourse(courseId) {
  const data = await api(`/tutor-course/${courseId}`);
  return data.course;
}
export async function listCourses(status) {
  const data = await api(`/tutor-course${status ? `?status=${status}` : ""}`);
  return data.items ?? [];
}
export async function updateCourse(courseId, patch) {
  const data = await api(`/tutor-course/${courseId}`, { method: "PATCH", body: patch });
  return data.course;
}
export async function replaceCurriculum(courseId, curriculum) {
  const data = await api(`/tutor-course/${courseId}/curriculum`, { method: "PUT", body: curriculum });
  return data.course;
}
export async function deleteCourse(courseId) {
  await api(`/tutor-course/${courseId}`, { method: "DELETE" });
}
export async function deleteVideo(courseId, courseVideoId) {
  try {
    await api(`/tutor-course/${courseId}/videos/${courseVideoId}`, { method: "DELETE" });
  } catch (err) {
    if (err?.status === 404) return;
    throw err;
  }
}
export async function setVideoThumbnail(courseId, courseVideoId, body) {
  const data = await api(`/tutor-course/${courseId}/videos/${courseVideoId}/thumbnail`, { method: "POST", body });
  return data.video;
}
