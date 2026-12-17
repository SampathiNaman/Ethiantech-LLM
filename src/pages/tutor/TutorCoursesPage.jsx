import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import { m as Motion, useReducedMotion } from "motion/react";
import { BookOpen, Eye, Lock, Pencil, Plus, Search, Trash2, Video } from "lucide-react";
import * as tutorCourse from "src/services/tutorCourse.js";
import ConfirmDialog from "src/components/ui/ConfirmDialog.jsx";
import { createStaggerItem, fadeIn, viewportOnce } from "src/lib/animationVariants";

const STATUS_META = {
  PUBLISHED: { label: "Published", className: "bg-success-soft text-success" },
  ARCHIVED: { label: "Archived", className: "bg-surface-soft text-ink-muted" },
  DELETE_PENDING: { label: "Deleting", className: "bg-error-soft text-error" },
};

function ActionIcon({ as = "button", label, className = "", ...props }) {
  const Tag = as;
  const base =
    "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-ink-muted transition hover:border-brand/30 hover:bg-brand/5 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30 disabled:cursor-not-allowed disabled:opacity-40";
  return <Tag aria-label={label} title={label} className={`${base} ${className}`} {...props} />;
}

export default function TutorCoursesPage() {
  const { approved } = useOutletContext();
  const shouldReduceMotion = useReducedMotion();
  const staggerItem = useMemo(() => createStaggerItem(!!shouldReduceMotion), [shouldReduceMotion]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [confirmId, setConfirmId] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await tutorCourse.listCourses(status || undefined));
    } catch (e) {
      toast.error(e.message || "Unable to load courses");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? items.filter((c) => c.title.toLowerCase().includes(q)) : items;
  }, [items, search]);


  async function doDelete() {
    setBusy(true);
    try {
      await tutorCourse.deleteCourse(confirmId);
      toast.success("Course deleted");
      setConfirmId(null);
      load();
    } catch (e) {
      toast.error(e.message || "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="page-title">My Courses</h1>
          <p className="mt-1 text-sm-fluid text-ink-muted">
            Manage, preview, and update your course catalog.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block min-w-0 sm:w-64">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <input
              className="input h-10 w-full pl-9"
              placeholder="Search courses"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search courses"
            />
          </label>
          <select
            className="input h-10 sm:w-44"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          {approved ? (
            <Link to="/tutor/create-course" className="btn-brand inline-flex h-10 shrink-0 items-center justify-center gap-2 px-4 text-sm-fluid">
              <Plus size={16} aria-hidden="true" />
              Create Course
            </Link>
          ) : (
            <span
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-soft px-4 text-sm-fluid text-ink-muted"
              title="Publishing unlocks once an admin approves your account."
            >
              <Lock size={14} aria-hidden="true" />
              Create Course
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="card overflow-hidden">
              <div className="aspect-video animate-pulse bg-surface-soft" />
              <div className="space-y-3 p-5">
                <div className="h-5 w-3/4 animate-pulse rounded bg-surface-soft" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-surface-soft" />
                <div className="h-9 animate-pulse rounded bg-surface-soft" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand/10 text-brand">
            <BookOpen size={28} aria-hidden="true" />
          </div>
          <h2 className="text-body-lg font-semibold text-ink">No courses found</h2>
          <p className="mt-2 max-w-md text-sm-fluid text-ink-muted">
            {items.length === 0
              ? "Create your first course to start building your catalog."
              : "Try adjusting your search or status filter."}
          </p>
          {approved && items.length === 0 ? (
            <Link to="/tutor/create-course" className="btn-brand mt-6 inline-flex items-center gap-2 px-4 py-2 text-sm-fluid">
              <Plus size={16} aria-hidden="true" />
              Create Course
            </Link>
          ) : null}
        </div>
      ) : (
        <Motion.div
          variants={fadeIn}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3"
        >
          {filtered.map((course, i) => {
            const statusMeta = STATUS_META[course.status] ?? STATUS_META.ARCHIVED;
            return (
              <Motion.article key={course.id} variants={staggerItem} custom={i} className="card card-hover group flex h-full flex-col overflow-hidden">
                <Link to={`/tutor/courses/${course.id}`} className="relative block aspect-video overflow-hidden bg-surface-soft">
                  {course.thumbnailUrl ? (
                    <img
                      src={`${import.meta.env.VITE_API_URL}${course.thumbnailUrl}`}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-ink-muted/50">
                      <BookOpen size={40} aria-hidden="true" />
                    </div>
                  )}
                  <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-xs font-semibold ${statusMeta.className}`}>
                    {statusMeta.label}
                  </span>
                </Link>

                <div className="flex flex-1 flex-col p-5">
                    <div className="min-w-0 flex-1">
                      <Link to={`/tutor/courses/${course.id}`} className="line-clamp-2 text-body-lg font-semibold text-ink transition hover:text-brand">
                        {course.title}
                      </Link>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm-fluid text-ink-muted">
                        <span className="font-medium text-ink">{course.price === 0 ? "Free" : `$${course.price}`}</span>
                        <span className="inline-flex items-center gap-1.5">
                          <Video size={14} aria-hidden="true" />
                          {course.videoCount ?? 0} video{(course.videoCount ?? 0) === 1 ? "" : "s"}
                        </span>
                        {course.category ? <span className="truncate">{course.category}</span> : null}
                      </div>
                    </div>

                  <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
                    <div className="flex items-center gap-2">
                      <ActionIcon as={Link} to={`/tutor/courses/${course.id}`} label="View course">
                        <Eye size={16} aria-hidden="true" />
                      </ActionIcon>
                      <ActionIcon as={Link} to={`/tutor/courses/${course.id}/edit`} label="Edit course">
                        <Pencil size={16} aria-hidden="true" />
                      </ActionIcon>
                    </div>
                    <ActionIcon
                      label="Delete course"
                      disabled={busy}
                      onClick={() => setConfirmId(course.id)}
                      className="hover:border-error/30 hover:bg-error-soft hover:text-error"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </ActionIcon>
                  </div>
                </div>
              </Motion.article>
            );
          })}
        </Motion.div>
      )}

      <ConfirmDialog
        open={!!confirmId}
        onCancel={() => setConfirmId(null)}
        onConfirm={doDelete}
        title="Delete course?"
        description="Permanently delete this course, its videos, and its Bunny collection. This cannot be undone."
        confirmLabel="Delete course"
        variant="danger"
        isLoading={busy}
      />
    </div>
  );
}
