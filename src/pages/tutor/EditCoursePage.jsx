import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { toast } from "sonner";
import CourseForm from "src/components/tutor/CourseForm.jsx";
import CourseUploadJobsList from "src/components/tutor/CourseUploadJobsList.jsx";
import ConfirmDialog from "src/components/ui/ConfirmDialog.jsx";
import { useCourseUploadJobs, UPLOAD_JOB_STATUS } from "src/hooks/useCourseUploadJobs.js";
import * as tutorCourse from "src/services/tutorCourse.js";
import { fingerprintFile } from "src/lib/courseUploadSession.js";

export default function EditCoursePage() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const { approved } = useOutletContext();
  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const {
    jobs,
    courseCreating,
    setCourseCreating,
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
  } = useCourseUploadJobs({ sessionKey: `editCourse:${courseId}` });

  const saving = courseCreating;
  const formLocked = saving || (jobs.length > 0 && !allDone);

  useEffect(() => {
    let active = true;
    setLoading(true);
    tutorCourse
      .getCourse(courseId)
      .then((data) => {
        if (active) setCourse(data);
      })
      .catch((err) => {
        if (active) toast.error(err?.message || "Unable to load course");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  async function handleSubmit({ courseData, thumbnailFile, videos }) {
    if (formLocked) return;
    setCourseCreating(true);
    try {
      await tutorCourse.updateCourse(courseId, courseData, thumbnailFile);
      await tutorCourse.replaceCurriculum(courseId, courseData.curriculum);

      const nextJobs = videos.map((video) => {
        const job = {
          courseId: course.id,
          lessonId: video.lessonId,
          name: video.name,
          thumbnailTime: video.thumbnailTime ?? null,
          status: UPLOAD_JOB_STATUS.PENDING,
          progress: 0,
          error: null,
          fingerprint: fingerprintFile(video.file),
          bunnyVideoId: null,
          courseVideoId: null,
        };
        registerJobFile(job, video.file);
        return job;
      });
      addJobs(nextJobs);
      await runJobs(nextJobs);
      if (nextJobs.length === 0) toast.success("Course saved.");
    } catch (err) {
      toast.error(err?.message || "Unable to save course");
    } finally {
      setCourseCreating(false);
    }
  }

  function handleGoToCourse() {
    if (!allDone) return;
    clearSession();
    navigate(`/tutor/courses/${courseId}`);
  }

  if (!approved) return <Navigate to="/tutor/dashboard" replace />;
  if (loading) return <div className="card p-8 text-sm-fluid text-ink-muted">Loading course…</div>;
  if (!course) {
    return (
      <div className="card p-8 text-sm-fluid text-ink-muted">
        Course not found. <Link to="/tutor/courses" className="link">Back to courses</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-8">
        <Link to={`/tutor/courses/${courseId}`} className="text-sm-fluid text-ink-muted transition hover:text-brand">Back to course</Link>
        <h1 className="mt-3 page-title">Edit Course</h1>
        <p className="mt-2 text-sm-fluid text-ink-muted">Update the details and curriculum, then upload videos for any newly added lessons. Failed or interrupted uploads stay here until you retry or cancel them.</p>
      </div>

      <CourseForm mode="edit" initialCourse={course} submitting={formLocked} onSubmit={handleSubmit} />

      <CourseUploadJobsList
        jobs={jobs}
        getFile={getFile}
        hasActiveWork={hasActiveWork}
        hasAnyCanceling={hasAnyCanceling}
        allDone={allDone}
        doneCount={doneCount}
        overallPct={overallPct}
        retryAllCount={retryAllCount}
        onRetryAll={handleRetryAll}
        onResume={handleResume}
        onCancel={handleCancel}
        onPickFile={handlePickFile}
        onGoToCourse={handleGoToCourse}
      />

      <ConfirmDialog open={leaveOpen} onCancel={() => { setLeaveOpen(false); setPendingNav(null); }} onConfirm={() => { const to = pendingNav; setLeaveOpen(false); setPendingNav(null); if (to) navigate(to); }} title="Leave while uploads are in progress?" description="Active uploads may be interrupted. Failed or interrupted uploads stay saved here until you retry or cancel them." confirmLabel="Leave page" variant="warning" />
    </div>
  );
}
