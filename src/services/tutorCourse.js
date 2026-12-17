const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

async function parseJson(res) {
  return res.json().catch(() => ({}));
}

async function request(path, options) {
  const res = await fetch(`${API_URL}${path}`, { credentials: "include", ...options });
  const data = await parseJson(res);
  if (!res.ok) throw data?.error ?? data;
  return data;
}

export async function createCourse(payload, thumbnailFile) {
  const body = new FormData();
  for (const [k, v] of Object.entries(payload)) {
    if (k === "curriculum") body.append("curriculum", JSON.stringify(v));
    else if (v !== undefined && v !== null) body.append(k, String(v));
  }
  if (thumbnailFile) body.append("thumbnail", thumbnailFile);
  const data = await request("/tutor-course", { method: "POST", body });
  return data.course;
}

export async function createVideoUpload(courseId, body) {
  return request(`/tutor-course/${courseId}/videos/uploads`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function resignVideoUpload(courseId, bunnyVideoId, body) {
  return request(`/tutor-course/${courseId}/videos/uploads/${bunnyVideoId}/sign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function getCourse(courseId) {
  const data = await request(`/tutor-course/${courseId}`);
  return data.course;
}

export async function listCourses(status) {
  const data = await request(`/tutor-course${status ? `?status=${status}` : ""}`);
  return data.items ?? [];
}

export async function updateCourse(courseId, patch, thumbnailFile) {
  const fields = Object.fromEntries(
    Object.entries(patch).filter(([k, v]) => k !== "curriculum" && v !== undefined && v !== null),
  );

  let options;
  if (thumbnailFile) {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.append(k, String(v));
    body.append("thumbnail", thumbnailFile);
    options = { method: "PATCH", body };
  } else {
    options = {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    };
  }

  const data = await request(`/tutor-course/${courseId}`, options);
  return data.course;
}

export async function replaceCurriculum(courseId, curriculum) {
  const data = await request(`/tutor-course/${courseId}/curriculum`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(curriculum),
  });
  return data.course;
}

export async function deleteCourse(courseId) {
  return request(`/tutor-course/${courseId}`, { method: "DELETE" });
}

export async function deleteVideo(courseId, courseVideoId) {
  const res = await fetch(`${API_URL}/tutor-course/${courseId}/videos/${courseVideoId}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (res.status === 404) return null;
  const data = await parseJson(res);
  if (!res.ok) throw data?.error ?? data;
  return data;
}
