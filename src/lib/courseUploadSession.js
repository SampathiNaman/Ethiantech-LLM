export function loadUploadSession(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveUploadSession(key, session) {
  localStorage.setItem(key, JSON.stringify(session));
}

export function clearUploadSession(key) {
  localStorage.removeItem(key);
}

export function fingerprintFile(file) {
  return { name: file.name, size: file.size, lastModified: file.lastModified, type: file.type };
}

export function matchesFingerprint(file, fp) {
  return file.name === fp.name && file.size === fp.size && file.lastModified === fp.lastModified && String(file.type) === String(fp.type);
}
