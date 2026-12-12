const KEY = "tutor.courseUploadSession.v1";

function key(mode, courseId) {
  if (mode === "create") return `${KEY}:create`;
  return `${KEY}:edit:${courseId}`;
}

export function loadUploadSession(mode, courseId) {
  const raw = localStorage.getItem(key(mode, courseId));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveUploadSession(session) {
  localStorage.setItem(key(session.mode, session.courseId), JSON.stringify(session));
}

export function clearUploadSession(mode, courseId) {
  localStorage.removeItem(key(mode, courseId));
}

export function fingerprintFile(file) {
  return { name: file.name, size: file.size, lastModified: file.lastModified, type: file.type };
}

export function matchesFingerprint(file, fp) {
  return file.name === fp.name && file.size === fp.size && file.lastModified === fp.lastModified && String(file.type) === String(fp.type);
}
