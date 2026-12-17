import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Trash2, Video } from "lucide-react";
import * as tutorCourse from "src/services/tutorCourse.js";
import ConfirmDialog from "src/components/ui/ConfirmDialog.jsx";

const STATUS_META = {
  PUBLISHED: { label: "Published", className: "bg-success-soft text-success" },
  ARCHIVED: { label: "Archived", className: "bg-surface-soft text-ink-muted" },
  DELETE_PENDING: { label: "Deleting", className: "bg-error-soft text-error" },
};

function VideoStatus({ status, progress }) {
  const isReady = status === "READY";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${isReady ? "bg-success-soft text-success" : "bg-surface-soft text-ink-muted"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${isReady ? "bg-success" : "bg-ink-muted/50"}`} aria-hidden="true" />
      {status ?? "PENDING"}
      {!isReady && progress != null ? ` - ${Math.round(progress)}%` : ""}
    </span>
  );
}


export default function CourseDetailPage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCourse(await tutorCourse.getCourse(courseId));
    } catch (e) {
      toast.error(e.message || "Unable to load course");
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    load();
  }, [load]);

  async function doDelete() {
    setBusy(true);
    try {
      await tutorCourse.deleteCourse(courseId);
      toast.success("Course deleted");
      navigate("/tutor/courses");
    } catch (e) {
      toast.error(e.message || "Delete failed");
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  if (loading) return <div className="card p-8 text-sm-fluid text-ink-muted">Loading course…</div>;
  if (!course) {
    return (
      <div className="card p-8 text-sm-fluid text-ink-muted">
        Course not found. <Link to="/tutor/courses" className="link">Back to courses</Link>
      </div>
    );
  }

  const statusMeta = STATUS_META[course.status] ?? STATUS_META.ARCHIVED;
  const lessonCount = course.curriculum?.reduce((n, s) => n + (s.lessons?.length ?? 0), 0) ?? 0;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link to="/tutor/courses" className="mb-4 inline-flex items-center gap-2 text-sm-fluid text-ink-muted transition hover:text-brand">
        <ArrowLeft size={16} aria-hidden="true" />
        Back to courses
      </Link>

      <div className="card overflow-hidden">
        <div className="grid gap-0 md:grid-cols-[280px_minmax(0,1fr)]">
          <div className="bg-surface-soft">
            {course.thumbnailUrl ? (
              <img src={`${import.meta.env.VITE_API_URL}${course.thumbnailUrl}`} alt="" className="h-full min-h-52 w-full object-cover" />
            ) : (
              <div className="flex h-full min-h-52 items-center justify-center text-ink-muted/40">
                <Video size={48} aria-hidden="true" />
              </div>
            )}
          </div>
          <div className="p-6 md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusMeta.className}`}>{statusMeta.label}</span>
                <h1 className="mt-3 page-title">{course.title}</h1>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-3 text-sm-fluid">
              <div className="rounded-lg bg-surface-soft px-3 py-2"><span className="font-semibold text-ink">{course.curriculum?.length ?? 0}</span> <span className="text-ink-muted">sections</span></div>
              <div className="rounded-lg bg-surface-soft px-3 py-2"><span className="font-semibold text-ink">{lessonCount}</span> <span className="text-ink-muted">lessons</span></div>
              <div className="rounded-lg bg-surface-soft px-3 py-2"><span className="font-semibold text-ink">{course.videoCount ?? 0}</span> <span className="text-ink-muted">videos</span></div>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              <Link to={`/tutor/courses/${courseId}/edit`} className="btn-brand inline-flex items-center gap-2 px-4 py-2 text-sm-fluid">
                <Pencil size={16} aria-hidden="true" /> Edit course
              </Link>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-error/30 bg-white px-4 py-2 text-sm-fluid font-medium text-error transition hover:bg-error-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 size={16} aria-hidden="true" /> Remove course
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="card p-6">
          <h2 className="detail-section-title">Description</h2>
          <p className="mt-3 whitespace-pre-line text-sm-fluid leading-relaxed text-ink/75">{course.description || "No description provided."}</p>

          <h2 className="detail-section-title mt-8">Curriculum</h2>
          <div className="mt-4 space-y-4">
            {(course.curriculum ?? []).map((sec, si) => (
              <div key={sec.id} className="rounded-xl border border-border bg-surface-soft/30 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-ink">Section {si + 1}: {sec.title}</h3>
                  <span className="text-xs text-ink-muted">{sec.lessons?.length ?? 0} lessons</span>
                </div>
                <ul className="space-y-2">
                  {(sec.lessons ?? []).map((les, li) => (
                    <li key={les.id} className="rounded-lg border border-border bg-white px-4 py-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <p className="font-medium text-ink">
                            <span className="mr-2 text-ink-muted">{si + 1}.{li + 1}</span>
                            {les.title}
                          </p>
                          <p className="mt-1 text-xs text-ink-muted">
                            {les.type}{les.preview ? " - Preview" : ""}{les.duration ? ` - ${les.duration}` : ""}
                          </p>
                        </div>
                        {les.video ? (
                          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                            <VideoStatus status={les.video.status} />
                          </div>
                        ) : (
                          <span className="text-xs text-ink-muted">No video attached</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <aside className="card h-fit p-6">
          <h2 className="detail-section-title">Course details</h2>
          <dl className="mt-4 space-y-3 text-sm-fluid">
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">Category</dt><dd className="font-medium text-ink">{course.category || "—"}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">Level</dt><dd className="font-medium text-ink">{course.level || "—"}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">Price</dt><dd className="font-medium text-ink">{course.price === 0 ? "Free" : `$${course.price}`}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">Tag</dt><dd className="font-medium text-ink">{course.tag || "—"}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">Videos</dt><dd className="font-medium text-ink">{course.videoCount ?? 0}</dd></div>
          </dl>
          <p className="mt-5 rounded-lg bg-surface-soft p-3 text-xs leading-relaxed text-ink-muted">
            Video status updates after Bunny webhooks reach the backend.
          </p>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={doDelete}
        title="Delete course?"
        description="Permanently delete this course, its curriculum, all its videos, and its Bunny collection. This cannot be undone."
        confirmLabel="Delete course"
        variant="danger"
        isLoading={busy}
      />
    </div>
  );
}
