import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useOutletContext } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import CourseForm from "src/components/tutor/CourseForm.jsx";
import ConfirmDialog from "src/components/ui/ConfirmDialog.jsx";
import { clearTusResumeEntry, uploadLessonVideo } from "src/services/bunnyStream.js";
import * as tutorCourse from "src/services/tutorCourse.js";
import { clearUploadSession, fingerprintFile, loadUploadSession, matchesFingerprint, saveUploadSession } from "src/lib/courseUploadSession.js";

const UPLOAD_JOB_STATUS = {
  PENDING: "pending",
  CREATING: "creating",
  UPLOADING: "uploading",
  RETRYING: "retrying",
  NEEDS_FILE: "needs_file",
  UPLOADED: "uploaded",
  FAILED: "failed",
  CANCELING: "canceling",
};

function jobKey(job) {
  return `${job.courseId}:${job.lessonId}`;
}

function statusLabel(status, progress) {
  if (status === UPLOAD_JOB_STATUS.UPLOADING) return `Uploading ${progress || 0}%`;
  if (status === UPLOAD_JOB_STATUS.RETRYING) return "Retrying upload...";
  if (status === UPLOAD_JOB_STATUS.CREATING) return "Creating upload...";
  if (status === UPLOAD_JOB_STATUS.UPLOADED) return "Uploaded (processing on Bunny)";
  if (status === UPLOAD_JOB_STATUS.NEEDS_FILE) return "Select the original file to continue";
  if (status === UPLOAD_JOB_STATUS.CANCELING) return "Canceling...";
  if (status === UPLOAD_JOB_STATUS.FAILED) return "Failed";
  return "Pending";
}



function canCancelJob(job) {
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
  if (!fp) return "Original file required";
  return `${fp.name} · ${formatBytes(fp.size)}`;
}

function friendlyError(err, fallback) {
  const message = err?.message || fallback;
  if (/Failed to fetch|NetworkError|Network Error|ERR_NETWORK/i.test(message)) return "Network error. Check your connection and retry.";
  if (/401|403|signature|expired/i.test(message)) return "Upload authorization failed. Retry to request a fresh upload session.";
  return message || fallback;
}

function deriveUploadPhase(jobs, isCreatingCourse = false) {
  if (isCreatingCourse) return "creating_course";
  if (!jobs.length) return "idle";
  const hasActiveWork = jobs.some((j) => [UPLOAD_JOB_STATUS.CREATING, UPLOAD_JOB_STATUS.UPLOADING, UPLOAD_JOB_STATUS.CANCELING, UPLOAD_JOB_STATUS.RETRYING].includes(j.status));
  if (hasActiveWork) return "uploading";
  const hasAttentionNeeded = jobs.some((j) => [UPLOAD_JOB_STATUS.FAILED, UPLOAD_JOB_STATUS.NEEDS_FILE, UPLOAD_JOB_STATUS.PENDING].includes(j.status));
  if (hasAttentionNeeded) return "failed";
  if (jobs.every((j) => j.status === UPLOAD_JOB_STATUS.UPLOADED)) return "completed";
  return "failed";
}

function toPersistedJob(job) {
  return {
    courseId: job.courseId,
    lessonId: job.lessonId,
    title: job.title,
    thumbnailTime: job.thumbnailTime ?? null,
    status: job.status,
    progress: job.status === UPLOAD_JOB_STATUS.UPLOADED ? 100 : Math.max(0, Math.min(100, Number(job.progress) || 0)),
    error: job.error ?? null,
    fingerprint: job.fingerprint ?? null,
    bunnyVideoId: job.bunnyVideoId ?? null,
    courseVideoId: job.courseVideoId ?? null,
  };
}

function persistJobs(mode, courseId, jobs) {
  if (!courseId) return;
  if (jobs.length === 0 || jobs.every((j) => j.status === UPLOAD_JOB_STATUS.UPLOADED)) {
    clearUploadSession(mode, courseId);
    return;
  }
  saveUploadSession({ mode, courseId, jobs: jobs.map(toPersistedJob) });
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
        title: j.title || "Untitled lesson",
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
export default function CreateCoursePage() {
  const { approved } = useOutletContext();
  const navigate = useNavigate();
  const [phase, setPhase] = useState("idle");
  const [jobs, setJobs] = useState([]);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState(null);

  const filesRef = useRef(new Map());
  const abortRef = useRef(new Map());
  const jobsRef = useRef([]);
  const lastPersistRef = useRef("");
  jobsRef.current = jobs;

  const hasActiveWork = jobs.some((j) => [UPLOAD_JOB_STATUS.CREATING, UPLOAD_JOB_STATUS.UPLOADING, UPLOAD_JOB_STATUS.RETRYING, UPLOAD_JOB_STATUS.CANCELING].includes(j.status));
  const hasAnyCanceling = jobs.some((j) => j.status === UPLOAD_JOB_STATUS.CANCELING);
  const allDone = jobs.length > 0 && jobs.every((j) => j.status === UPLOAD_JOB_STATUS.UPLOADED);
  const courseId = jobs[0]?.courseId || null;

  const setPhaseFromJobs = useCallback((nextJobs, isCreatingCourse = false) => {
    setPhase(deriveUploadPhase(nextJobs, isCreatingCourse));
  }, []);

  const updateJobs = useCallback((updater) => {
    const prev = jobsRef.current;
    const next = typeof updater === "function" ? updater(prev) : updater;
    jobsRef.current = next;
    setJobs(next);
  }, []);

  const updateJob = useCallback((key, patch) => {
    updateJobs((prev) => prev.map((j) => (jobKey(j) === key ? { ...j, ...patch } : j)));
  }, [updateJobs]);

  useEffect(() => {
    const session = loadUploadSession("create");
    if (!session || session.mode !== "create" || !Array.isArray(session.jobs) || session.jobs.length === 0) {
      clearUploadSession("create");
      return;
    }
    const restored = restoreJobs(session.jobs);
    if (restored.length === 0) {
      clearUploadSession("create");
      setJobs([]);
      setPhase("idle");
      lastPersistRef.current = persistSignature([]);
      return;
    }
    jobsRef.current = restored;
    setJobs(restored);
    setPhase(deriveUploadPhase(restored, false));
    persistJobs("create", restored[0]?.courseId, restored);
    lastPersistRef.current = persistSignature(restored);
  }, []);

  useEffect(() => {
    const signature = persistSignature(jobs);
    if (signature === lastPersistRef.current) return;
    if (jobs.length === 0) {
      clearUploadSession("create");
      lastPersistRef.current = signature;
      return;
    }
    if (!courseId) return;
    persistJobs("create", courseId, jobs);
    lastPersistRef.current = signature;
  }, [jobs, courseId]);

  useEffect(() => {
    function onBeforeUnload(e) {
      if (!hasActiveWork && !hasAnyCanceling && phase !== "creating_course") return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasActiveWork, hasAnyCanceling, phase]);

  useEffect(() => {
    function onDocClick(e) {
      if (!hasActiveWork && !hasAnyCanceling && phase !== "creating_course") return;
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
      setPhaseFromJobs(jobsRef.current);
      return false;
    }

    const controller = new AbortController();
    abortRef.current.set(key, controller);
    updateJob(key, { status: retrying ? UPLOAD_JOB_STATUS.RETRYING : UPLOAD_JOB_STATUS.CREATING, error: null });
    setPhase("uploading");

    try {
      const video = await uploadLessonVideo({
        courseId: job.courseId,
        lessonId: job.lessonId,
        file,
        title: job.title,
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
        onRetry: () => updateJob(key, { status: UPLOAD_JOB_STATUS.RETRYING, error: "Connection issue. Retrying upload..." }),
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
      updateJob(key, { status: UPLOAD_JOB_STATUS.FAILED, error: friendlyError(err, "Upload failed.") });
      return false;
    } finally {
      abortRef.current.delete(key);
    }
  }, [updateJob, setPhaseFromJobs]);

  const runJobs = useCallback(async (list, { retrying = false } = {}) => {
    if (!list.length) return;
    setPhase("uploading");
    const results = await Promise.allSettled(list.map((job) => runJob(job, { retrying })));
    const latest = jobsRef.current;
    const nextPhase = deriveUploadPhase(latest);
    setPhase(nextPhase);
    if (nextPhase === "completed") {
      clearUploadSession("create", latest[0]?.courseId);
      lastPersistRef.current = "";
      toast.success("Course saved and all uploads completed.");
    }
    return results.every((r) => r.status === "fulfilled" && r.value === true);
  }, [runJob]);

  async function handleSubmit({ courseData, thumbnailFile, videos }) {
    if (phase !== "idle") return;
    setPhase("creating_course");
    try {
      const course = await tutorCourse.createCourse(courseData, thumbnailFile);
      const nextJobs = videos.map((video) => {
        const job = {
          courseId: course.id,
          lessonId: video.lessonId,
          title: video.title,
          thumbnailTime: video.thumbnailTime ?? null,
          status: UPLOAD_JOB_STATUS.PENDING,
          progress: 0,
          error: null,
          fingerprint: fingerprintFile(video.file),
          bunnyVideoId: null,
          courseVideoId: null,
        };
        filesRef.current.set(jobKey(job), video.file);
        return job;
      });
      jobsRef.current = nextJobs;
      setJobs(nextJobs);
      setPhase(deriveUploadPhase(nextJobs, false));
      persistJobs("create", course.id, nextJobs);
      lastPersistRef.current = persistSignature(nextJobs);
      const succeeded = await runJobs(nextJobs);
      if (succeeded) {
        navigate(`/tutor/courses/${course.id}`);
      }
    } catch (err) {
      toast.error(friendlyError(err, "Unable to create course"));
      setPhase(deriveUploadPhase(jobsRef.current, false));
    }
  }

  async function handleResume(job) {
    const key = jobKey(job);
    const currentJob = jobsRef.current.find((j) => jobKey(j) === key) ?? job;
    if (!filesRef.current.get(key)) {
      updateJob(key, { status: UPLOAD_JOB_STATUS.NEEDS_FILE, error: "Select the original file to continue." });
      setPhaseFromJobs(jobsRef.current);
      return;
    }
    const next = { ...currentJob, status: UPLOAD_JOB_STATUS.PENDING, error: null };
    updateJob(key, { status: UPLOAD_JOB_STATUS.RETRYING, error: "Retrying upload..." });
    await runJobs([next], { retrying: true });
  }

  async function handleCancel(job) {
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
        updateJob(key, { status: UPLOAD_JOB_STATUS.FAILED, error: friendlyError(err, "Cancel failed.") });
        setPhaseFromJobs(jobsRef.current);
        return;
      }
    }
    filesRef.current.delete(key);
    abortRef.current.delete(key);
    const nextJobs = jobsRef.current.filter((j) => jobKey(j) !== key);
    jobsRef.current = nextJobs;
    setJobs(nextJobs);
    const nextPhase = deriveUploadPhase(nextJobs, false);
    setPhase(nextPhase);
    persistJobs("create", currentJob.courseId, nextJobs);
    lastPersistRef.current = persistSignature(nextJobs);
  }

  async function handlePickFile(job, file) {
    if (!file) return;
    const key = jobKey(job);
    const currentJob = jobsRef.current.find((j) => jobKey(j) === key) ?? job;
    if (currentJob.fingerprint && !matchesFingerprint(file, currentJob.fingerprint)) {
      updateJob(key, {
        status: UPLOAD_JOB_STATUS.FAILED,
        error: `File mismatch. Expected ${formatFingerprint(currentJob.fingerprint)}.`,
      });
      setPhaseFromJobs(jobsRef.current);
      return;
    }
    filesRef.current.set(key, file);
    const fingerprint = currentJob.fingerprint || fingerprintFile(file);
    const retrying = currentJob.status === UPLOAD_JOB_STATUS.FAILED;
    const next = { ...currentJob, status: UPLOAD_JOB_STATUS.PENDING, error: null, fingerprint };
    updateJob(key, { status: retrying ? UPLOAD_JOB_STATUS.RETRYING : UPLOAD_JOB_STATUS.PENDING, error: null, fingerprint });
    await runJobs([next], { retrying });
  }

  function handleGoToCourse() {
    if (!courseId) return;
    const to = `/tutor/courses/${courseId}`;
    if (hasActiveWork || hasAnyCanceling || phase === "creating_course") {
      setPendingNav(to);
      setLeaveOpen(true);
      return;
    }
    clearUploadSession("create", courseId);
    navigate(to);
  }

  async function handleRetryAll() {
    const retryable = jobsRef.current.filter((j) => j.status === UPLOAD_JOB_STATUS.FAILED && filesRef.current.get(jobKey(j)));
    if (retryable.length === 0) return;
    const prepared = retryable.map((j) => ({ ...j, status: UPLOAD_JOB_STATUS.PENDING, error: null }));
    updateJobs((prev) => prev.map((j) => {
      if (j.status === UPLOAD_JOB_STATUS.FAILED && filesRef.current.get(jobKey(j))) return { ...j, status: UPLOAD_JOB_STATUS.RETRYING, error: "Retrying upload..." };
      return j;
    }));
    await runJobs(prepared, { retrying: true });
  }

  if (!approved) return <Navigate to="/tutor/dashboard" replace />;

  const doneCount = jobs.filter((j) => j.status === UPLOAD_JOB_STATUS.UPLOADED).length;
  const overallPct = jobs.length ? Math.round(jobs.reduce((sum, j) => sum + (j.status === UPLOAD_JOB_STATUS.UPLOADED ? 100 : (Number(j.progress) || 0)), 0) / jobs.length) : 0;
  const retryAllCount = jobs.filter((j) => j.status === UPLOAD_JOB_STATUS.FAILED && filesRef.current.get(jobKey(j))).length;
  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-8">
        <Link to="/tutor/courses" className="text-sm-fluid text-ink-muted transition hover:text-brand">Back to courses</Link>
        <h1 className="mt-3 page-title">Create Course</h1>
        <p className="mt-2 text-sm-fluid text-ink-muted">Create the course first, then upload lesson videos. Failed or interrupted uploads stay here until you retry or cancel them.</p>
      </div>

      <CourseForm mode="create" submitting={phase !== "idle"} onSubmit={handleSubmit} />

      {jobs.length > 0 && (
        <div className="card mt-6 p-6">
          {(hasActiveWork || hasAnyCanceling) && (
            <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-sm-fluid text-ink">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-500" />
              <p>Please keep this page open while your video uploads. Don’t reload, refresh, close, or leave this page — if interrupted, you’ll be asked to select the original file to resume.</p>
            </div>
          )}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-body-lg font-semibold text-ink">Course uploads</h2>
              <p className="mt-1 text-sm-fluid text-ink-muted">
                {allDone ? "All uploads completed. You can open the course." : hasActiveWork || hasAnyCanceling ? "Uploads are in progress. Leaving this page may interrupt active uploads." : "Some uploads need attention. They remain saved here until you retry or cancel them."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-sm-fluid text-ink-muted">{doneCount}/{jobs.length} done · {overallPct}%</div>
              {retryAllCount > 1 && (
                <button type="button" onClick={handleRetryAll} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid">
                  <RefreshCw size={14} /> Retry all failed
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-soft"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${overallPct}%` }} /></div>

          <div className="mt-5 space-y-3">
            {jobs.map((job) => {
              const key = jobKey(job);
              const file = filesRef.current.get(key);
              const showFilePicker = job.status === UPLOAD_JOB_STATUS.NEEDS_FILE || (job.status === UPLOAD_JOB_STATUS.FAILED && !file);
              const showRetry = job.status === UPLOAD_JOB_STATUS.FAILED && Boolean(file);
              return (
                <div key={key} className="rounded-xl border border-border bg-surface-soft/30 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink truncate">{job.title}</p>
                      <p className="mt-1 text-xs text-ink-muted">Video upload · {statusLabel(job.status, job.progress)}</p>
                      {job.error && <p className="mt-1 text-xs text-error">{job.error}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {(job.status === UPLOAD_JOB_STATUS.UPLOADING || job.status === UPLOAD_JOB_STATUS.CREATING || job.status === UPLOAD_JOB_STATUS.RETRYING) && <Loader2 size={16} className="animate-spin text-brand" />}
                      {job.status === UPLOAD_JOB_STATUS.UPLOADED && <CheckCircle2 size={16} className="text-success" />}
                      {job.status === UPLOAD_JOB_STATUS.FAILED && <AlertTriangle size={16} className="text-error" />}
                      {job.status === UPLOAD_JOB_STATUS.CANCELING && <XCircle size={16} className="text-ink-muted" />}
                    </div>
                  </div>

                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-soft">
                    <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${job.status === UPLOAD_JOB_STATUS.UPLOADED ? 100 : (job.progress || 0)}%` }} />
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {showRetry && (
                      <button type="button" onClick={() => handleResume(job)} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid">
                        <RefreshCw size={14} /> Retry
                      </button>
                    )}

                    {showFilePicker && (
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-sm-fluid text-ink">
                        <Upload size={14} /><span>Select original file</span>
                        <input type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; handlePickFile(job, f); }} />
                      </label>
                    )}

                    {canCancelJob(job) && (
                      <button type="button" onClick={() => handleCancel(job)} disabled={job.status === UPLOAD_JOB_STATUS.CANCELING} className="inline-flex items-center gap-2 rounded-lg border border-error/30 bg-white px-3 py-2 text-sm-fluid text-error disabled:opacity-50">
                        <XCircle size={14} /> {job.status === UPLOAD_JOB_STATUS.CANCELING ? "Canceling..." : "Cancel upload"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            {courseId && (
              <button type="button" onClick={handleGoToCourse} className="btn-brand px-4 py-2 text-sm-fluid">Go to course</button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog open={leaveOpen} onCancel={() => { setLeaveOpen(false); setPendingNav(null); }} onConfirm={() => { const to = pendingNav; setLeaveOpen(false); setPendingNav(null); if (to) navigate(to); }} title="Leave while uploads are in progress?" description="Active uploads may be interrupted. Failed or interrupted uploads stay saved here until you retry or cancel them." confirmLabel="Leave page" variant="warning" />
    </div>
  );
}
