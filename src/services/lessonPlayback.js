const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://localhost:5000" : "");

export const DEMO_LESSON_PLAYBACK = {
  courseId: import.meta.env.VITE_COURSE_ID,
  lessonId: import.meta.env.VITE_LESSON_ID,
};

export async function getLessonPlayback(courseId, lessonId, { signal } = {}) {
  if (!API_URL) throw new Error("VITE_API_URL is not configured");

  const res = await fetch(
    `${API_URL}/courses/${courseId}/lessons/${lessonId}/playback`,
    { credentials: "include", signal },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || "Unable to load lesson video");
    err.code = data?.error?.code;
    err.status = res.status;
    throw err;
  }
  return data.playback;
}
