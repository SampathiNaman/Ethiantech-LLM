import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m as Motion } from "motion/react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Image as ImageIcon, Plus, Trash2, Upload, Video } from "lucide-react";
import { slideUp } from "src/lib/animationVariants";

const MODE = {
  CREATE: "create",
  EDIT: "edit",
};

const LESSON_TYPE = {
  VIDEO: "VIDEO",
};

const LEVEL_OPTIONS = [
  { value: "BEGINNER", label: "Beginner" },
  { value: "INTERMEDIATE", label: "Intermediate" },
  { value: "ADVANCED", label: "Advanced" },
];

const CATEGORY_OPTIONS = [
  "Web Development",
  "AI & ML",
  "Data Science",
  "Design",
  "Business",
  "Mobile Dev",
  "Cloud Computing",
  "Marketing",
];

const EMPTY_FORM = {
  title: "",
  headings: "",
  description: "",
  price: "",
  category: "",
  level: "BEGINNER",
  tag: "",
};

const INPUT_BASE = "input h-[44px]";
const LABEL_BASE = "mb-1.5 block text-sm-fluid font-medium text-ink/80";
const ERROR_TEXT = "mt-1.5 text-sm-fluid text-error";

function createLesson() {
  return {
    id: crypto.randomUUID(),
    title: "",
    type: LESSON_TYPE.VIDEO,
    preview: false,
    duration: "",
    videoFile: null,
    video: null,
    thumbnailTime: "",
  };
}

function createSection() {
  return {
    id: crypto.randomUUID(),
    title: "",
    lessons: [createLesson()],
  };
}

function buildInitialForm(course) {
  if (!course) return { ...EMPTY_FORM };
  return {
    title: course.title ?? "",
    headings: course.headings ?? "",
    description: course.description ?? "",
    price: course.price != null ? String(course.price) : "",
    category: course.category ?? "",
    level: course.level ?? "BEGINNER",
    tag: course.tag ?? "",
  };
}

function buildInitialCurriculum(course) {
  const sections = course?.curriculum ?? [];
  if (sections.length === 0) return [createSection()];
  return sections.map((section) => ({
    id: section.id ?? crypto.randomUUID(),
    title: section.title ?? "",
    lessons: (section.lessons ?? []).map((lesson) => ({
      id: lesson.id ?? crypto.randomUUID(),
      title: lesson.title ?? "",
      type: lesson.type ?? LESSON_TYPE.VIDEO,
      preview: Boolean(lesson.preview),
      duration: lesson.duration ?? "",
      thumbnailTime: "",
      videoFile: null,
      video: lesson.video ?? null,
    })),
  }));
}

function toThumbnailMs(thumbnailTimeSec) {
  return Math.round(thumbnailTimeSec * 1000);
}

function validateCourseForm({ form, curriculum, thumbnailFile, mode }) {
  const errors = {};
  const priceValue = Number(form.price);

  if (form.title.trim().length < 3) errors.title = "Title must be at least 3 characters";
  if (!form.headings.trim()) errors.headings = "Headings are required";
  if (form.description.trim().length < 10) errors.description = "Description must be at least 10 characters";
  if (form.price.trim() === "" || !Number.isFinite(priceValue) || !Number.isInteger(priceValue) || priceValue < 0) errors.price = "Enter a whole number price (0 for a free course)";
  if (!form.category) errors.category = "Please select a category";
  if (!form.level) errors.level = "Please select a level";
  if (mode === MODE.CREATE && !thumbnailFile) errors.thumbnail = "Course thumbnail image is required";

  if (curriculum.length === 0) {
    errors.curriculum = "Add at least one section";
    return errors;
  }
  if (curriculum.some((section) => !section.title.trim())) {
    errors.curriculum = "Every section needs a title";
    return errors;
  }
  if (curriculum.some((section) => section.lessons.length === 0)) {
    errors.curriculum = "Every section needs at least one lesson";
    return errors;
  }
  if (curriculum.some((section) => section.lessons.some((lesson) => !lesson.title.trim()))) {
    errors.curriculum = "Every lesson needs a title";
    return errors;
  }

  for (const section of curriculum) {
    for (const lesson of section.lessons) {
      const hasVideo = Boolean(lesson.videoFile || lesson.video);
      if (lesson.type === LESSON_TYPE.VIDEO && !hasVideo) {
        errors.curriculum = "Every video lesson must have a video uploaded";
        return errors;
      }
      if (lesson.thumbnailTime !== "" && !hasVideo) {
        errors.curriculum = "Thumbnail time can only be set when a video is uploaded";
        return errors;
      }
      if (lesson.thumbnailTime !== "") {
        const seconds = Number(lesson.thumbnailTime);
        if (!Number.isFinite(seconds) || seconds < 0) {
          errors.curriculum = "Thumbnail time must be a non-negative number of seconds";
          return errors;
        }
      }
    }
  }

  return errors;
}

function buildSubmitPayload({ form, curriculum }) {
  const videos = [];
  const normalizedCurriculum = curriculum.map((section, sectionIndex) => ({
    id: section.id,
    title: section.title.trim(),
    order: sectionIndex,
    lessons: section.lessons.map((lesson, lessonIndex) => {
      const thumbnailTimeSec = lesson.thumbnailTime === "" ? undefined : Number(lesson.thumbnailTime);
      const thumbnailTime = thumbnailTimeSec === undefined ? undefined : toThumbnailMs(thumbnailTimeSec);

      if (lesson.videoFile) {
        videos.push({
          lessonId: lesson.id,
          name: lesson.videoFile.name,
          file: lesson.videoFile,
          thumbnailTime,
        });
      }

      return {
        id: lesson.id,
        title: lesson.title.trim(),
        order: lessonIndex,
        type: lesson.type,
        preview: lesson.preview,
        ...(lesson.duration ? { duration: lesson.duration } : {}),
      };
    }),
  }));

  const courseData = {
    title: form.title.trim(),
    headings: form.headings.trim(),
    description: form.description.trim(),
    price: Math.trunc(Number(form.price)),
    category: form.category,
    level: form.level,
    tag: form.tag.trim(),
    curriculum: normalizedCurriculum,
  };

  return { courseData, videos };
}

export default function CourseForm({ mode = MODE.CREATE, initialCourse = null, submitting = false, onSubmit }) {
  const [form, setForm] = useState(() => buildInitialForm(initialCourse));
  const [curriculum, setCurriculum] = useState(() => buildInitialCurriculum(initialCourse));
  const [thumbnailFile, setThumbnailFile] = useState(null);
  const [thumbnailPreview, setThumbnailPreview] = useState(null);
  const [expandedSection, setExpandedSection] = useState(0);
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const videoInputRefs = useRef(new Map());
  const thumbInputRef = useRef(null);
  const thumbnailPreviewRef = useRef(null);

  function setThumbnail(file) {
    if (thumbnailPreviewRef.current) URL.revokeObjectURL(thumbnailPreviewRef.current);
    const nextUrl = file ? URL.createObjectURL(file) : null;
    thumbnailPreviewRef.current = nextUrl;
    setThumbnailPreview(nextUrl);
    setThumbnailFile(file);
  }

  useEffect(() => () => {
    if (thumbnailPreviewRef.current) URL.revokeObjectURL(thumbnailPreviewRef.current);
  }, []);

  function handleChange(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (submitted) setErrors((prev) => ({ ...prev, [name]: "" }));
  }

  function updateSection(sectionIndex, updater) {
    setCurriculum((prev) => prev.map((section, index) => (index === sectionIndex ? updater(section) : section)));
  }

  function addSection() {
    setCurriculum((prev) => [...prev, createSection()]);
    setExpandedSection(curriculum.length);
  }

  function removeSection(sectionIndex) {
    setCurriculum((prev) => prev.filter((_, index) => index !== sectionIndex));
  }

  function setSectionTitle(sectionIndex, value) {
    updateSection(sectionIndex, (section) => ({ ...section, title: value }));
  }

  function addLesson(sectionIndex) {
    updateSection(sectionIndex, (section) => ({ ...section, lessons: [...section.lessons, createLesson()] }));
  }

  function removeLesson(sectionIndex, lessonIndex) {
    updateSection(sectionIndex, (section) => ({ ...section, lessons: section.lessons.filter((_, index) => index !== lessonIndex) }));
  }

  function setLesson(sectionIndex, lessonIndex, field, value) {
    updateSection(sectionIndex, (section) => ({
      ...section,
      lessons: section.lessons.map((lesson, index) => (index === lessonIndex ? { ...lesson, [field]: value } : lesson)),
    }));
  }

  function onVideoSelect(sectionIndex, lessonIndex, file) {
    if (file && file.type.startsWith("video/")) setLesson(sectionIndex, lessonIndex, "videoFile", file);
  }

  function removeLessonVideo(sectionIndex, lessonIndex, lessonId) {
    setLesson(sectionIndex, lessonIndex, "videoFile", null);
    const input = videoInputRefs.current.get(lessonId);
    if (input) input.value = "";
  }

  function moveSection(sectionIndex, direction) {
    setCurriculum((prev) => {
      const next = [...prev];
      const targetIndex = sectionIndex + direction;
      if (targetIndex < 0 || targetIndex >= next.length) return prev;
      [next[sectionIndex], next[targetIndex]] = [next[targetIndex], next[sectionIndex]];
      return next;
    });
    setExpandedSection((prev) => (prev === sectionIndex ? sectionIndex + direction : prev === sectionIndex + direction ? sectionIndex : prev));
  }

  function moveLesson(sectionIndex, lessonIndex, direction) {
    updateSection(sectionIndex, (section) => {
      const nextLessons = [...section.lessons];
      const targetIndex = lessonIndex + direction;
      if (targetIndex < 0 || targetIndex >= nextLessons.length) return section;
      [nextLessons[lessonIndex], nextLessons[targetIndex]] = [nextLessons[targetIndex], nextLessons[lessonIndex]];
      return { ...section, lessons: nextLessons };
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    const nextErrors = validateCourseForm({ form, curriculum, thumbnailFile, mode });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const { courseData, videos } = buildSubmitPayload({ form, curriculum });
    await onSubmit({ courseData, thumbnailFile, videos });
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-8">
      <section className="card p-6">
        <h2 className="text-body-lg font-semibold text-ink">Course details</h2>
        <p className="mt-1 text-sm-fluid text-ink-muted">Give learners a clear title, summary, pricing, and cover image.</p>

        <div className="mt-6 grid gap-5">
          <div>
            <label className={LABEL_BASE} htmlFor="course-title">Course title</label>
            <input id="course-title" type="text" name="title" value={form.title} onChange={handleChange} placeholder="e.g. Build a modern React dashboard" className={`${INPUT_BASE} ${errors.title ? "border-error" : ""}`} />
            {errors.title && <p className={ERROR_TEXT}>{errors.title}</p>}
          </div>

          <div>
            <label className={LABEL_BASE} htmlFor="course-headings">Course subtitle</label>
            <input id="course-headings" type="text" name="headings" value={form.headings} onChange={handleChange} placeholder="A short one-line summary" className={`${INPUT_BASE} ${errors.headings ? "border-error" : ""}`} />
            {errors.headings && <p className={ERROR_TEXT}>{errors.headings}</p>}
          </div>

          <div>
            <label className={LABEL_BASE} htmlFor="course-description">Description</label>
            <textarea id="course-description" name="description" value={form.description} onChange={handleChange} rows={5} placeholder="What will students learn in this course?" className={`input min-h-[120px] resize-y py-3 ${errors.description ? "border-error" : ""}`} />
            {errors.description && <p className={ERROR_TEXT}>{errors.description}</p>}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className={LABEL_BASE} htmlFor="course-category">Category</label>
              <select id="course-category" name="category" value={form.category} onChange={handleChange} className={`${INPUT_BASE} ${!form.category ? "text-ink-muted" : ""} ${errors.category ? "border-error" : ""}`}>
                <option value="" disabled>Select category</option>
                {CATEGORY_OPTIONS.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
              {errors.category && <p className={ERROR_TEXT}>{errors.category}</p>}
            </div>
            <div>
              <label className={LABEL_BASE} htmlFor="course-level">Level</label>
              <select id="course-level" name="level" value={form.level} onChange={handleChange} className={`${INPUT_BASE} ${!form.level ? "text-ink-muted" : ""} ${errors.level ? "border-error" : ""}`}>
                <option value="" disabled>Select level</option>
                {LEVEL_OPTIONS.map((level) => <option key={level.value} value={level.value}>{level.label}</option>)}
              </select>
              {errors.level && <p className={ERROR_TEXT}>{errors.level}</p>}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
              <div>
              <label className={LABEL_BASE} htmlFor="course-price">Price (USD)</label>
              <input id="course-price" type="number" min="0" step="1" inputMode="numeric" name="price" value={form.price} onChange={handleChange} placeholder="0" className={`${INPUT_BASE} ${errors.price ? "border-error" : ""}`} />
              {errors.price ? <p className={ERROR_TEXT}>{errors.price}</p> : <p className="mt-1.5 text-xs text-ink-muted">Set to 0 for a free course.</p>}
            </div>
            <div>
              <label className={LABEL_BASE} htmlFor="course-tag">Tag <span className="font-normal text-ink-muted">(optional)</span></label>
              <input id="course-tag" type="text" name="tag" value={form.tag} onChange={handleChange} placeholder="e.g. Featured" className={INPUT_BASE} />
            </div>
          </div>

          <div>
            <label className={LABEL_BASE} htmlFor="course-thumbnail">
              Course thumbnail {mode === MODE.EDIT && <span className="font-normal text-ink-muted">(leave empty to keep current)</span>}
            </label>
            <input ref={thumbInputRef} id="course-thumbnail" type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { setThumbnail(e.target.files?.[0] ?? null); if (submitted) setErrors((prev) => ({ ...prev, thumbnail: "" })); }} />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => thumbInputRef.current?.click()} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid">
                <Upload size={14} aria-hidden="true" /> {thumbnailFile || (mode === MODE.EDIT && initialCourse?.thumbnailUrl) ? "Replace thumbnail" : "Upload thumbnail"}
              </button>
              {thumbnailFile ? <span className="text-sm-fluid text-ink-muted truncate">{thumbnailFile.name}</span> : null}
            </div>
            {(thumbnailPreview || (mode === MODE.EDIT && initialCourse?.thumbnailUrl)) && (
              <img
                src={thumbnailPreview || `${import.meta.env.VITE_API_URL}${initialCourse.thumbnailUrl}`}
                alt="Course thumbnail preview"
                className="mt-3 h-36 w-full max-w-sm rounded-xl border border-border object-cover"
              />
            )}
            {errors.thumbnail && <p className={ERROR_TEXT}>{errors.thumbnail}</p>}
          </div>
        </div>
      </section>

      <section className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-body-lg font-semibold text-ink">Curriculum</h2>
            <p className="mt-1 text-sm-fluid text-ink-muted">Organize sections and lessons. Add a video and optional thumbnail timestamp.</p>
          </div>
          <button type="button" onClick={addSection} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid">
            <Plus size={15} aria-hidden="true" /> Add section
          </button>
        </div>

        <div className="mt-6 space-y-4">
          {curriculum.map((section, sectionIndex) => {
            const isExpanded = expandedSection === sectionIndex;
            return (
              <div key={section.id} className="rounded-xl border border-border bg-surface-soft/30">
                <div className="flex items-center gap-2 px-4 py-3">
                  <button type="button" onClick={() => setExpandedSection(isExpanded ? -1 : sectionIndex)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-ink-muted border border-border">
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Section {sectionIndex + 1}</p>
                      <p className="truncate text-sm-fluid font-semibold text-ink">{section.title || "Untitled section"}</p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => moveSection(sectionIndex, -1)} disabled={sectionIndex === 0} className="rounded-lg p-2 text-ink-muted hover:bg-white hover:text-ink disabled:opacity-30" aria-label="Move section up"><ArrowUp size={16} /></button>
                    <button type="button" onClick={() => moveSection(sectionIndex, 1)} disabled={sectionIndex === curriculum.length - 1} className="rounded-lg p-2 text-ink-muted hover:bg-white hover:text-ink disabled:opacity-30" aria-label="Move section down"><ArrowDown size={16} /></button>
                    {curriculum.length > 1 && <button type="button" onClick={() => removeSection(sectionIndex)} className="rounded-lg p-2 text-ink-muted hover:bg-error-soft hover:text-error" aria-label="Remove section"><Trash2 size={16} /></button>}
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <Motion.div key="section-body" variants={slideUp} initial="hidden" animate="visible" exit="exit" className="border-t border-border px-4 pb-4 pt-4">
                      <label className={LABEL_BASE} htmlFor={`section-title-${section.id}`}>Section title</label>
                      <input id={`section-title-${section.id}`} type="text" value={section.title} onChange={(e) => setSectionTitle(sectionIndex, e.target.value)} placeholder="e.g. Getting started" className={`${INPUT_BASE} mb-4`} />

                      <div className="space-y-3">
                        {section.lessons.map((lesson, lessonIndex) => (
                          <div key={lesson.id} className="rounded-xl border border-border bg-white p-4">
                            <div className="flex flex-col gap-3">
                              <div className="flex items-start gap-3">
                                <span className="mt-2 shrink-0 text-xs font-medium text-ink-muted">{sectionIndex + 1}.{lessonIndex + 1}</span>
                                <div className="grid min-w-0 flex-1 gap-3 md:grid-cols-[minmax(0,1fr)_180px]">
                                  <div>
                                    <label className="mb-1 block text-xs font-medium text-ink-muted" htmlFor={`lesson-title-${lesson.id}`}>Lesson title</label>
                                    <input id={`lesson-title-${lesson.id}`} type="text" value={lesson.title} onChange={(e) => setLesson(sectionIndex, lessonIndex, "title", e.target.value)} placeholder="Lesson title" className={`${INPUT_BASE} !h-[42px]`} />
                                  </div>
                                  <div>
                                    <label className="mb-1 block text-xs font-medium text-ink-muted" htmlFor={`lesson-thumb-${lesson.id}`}>Thumbnail time (sec)</label>
                                    <div className="relative">
                                      <ImageIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
                                      <input id={`lesson-thumb-${lesson.id}`} type="number" min="0" step="1" value={lesson.thumbnailTime} onChange={(e) => setLesson(sectionIndex, lessonIndex, "thumbnailTime", e.target.value)} placeholder="e.g. 5" className={`${INPUT_BASE} !h-[42px] pl-9`} />
                                    </div>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button type="button" onClick={() => moveLesson(sectionIndex, lessonIndex, -1)} disabled={lessonIndex === 0} className="rounded-lg p-2 text-ink-muted hover:bg-surface-soft hover:text-ink disabled:opacity-30" aria-label="Move lesson up"><ArrowUp size={15} /></button>
                                  <button type="button" onClick={() => moveLesson(sectionIndex, lessonIndex, 1)} disabled={lessonIndex === section.lessons.length - 1} className="rounded-lg p-2 text-ink-muted hover:bg-surface-soft hover:text-ink disabled:opacity-30" aria-label="Move lesson down"><ArrowDown size={15} /></button>
                                  {section.lessons.length > 1 && <button type="button" onClick={() => removeLesson(sectionIndex, lessonIndex)} className="rounded-lg p-2 text-ink-muted hover:bg-error-soft hover:text-error" aria-label="Remove lesson"><Trash2 size={15} /></button>}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 pl-0 sm:pl-7">
                                <input type="file" accept="video/*" className="hidden" ref={(el) => { if (el) videoInputRefs.current.set(lesson.id, el); else videoInputRefs.current.delete(lesson.id); }} onChange={(e) => onVideoSelect(sectionIndex, lessonIndex, e.target.files?.[0])} />
                                {lesson.videoFile ? (
                                  <span className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-surface-soft px-3 py-2 text-sm-fluid text-ink">
                                    <Video size={15} className="shrink-0 text-brand" aria-hidden="true" />
                                    <span className="truncate">{lesson.videoFile.name}</span>
                                    <button type="button" onClick={() => removeLessonVideo(sectionIndex, lessonIndex, lesson.id)} className="shrink-0 rounded p-1 text-ink-muted hover:text-error" aria-label="Remove selected video"><Trash2 size={14} /></button>
                                  </span>
                                ) : lesson.video ? (
                                  <span className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-surface-soft px-3 py-2 text-sm-fluid text-ink">
                                    <Video size={15} className="shrink-0 text-brand" aria-hidden="true" />
                                    <span className="truncate">{lesson.video.name || "Attached video"}</span>
                                  </span>
                                ) : null}
                                {!lesson.video && !lesson.videoFile && (
                                  <button type="button" onClick={() => videoInputRefs.current.get(lesson.id)?.click()} className="btn-outline inline-flex items-center gap-2 px-3 py-2 text-sm-fluid">
                                    <Upload size={14} aria-hidden="true" /> Upload video
                                  </button>
                                )}
                                <label className="inline-flex items-center gap-2 text-sm-fluid text-ink-muted">
                                  <input type="checkbox" checked={lesson.preview} onChange={(e) => setLesson(sectionIndex, lessonIndex, "preview", e.target.checked)} />
                                  Free preview
                                </label>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      <button type="button" onClick={() => addLesson(sectionIndex)} className="mt-4 inline-flex items-center gap-2 text-sm-fluid font-medium text-brand hover:underline">
                        <Plus size={15} aria-hidden="true" /> Add lesson
                      </button>
                    </Motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
        {errors.curriculum && <p className="mt-4 rounded-lg bg-error-soft px-3 py-2 text-sm-fluid text-error">{errors.curriculum}</p>}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Motion.button type="submit" whileTap={{ scale: 0.98 }} disabled={submitting} className="btn-brand inline-flex min-w-[180px] items-center justify-center gap-2 px-5 py-3 text-sm-fluid disabled:cursor-default disabled:opacity-60">
          {submitting ? (mode === MODE.EDIT ? "Saving..." : "Creating...") : (mode === MODE.EDIT ? "Save changes" : "Create course")}
        </Motion.button>
      </div>
    </form>
  );
}
