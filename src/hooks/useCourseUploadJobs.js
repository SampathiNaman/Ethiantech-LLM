import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { clearTusResumeEntry, uploadLessonVideo } from "src/services/bunnyStream.js";
import * as tutorCourse from "src/services/tutorCourse.js";
import { clearUploadSession, fingerprintFile, loadUploadSession, matchesFingerprint, saveUploadSession } from "src/lib/courseUploadSession.js";

const DEFAULT_SESSION_KEY = "createCourse";

export const UPLOAD_JOB_STATUS = {
  PENDING: "pending",
  CREATING: "creating",
  UPLOADING: "uploading",
  RETRYING: "retrying",
  NEEDS_FILE: "needs_file",
  UPLOADED: "uploaded",
  FAILED: "failed",
  CANCELING: "canceling",
};

const ACTIVE_JOB_STATUSES = new Set([
  UPLOAD_JOB_STATUS.CREATING,
  UPLOAD_JOB_STATUS.UPLOADING,
  UPLOAD_JOB_STATUS.RETRYING,
  UPLOAD_JOB_STATUS.CANCELING,
]);

export const PHASE = {
  IDLE: "idle",
  CREATING_COURSE: "creating_course",
  UPLOADING: "uploading",
  ATTENTION: "attention",
  COMPLETED: "completed",
};

export function jobKey(job) {
  return `${job.courseId}:${job.lessonId}`;
}

export function statusLabel(status, progress) {
  if (status === UPLOAD_JOB_STATUS.UPLOADING) return `Uploading ${progress || 0}%`;
  if (status === UPLOAD_JOB_STATUS.RETRYING) return "Retrying upload...";
  if (status === UPLOAD_JOB_STATUS.CREATING) return "Creating upload...";
  if (status === UPLOAD_JOB_STATUS.UPLOADED) return "Uploaded (processing on Bunny)";
  if (status === UPLOAD_JOB_STATUS.NEEDS_FILE) return "Select the original file to continue";
  if (status === UPLOAD_JOB_STATUS.CANCELING) return "Canceling...";
  if (status === UPLOAD_JOB_STATUS.FAILED) return "Failed";
  return "Pending";
}

export function canCancelJob(job) {
  return job.status !== UPLOAD_JOB_STATUS.UPLOADED && job.status !== UPLOAD_JOB_STATUS.CANCELING;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatFingerprint(fp) {
  return `${fp.name} - ${formatBytes(fp.size)}`;
}

function derivePhase(jobs, courseCreating = false) {
  if (courseCreating) return PHASE.CREATING_COURSE;
  if (jobs.length === 0) return PHASE.IDLE;
  if (jobs.some((j) => ACTIVE_JOB_STATUSES.has(j.status))) return PHASE.UPLOADING;
  if (jobs.some((j) => j.status !== UPLOAD_JOB_STATUS.UPLOADED)) return PHASE.ATTENTION;
  return PHASE.COMPLETED;
}

function toPersistedJob(job) {
  return {
    courseId: job.courseId,
    lessonId: job.lessonId,
    name: job.name,
    thumbnailTime: job.thumbnailTime ?? null,
    status: job.status,
    progress: job.status === UPLOAD_JOB_STATUS.UPLOADED ? 100 : Math.max(0, Math.min(100, Number(job.progress) || 0)),
    error: job.error ?? null,
    fingerprint: job.fingerprint ?? null,
    bunnyVideoId: job.bunnyVideoId ?? null,
    courseVideoId: job.courseVideoId ?? null,
  };
}

function persistJobs(jobs, sessionKey) {
  if (jobs.length === 0 || jobs.every((j) => j.status === UPLOAD_JOB_STATUS.UPLOADED)) {
    clearUploadSession(sessionKey);
    return;
  }
  saveUploadSession(sessionKey, { jobs: jobs.map(toPersistedJob) });
}

function persistSignature(jobs) {
  return JSON.stringify(jobs.map((j) => ({
    k: jobKey(j),
    s: j.status,
    p: j.status === UPLOAD_JOB_STATUS.UPLOADING ? Math.floor((Number(j.progress) || 0) / 10) * 10 : (j.progress || 0),
    e: j.error || "",
    b: j.bunnyVideoId || "",
    c: j.courseVideoId || "",
    f: j.fingerprint ? `${j.fingerprint.name}|${j.fingerprint.size}|${j.fingerprint.lastModified}|${j.fingerprint.type}` : "",
  })));
}

function restoreJobs(sessionJobs) {
  return (Array.isArray(sessionJobs) ? sessionJobs : [])
    .filter((j) => j?.lessonId && j?.courseId && j.status !== UPLOAD_JOB_STATUS.CANCELING)
    .map((j) => {
      const wasActive = [UPLOAD_JOB_STATUS.PENDING, UPLOAD_JOB_STATUS.CREATING, UPLOAD_JOB_STATUS.UPLOADING, UPLOAD_JOB_STATUS.RETRYING].includes(j.status);
      const wasNeedsFile = j.status === UPLOAD_JOB_STATUS.NEEDS_FILE;
      const wasUploaded = j.status === UPLOAD_JOB_STATUS.UPLOADED;
      const wasFailed = j.status === UPLOAD_JOB_STATUS.FAILED;
      return {
        courseId: j.courseId,
        lessonId: j.lessonId,
        name: j.name || j.title || "Untitled video",
        thumbnailTime: j.thumbnailTime ?? null,
        status: wasUploaded ? UPLOAD_JOB_STATUS.UPLOADED : wasFailed ? UPLOAD_JOB_STATUS.FAILED : UPLOAD_JOB_STATUS.NEEDS_FILE,
        progress: wasUploaded ? 100 : (Number.isFinite(j.progress) ? j.progress : 0),
        error: wasActive || wasNeedsFile ? "Upload interrupted. Select the original file to continue." : (j.error ?? null),
        fingerprint: j.fingerprint ?? null,
        bunnyVideoId: j.bunnyVideoId ?? null,
        courseVideoId: j.courseVideoId ?? null,
      };
    });
}

export function useCourseUploadJobs({ sessionKey = DEFAULT_SESSION_KEY } = {}) {
  const [courseCreating, setCourseCreating] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState(null);

  const filesRef = useRef(new Map());
  const abortRef = useRef(new Map());
  const jobsRef = useRef([]);
  const lastPersistRef = useRef("");
  jobsRef.current = jobs;

  const hasActiveWork = jobs.some((j) => ACTIVE_JOB_STATUSES.has(j.status));
  const hasAnyCanceling = jobs.some((j) => j.status === UPLOAD_JOB_STATUS.CANCELING);
  const allDone = jobs.length > 0 && jobs.every((j) => j.status === UPLOAD_JOB_STATUS.UPLOADED);
  const phase = useMemo(() => derivePhase(jobs, courseCreating), [jobs, courseCreating]);
  const doneCount = jobs.filter((j) => j.status === UPLOAD_JOB_STATUS.UPLOADED).length;
  const overallPct = jobs.length ? Math.round(jobs.reduce((sum, j) => sum + (j.status === UPLOAD_JOB_STATUS.UPLOADED ? 100 : (Number(j.progress) || 0)), 0) / jobs.length) : 0;
  const retryAllCount = jobs.filter((j) => j.status === UPLOAD_JOB_STATUS.FAILED && filesRef.current.get(jobKey(j))).length;

  const updateJobs = useCallback((updater) => {
    const prev = jobsRef.current;
    const next = typeof updater === "function" ? updater(prev) : updater;
    jobsRef.current = next;
    setJobs(next);
  }, []);

  const updateJob = useCallback((key, patch) => {
    updateJobs((prev) => prev.map((j) => (jobKey(j) === key ? { ...j, ...patch } : j)));
  }, [updateJobs]);

  const registerJobFile = useCallback((job, file) => {
    filesRef.current.set(jobKey(job), file);
  }, []);

  const getFile = useCallback((job) => filesRef.current.get(jobKey(job)), []);

  const clearSession = useCallback(() => {
    clearUploadSession(sessionKey);
  }, [sessionKey]);

  const addJobs = useCallback((nextJobs) => {
    jobsRef.current = nextJobs;
    setJobs(nextJobs);
    persistJobs(nextJobs, sessionKey);
    lastPersistRef.current = persistSignature(nextJobs);
  }, [sessionKey]);

  useEffect(() => {
    const session = loadUploadSession(sessionKey);
    if (!session || !Array.isArray(session.jobs) || session.jobs.length === 0) {
      clearUploadSession(sessionKey);
      return;
    }
    const restored = restoreJobs(session.jobs);
    if (restored.length === 0) {
      clearUploadSession(sessionKey);
      setJobs([]);
      lastPersistRef.current = persistSignature([]);
      return;
    }
    jobsRef.current = restored;
    setJobs(restored);
    persistJobs(restored, sessionKey);
    lastPersistRef.current = persistSignature(restored);
  }, [sessionKey]);

  useEffect(() => {
    const signature = persistSignature(jobs);
    if (signature === lastPersistRef.current) return;
    if (jobs.length === 0) {
      clearUploadSession(sessionKey);
      lastPersistRef.current = signature;
      return;
    }
    persistJobs(jobs, sessionKey);
    lastPersistRef.current = signature;
  }, [jobs, sessionKey]);

  useEffect(() => {
    function onBeforeUnload(e) {
      if (!hasActiveWork && !hasAnyCanceling && phase !== PHASE.CREATING_COURSE) return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasActiveWork, hasAnyCanceling, phase]);

  useEffect(() => {
    function onDocClick(e) {
      if (!hasActiveWork && !hasAnyCanceling && phase !== PHASE.CREATING_COURSE) return;
      const anchor = e.target?.closest?.("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("http") || anchor.target === "_blank") return;
      e.preventDefault();
      setPendingNav(href);
      setLeaveOpen(true);
    }
    document.addEventListener("click", onDocClick, true);
    return () => document.removeEventListener("click", onDocClick, true);
  }, [hasActiveWork, hasAnyCanceling, phase]);

  const runJob = useCallback(async (job, { retrying = false } = {}) => {
    const key = jobKey(job);
    const file = filesRef.current.get(key);
    if (!file) {
      updateJob(key, { status: UPLOAD_JOB_STATUS.NEEDS_FILE, error: "Select the original file to continue." });
      return false;
    }

    const controller = new AbortController();
    abortRef.current.set(key, controller);
    updateJob(key, { status: retrying ? UPLOAD_JOB_STATUS.RETRYING : UPLOAD_JOB_STATUS.CREATING, error: null });

    try {
      const video = await uploadLessonVideo({
        courseId: job.courseId,
        lessonId: job.lessonId,
        file,
        name: job.name,
        thumbnailTime: job.thumbnailTime,
        bunnyVideoId: job.bunnyVideoId,
        signal: controller.signal,
        onCreated: (created) => {
          updateJob(key, {
            courseVideoId: created?.id ?? job.courseVideoId ?? null,
            bunnyVideoId: created?.bunnyVideoId ?? job.bunnyVideoId ?? null,
          });
        },
        onProgress: (progress) => updateJob(key, { status: UPLOAD_JOB_STATUS.UPLOADING, progress, error: null }),
        onRetry: () => updateJob(key, { status: UPLOAD_JOB_STATUS.RETRYING, error: null }),
      });
      updateJob(key, {
        status: UPLOAD_JOB_STATUS.UPLOADED,
        progress: 100,
        bunnyVideoId: video?.bunnyVideoId ?? job.bunnyVideoId ?? null,
        courseVideoId: video?.id ?? job.courseVideoId ?? null,
        error: null,
      });
      return true;
    } catch (err) {
      if (err?.name === "AbortError") {
        const latest = jobsRef.current.find((j) => jobKey(j) === key);
        if (latest?.status !== UPLOAD_JOB_STATUS.CANCELING) {
          updateJob(key, { status: UPLOAD_JOB_STATUS.FAILED, error: "Upload canceled." });
        }
        return false;
      }
      updateJob(key, { status: UPLOAD_JOB_STATUS.FAILED, error: err?.message || "Upload failed." });
      return false;
    } finally {
      abortRef.current.delete(key);
    }
  }, [updateJob]);

  const runJobs = useCallback(async (list, { retrying = false } = {}) => {
    if (!list.length) return;
    await Promise.allSettled(list.map((job) => runJob(job, { retrying })));
    const latest = jobsRef.current;
    if (derivePhase(latest) === PHASE.COMPLETED) {
      clearUploadSession(sessionKey);
      lastPersistRef.current = "";
      toast.success("Course saved and all uploads completed.");
    }
  }, [runJob, sessionKey]);

  const handleResume = useCallback(async (job) => {
    const key = jobKey(job);
    const currentJob = jobsRef.current.find((j) => jobKey(j) === key) ?? job;
    if (!filesRef.current.get(key)) {
      updateJob(key, { status: UPLOAD_JOB_STATUS.NEEDS_FILE, error: "Select the original file to continue." });
      return;
    }
    const next = { ...currentJob, status: UPLOAD_JOB_STATUS.PENDING, error: null };
    updateJob(key, { status: UPLOAD_JOB_STATUS.RETRYING, error: null });
    await runJobs([next], { retrying: true });
  }, [runJobs, updateJob]);

  const handleCancel = useCallback(async (job) => {
    const key = jobKey(job);
    const currentJob = jobsRef.current.find((j) => jobKey(j) === key) ?? job;
    const file = filesRef.current.get(key);
    const fingerprint = currentJob.fingerprint || (file ? fingerprintFile(file) : null);

    updateJob(key, { status: UPLOAD_JOB_STATUS.CANCELING, error: null });
    abortRef.current.get(key)?.abort();
    clearTusResumeEntry(fingerprint);

    if (currentJob.courseVideoId) {
      try {
        await tutorCourse.deleteVideo(currentJob.courseId, currentJob.courseVideoId);
      } catch (err) {
        updateJob(key, { status: UPLOAD_JOB_STATUS.FAILED, error: err?.message || "Cancel failed." });
        return;
      }
    }
    filesRef.current.delete(key);
    abortRef.current.delete(key);
    const nextJobs = jobsRef.current.filter((j) => jobKey(j) !== key);
    jobsRef.current = nextJobs;
    setJobs(nextJobs);
    persistJobs(nextJobs, sessionKey);
    lastPersistRef.current = persistSignature(nextJobs);
  }, [updateJob, sessionKey]);

  const handlePickFile = useCallback(async (job, file) => {
    if (!file) return;
    const key = jobKey(job);
    const currentJob = jobsRef.current.find((j) => jobKey(j) === key) ?? job;
    if (currentJob.fingerprint && !matchesFingerprint(file, currentJob.fingerprint)) {
      updateJob(key, {
        status: UPLOAD_JOB_STATUS.FAILED,
        error: `File mismatch. Expected ${formatFingerprint(currentJob.fingerprint)}.`,
      });
      return;
    }
    filesRef.current.set(key, file);
    const fingerprint = currentJob.fingerprint || fingerprintFile(file);
    const retrying = currentJob.status === UPLOAD_JOB_STATUS.FAILED;
    const next = { ...currentJob, status: UPLOAD_JOB_STATUS.PENDING, error: null, fingerprint };
    updateJob(key, { status: retrying ? UPLOAD_JOB_STATUS.RETRYING : UPLOAD_JOB_STATUS.PENDING, error: null, fingerprint });
    await runJobs([next], { retrying });
  }, [runJobs, updateJob]);

  const handleRetryAll = useCallback(async () => {
    const retryable = jobsRef.current.filter((j) => j.status === UPLOAD_JOB_STATUS.FAILED && filesRef.current.get(jobKey(j)));
    if (retryable.length === 0) return;
    const prepared = retryable.map((j) => ({ ...j, status: UPLOAD_JOB_STATUS.PENDING, error: null }));
    updateJobs((prev) => prev.map((j) => {
      if (j.status === UPLOAD_JOB_STATUS.FAILED && filesRef.current.get(jobKey(j))) return { ...j, status: UPLOAD_JOB_STATUS.RETRYING, error: null };
      return j;
    }));
    await runJobs(prepared, { retrying: true });
  }, [runJobs, updateJobs]);

  return {
    jobs,
    courseCreating,
    setCourseCreating,
    phase,
    hasActiveWork,
    hasAnyCanceling,
    allDone,
    doneCount,
    overallPct,
    retryAllCount,
    leaveOpen,
    setLeaveOpen,
    pendingNav,
    setPendingNav,
    addJobs,
    registerJobFile,
    getFile,
    clearSession,
    runJobs,
    handleResume,
    handleCancel,
    handlePickFile,
    handleRetryAll,
  };
}
