import { useEffect, useRef } from "react";
import playerjs from "player.js";

export default function BunnyPlayer({
  src,
  title = "Video player",
  className = "aspect-video w-full bg-black",
  loading = "eager",
  allow = "autoplay; encrypted-media; picture-in-picture; fullscreen",
  allowFullScreen = true,
  resumeAtSeconds = 0,
  fallback = null,
  onReady,
  onTimeUpdate,
  onEnded,
  onError,
}) {
  const iframeRef = useRef(null);
  const handlersRef = useRef({
    onReady,
    onTimeUpdate,
    onEnded,
    onError,
  });
  const resumeAtSecondsRef = useRef(resumeAtSeconds);
  const didResumeRef = useRef(false);

  useEffect(() => {
    handlersRef.current = { onReady, onTimeUpdate, onEnded, onError };
  });

  useEffect(() => {
    resumeAtSecondsRef.current = resumeAtSeconds;
  }, [resumeAtSeconds]);

  useEffect(() => {
    didResumeRef.current = false;
  }, [src]);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || !src) return undefined;

    let messageHandler;
    const originalAddEvent = playerjs.addEvent;
    playerjs.addEvent = (elem, type, handler) => {
      if (elem === window && type === "message") messageHandler = handler;
      return originalAddEvent(elem, type, handler);
    };

    const player = new playerjs.Player(iframe);
    playerjs.addEvent = originalAddEvent;

    const handleReady = () => {
      const resumeTime = Number(resumeAtSecondsRef.current) || 0;
      if (!didResumeRef.current && resumeTime > 0) {
        didResumeRef.current = true;
        try {
          player.setCurrentTime(resumeTime);
        } catch {
          didResumeRef.current = false;
        }
      }
      handlersRef.current.onReady?.(player);
    };
    const handleTimeUpdate = (data) => {
      handlersRef.current.onTimeUpdate?.(data);
    };
    const handleEnded = () => {
      handlersRef.current.onEnded?.();
    };
    const handleError = (error) => {
      handlersRef.current.onError?.(error);
    };

    player.on("ready", handleReady);
    player.on("timeupdate", handleTimeUpdate);
    player.on("ended", handleEnded);
    player.on("error", handleError);

    return () => {
      const safeOff = (event, handler) => {
        try {
          player.off(event, handler);
        } catch {
          return;
        }
      };

      safeOff("ready", handleReady);
      safeOff("timeupdate", handleTimeUpdate);
      safeOff("ended", handleEnded);
      safeOff("error", handleError);

      if (messageHandler) {
        window.removeEventListener("message", messageHandler);
      }
    };
  }, [src]);

  if (!src) return fallback;

  return (
    <iframe
      ref={iframeRef}
      src={src}
      title={title}
      loading={loading}
      className={`block border-0 ${className}`}
      allow={allow}
      allowFullScreen={allowFullScreen}
    />
  );
}
