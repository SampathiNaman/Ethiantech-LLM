import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Upload, XCircle } from "lucide-react";
import * as tutorCourse from "src/services/tutorCourse.js";
import { uploadLessonVideo } from "src/services/bunnyStream.js";
import CourseForm from "src/components/tutor/CourseForm.jsx";
import ConfirmDialog from "src/components/ui/ConfirmDialog.jsx";
import { clearUploadSession, fingerprintFile, loadUploadSession, matchesFingerprint, saveUploadSession } from "src/lib/courseUploadSession.js";

function jobKey(job) { return `${job.courseId || ""}:${job.lessonId}:${job.kind || "upload"}:${job.existingVideoId || "new"}`; }
function statusLabel(job) {
  if (job.status === "uploading") return `Uploading ${job.progress ?? 0}%`;
  if (job.status === "creating") return "Creating upload...";
  if (job.status === "uploaded") return "Uploaded, processing";
  if (job.status === "done") return "Completed";
  if (job.status === "failed") return "Failed";
  if (job.status === "canceled") return "Canceled";
  if (job.status === "needs_file") return "Select the same file to resume";
  return "Pending";
}

export default function EditCoursePage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const { approved } = useOutletContext();
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState("idle");
  const [jobs, setJobs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState(null);
  const filesRef = useRef(new Map());
  const abortRef = useRef(new Map());
  const jobsRef = useRef([]);
  jobsRef.current = jobs;

  const hasInFlight = jobs.some((j) => ["creating", "uploading", "pending"].includes(j.status));
  const allDone = jobs.length > 0 && jobs.every((j) => j.status === "done" || j.status === "uploaded");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const c = await tutorCourse.getCourse(courseId);
        if (active) setCourse(c);
      } catch (e) {
        toast.error(e.message || "Unable to load course");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [courseId]);

  useEffect(() => {
    const s = loadUploadSession("edit", courseId);
    if (!s?.courseId || s.courseId !== courseId || s.mode !== "edit" || !Array.isArray(s.jobs)) return;
    setJobs(s.jobs.map((j) => ({
      ...j,
      status: ["uploading", "creating", "pending"].includes(j.status) ? (j.kind === "upload" ? "needs_file" : "pending") : j.status,
      progress: j.progress ?? 0,
      error: ["uploading", "creating"].includes(j.status) ? "Interrupted. Select the original file to resume." : (j.error ?? null),
    })));
    setPhase("failed");
  }, [courseId]);

  useEffect(() => {
    if (!courseId) return;
    if (phase === "completed" || jobs.length === 0) {
      clearUploadSession("edit", courseId);
      return;
    }
    saveUploadSession({ mode: "edit", courseId, jobs: jobs.map((j) => { const { file: _file, ...rest } = j; return rest; }) });
  }, [courseId, jobs, phase]);

  useEffect(() => {
    function onBeforeUnload(e) { if (!busy && !hasInFlight && phase !== "saving") return; e.preventDefault(); e.returnValue = ""; }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [busy, hasInFlight, phase]);

  useEffect(() => {
    function onDocClick(e) {
      if (!hasInFlight && phase !== "saving") return;
      const a = e.target?.closest?.("a[href]");
      if (!a) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("http") || a.target === "_blank") return;
      e.preventDefault(); setPendingNav(href); setLeaveOpen(true);
    }
    document.addEventListener("click", onDocClick, true);
    return () => document.removeEventListener("click", onDocClick, true);
  }, [hasInFlight, phase]);

  const updateJob = useCallback((key, patch) => {
    setJobs((prev) => prev.map((j) => (jobKey(j) === key ? { ...j, ...patch } : j)));
  }, []);

  const runJob = useCallback(async (job) => {
    const key = jobKey(job);
    const file = filesRef.current.get(key);
    if (!file) { updateJob(key, { status: "needs_file", error: "Select the original file to continue." }); return false; }
    const controller = new AbortController();
    abortRef.current.set(key, controller);
    updateJob(key, { status: "creating", error: null });
    const activeCourseId = job.courseId || courseId;
    try {
      const video = await uploadLessonVideo({
        courseId: activeCourseId,
        lessonId: job.lessonId,
        file,
        title: job.title,
        thumbnailTime: job.thumbnailTime,
        bunnyVideoId: job.bunnyVideoId,
        signal: controller.signal,
        onCreated: (created) => updateJob(key, { courseVideoId: created.id, bunnyVideoId: created.bunnyVideoId }),
        onProgress: (progress) => updateJob(key, { status: "uploading", progress }),
      });
      updateJob(key, { status: "uploaded", progress: 100, bunnyVideoId: video.bunnyVideoId, courseVideoId: video.id });
      return true;
    } catch (err) {
      if (err?.name === "AbortError") updateJob(key, { status: "canceled", error: "Canceled" });
      else updateJob(key, { status: "failed", error: err?.message || "Upload failed" });
      return false;
    } finally {
      abortRef.current.delete(key);
    }
  }, [courseId, updateJob]);

  const runJobs = useCallback(async (list) => {
    setPhase("uploading");
    await Promise.allSettled(list.map((j) => runJob(j)));
    const latest = jobsRef.current;
    const ok = latest.length > 0 && latest.every((j) => j.status === "uploaded" || j.status === "done");
    setPhase(ok ? "completed" : "failed");
    if (ok) { toast.success("Course saved and all uploads completed."); clearUploadSession("edit", courseId); }
  }, [runJob, courseId]);

  async function handleSubmit({ courseData, videos }) {
    if (busy || hasInFlight || phase === "saving") return;
    setBusy(true);
    setPhase("saving");
    try {
      const { curriculum, ...scalars } = courseData;
      await tutorCourse.updateCourse(courseId, scalars);
      await tutorCourse.replaceCurriculum(courseId, curriculum);
      const nextJobs = videos.map((v) => ({ ...v, courseId, status: "pending", progress: 0, error: null, fingerprint: v.file ? fingerprintFile(v.file) : null }));
      for (const v of nextJobs) if (v.file) filesRef.current.set(jobKey(v), v.file);
      setJobs(nextJobs);
      if (nextJobs.length === 0) {
        setPhase("completed");
        clearUploadSession("edit", courseId);
        toast.success("Course updated");
        navigate(`/tutor/courses/${courseId}`);
        return;
      }
      saveUploadSession({ mode: "edit", courseId, jobs: nextJobs.map((j) => { const { file: _file, ...rest } = j; return rest; }) });
      setBusy(false);
      await runJobs(nextJobs);
      return;
    } catch (e) {
      toast.error(e.message || "Unable to save course");
      setPhase(jobs.length ? "failed" : "idle");
    } finally {
      setBusy(false);
    }
  }

  async function handleRetry(job) { updateJob(jobKey(job), { status: "pending", error: null }); setPhase("uploading"); await runJobs([{ ...job, status: "pending" }]); }
  async function handleCancel(job) {
    const key = jobKey(job);
    abortRef.current.get(key)?.abort();
    if (job.courseVideoId) { try { await tutorCourse.deleteVideo(courseId, job.courseVideoId); } catch { /* best effort */ } }
    filesRef.current.delete(key);
    updateJob(key, { status: "canceled", error: "Canceled", courseVideoId: undefined, bunnyVideoId: undefined, progress: 0 });
    setPhase("failed");
  }
  function handlePickResumeFile(job, file) {
    if (!file) return;
    if (job.fingerprint && !matchesFingerprint(file, job.fingerprint)) { toast.error("Selected file does not match the original file (name/size/last modified)."); return; }
    filesRef.current.set(jobKey(job), file);
    updateJob(jobKey(job), { status: "pending", error: null, fingerprint: job.fingerprint || fingerprintFile(file) });
  }

  if (!approved) return <Navigate to="/tutor/dashboard" replace />;
  if (loading) return <div className="card p-8 text-sm-fluid text-ink-muted">Loading course...</div>;
  if (!course) {
    return (
      <div className="card p-8 text-sm-fluid text-ink-muted">
        Course not found. <Link to="/tutor/courses" className="link">Back to courses</Link>
      </div>
    );
  }

  const doneCount = jobs.filter((j) => j.status === "done" || j.status === "uploaded").length;
  const overallPct = jobs.length ? Math.round(jobs.reduce((n, j) => n + (j.status === "done" || j.status === "uploaded" ? 100 : (j.progress || 0)), 0) / jobs.length) : 0;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-8">
        <Link to={`/tutor/courses/${courseId}`} className="text-sm-fluid text-ink-muted transition hover:text-brand">Back to course</Link>
        <h1 className="mt-3 page-title">Edit Course</h1>
        <p className="mt-2 text-sm-fluid text-ink-muted">Update course details, curriculum, and lesson videos.</p>
      </div>

      <CourseForm key={course.id} mode="edit" initialCourse={course} submitting={busy || hasInFlight || phase === "saving"} onSubmit={handleSubmit} />

      {jobs.length > 0 && (
        <div className="card mt-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-body-lg font-semibold text-ink">Upload tasks</h2>
              <p className="mt-1 text-sm-fluid text-ink-muted">{allDone ? "All uploads completed." : hasInFlight ? "Uploads in progress. Do not leave this page." : "Some uploads need attention."}</p>
            </div>
            <div className="text-sm-fluid text-ink-muted">{doneCount}/{jobs.length} done · {overallPct}%</div>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-soft"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${overallPct}%` }} /></div>
          <div className="mt-5 space-y-3">
            {jobs.map((job) => {
              const key = jobKey(job);
              const file = filesRef.current.get(key);
              return (
                <div key={key} className="rounded-xl border border-border bg-surface-soft/30 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink truncate">{job.title}</p>
                      <p className="mt-1 text-xs text-ink-muted">Video upload · {statusLabel(job)}</p>
                      {job.error && <p className="mt-1 text-xs text-error">{job.error}</p>}
                      {file && <p className="mt-1 text-xs text-ink-muted truncate">File: {file.name}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {(job.status === "uploading" || job.status === "creating") && <Loader2 size={16} className="animate-spin text-brand" />}
                      {(job.status === "uploaded" || job.status === "done") && <CheckCircle2 size={16} className="text-success" />}
                      {job.status === "failed" && <AlertTriangle size={16} className="text-error" />}
                      {job.status === "canceled" && <XCircle size={16} className="text-ink-muted" />}
                    </div>
                  </div>
                  {job.kind === "upload" && (job.status === "needs_file" || (job.status === "failed" && !file)) && (
                    <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-sm-fluid text-ink">
                      <Upload size={14} /><span>Select original file</span>
                      <input type="file" accept="video/*" className="hidden" onChange={(e) => handlePickResumeFile(job, e.target.files?.[0])} />
                    </label>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(job.status === "failed" || job.status === "canceled" || job.status === "needs_file") && (
                      <button type="button" onClick={() => handleRetry(job)} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid"><RefreshCw size={14} /> Retry</button>
                    )}
                    {job.kind === "upload" && ["uploading", "creating", "pending", "failed", "needs_file"].includes(job.status) && (
                      <button type="button" onClick={() => handleCancel(job)} className="inline-flex items-center gap-2 rounded-lg border border-error/30 bg-white px-3 py-2 text-sm-fluid text-error">Cancel upload</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={() => { clearUploadSession("edit", courseId); navigate(`/tutor/courses/${courseId}`); }} disabled={hasInFlight || phase === "saving"} className="btn-brand px-4 py-2 text-sm-fluid disabled:opacity-50">{allDone ? "Go to course" : "Go to course"}</button>
            {!allDone && !hasInFlight && jobs.some((j) => ["failed", "needs_file", "pending", "canceled"].includes(j.status)) && (
              <button type="button" onClick={() => runJobs(jobsRef.current.filter((j) => ["failed", "pending", "canceled"].includes(j.status)))} className="btn-outline px-4 py-2 text-sm-fluid">Retry remaining</button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog open={leaveOpen} onCancel={() => { setLeaveOpen(false); setPendingNav(null); }} onConfirm={() => { const to = pendingNav; setLeaveOpen(false); setPendingNav(null); if (to) navigate(to); }} title="Leave while uploads are in progress?" description="Uploads may be interrupted. You can resume from this page later." confirmLabel="Leave page" variant="warning" />
    </div>
  );
}


