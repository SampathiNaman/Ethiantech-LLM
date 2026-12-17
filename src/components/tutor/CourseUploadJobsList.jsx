import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Upload, XCircle } from "lucide-react";
import { UPLOAD_JOB_STATUS, canCancelJob, jobKey, statusLabel } from "src/hooks/useCourseUploadJobs.js";

function CourseUploadJobCard({ job, file, onPickFile, onRetry, onCancel }) {
  const showFilePicker = job.status === UPLOAD_JOB_STATUS.NEEDS_FILE || (job.status === UPLOAD_JOB_STATUS.FAILED && !file);
  const showRetry = job.status === UPLOAD_JOB_STATUS.FAILED && Boolean(file);
  const cancelable = canCancelJob(job);

  return (
    <div className="rounded-xl border border-border bg-surface-soft/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-ink truncate">{job.name}</p>
          <p className="mt-1 text-xs text-ink-muted">Video upload - {statusLabel(job.status, job.progress)}</p>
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
          <button type="button" onClick={onRetry} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid">
            <RefreshCw size={14} /> Retry
          </button>
        )}

        {showFilePicker && (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-sm-fluid text-ink">
            <Upload size={14} /><span>Select original file</span>
            <input type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; onPickFile(f); }} />
          </label>
        )}

        {cancelable && (
          <button type="button" onClick={onCancel} disabled={job.status === UPLOAD_JOB_STATUS.CANCELING} className="inline-flex items-center gap-2 rounded-lg border border-error/30 bg-white px-3 py-2 text-sm-fluid text-error disabled:opacity-50">
            <XCircle size={14} /> {job.status === UPLOAD_JOB_STATUS.CANCELING ? "Canceling..." : "Cancel upload"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function CourseUploadJobsList({ jobs, getFile, hasActiveWork, hasAnyCanceling, allDone, doneCount, overallPct, retryAllCount, onRetryAll, onResume, onCancel, onPickFile, onGoToCourse }) {
  if (jobs.length === 0) return null;

  return (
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
          <div className="text-sm-fluid text-ink-muted">{doneCount}/{jobs.length} done - {overallPct}%</div>
          {retryAllCount > 1 && (
            <button type="button" onClick={onRetryAll} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid">
              <RefreshCw size={14} /> Retry all failed
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-soft"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${overallPct}%` }} /></div>

      <div className="mt-5 space-y-3">
        {jobs.map((job) => (
          <CourseUploadJobCard
            key={jobKey(job)}
            job={job}
            file={getFile(job)}
            onPickFile={(file) => onPickFile(job, file)}
            onRetry={() => onResume(job)}
            onCancel={() => onCancel(job)}
          />
        ))}
      </div>

      {allDone && (
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={onGoToCourse} className="btn-brand px-4 py-2 text-sm-fluid">Go to courses</button>
        </div>
      )}
    </div>
  );
}
