import { Link, Navigate, useNavigate, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import CourseForm from "src/components/tutor/CourseForm.jsx";
import CourseUploadJobsList from "src/components/tutor/CourseUploadJobsList.jsx";
import ConfirmDialog from "src/components/ui/ConfirmDialog.jsx";
import { useCourseUploadJobs, UPLOAD_JOB_STATUS } from "src/hooks/useCourseUploadJobs.js";
import * as tutorCourse from "src/services/tutorCourse.js";
import { fingerprintFile } from "src/lib/courseUploadSession.js";

export default function CreateCoursePage() {
  const { approved } = useOutletContext();
  const navigate = useNavigate();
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
  } = useCourseUploadJobs();

  const formLocked = courseCreating || (jobs.length > 0 && !allDone);

  async function handleSubmit({ courseData, thumbnailFile, videos }) {
    if (formLocked) return;
    setCourseCreating(true);
    try {
      const course = await tutorCourse.createCourse(courseData, thumbnailFile);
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
    } catch (err) {
      toast.error(err?.message || "Unable to create course");
    } finally {
      setCourseCreating(false);
    }
  }

  function handleGoToCourse() {
    if (!allDone) return;
    clearSession();
    navigate("/tutor/courses");
  }

  if (!approved) return <Navigate to="/tutor/dashboard" replace />;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-8">
        <Link to="/tutor/courses" className="text-sm-fluid text-ink-muted transition hover:text-brand">Back to courses</Link>
        <h1 className="mt-3 page-title">Create Course</h1>
        <p className="mt-2 text-sm-fluid text-ink-muted">Create the course first, then upload lesson videos. Failed or interrupted uploads stay here until you retry or cancel them.</p>
      </div>

      <CourseForm submitting={formLocked} onSubmit={handleSubmit} />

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
