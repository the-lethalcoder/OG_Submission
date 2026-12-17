"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { SprintReviewItem, SubmissionItem, TransparencyRow } from "@/lib/project-queries";
import { DEFAULT_TIMEZONE, formatDuration } from "@/lib/time";
import DesktopSelect from "./DesktopSelect";

interface YTPlayerInstance {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoLoadedFraction?: () => number;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface WatchPresentationProps {
  watchId: string;
  sprintId: string;
  isPublic: boolean;
  isArchived?: boolean;
  projectCode: string;
  projectName: string;
  projectDescription: string;
  timezone: string;
  timezoneOffset: string;
  sprintTitle: string;
  deadlineAtGmt6: string;
  clips: SubmissionItem[];
  transparencyLedger: TransparencyRow[];
  reviews?: SprintReviewItem[];
  isMemberViewer: boolean;
  viewerRole?: "manager" | "member" | "faculty" | null;
  viewerMemberId?: string | null;
}

export default function UnifiedSprintPlayer({
  watchId,
  sprintId,
  isPublic,
  isArchived = false,
  projectCode,
  projectName,
  projectDescription,
  timezone,
  timezoneOffset,
  sprintTitle,
  deadlineAtGmt6,
  clips,
  transparencyLedger,
  reviews = [],
  isMemberViewer,
  viewerRole = null,
  viewerMemberId = null,
}: WatchPresentationProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const videoStageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [clipTime, setClipTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pendingSeekInClip, setPendingSeekInClip] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hoveredSegIdx, setHoveredSegIdx] = useState<number | null>(null);
  const [queueOpen, setQueueOpen] = useState(true);
  const [ledgerOpen, setLedgerOpen] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [bufferedSeconds, setBufferedSeconds] = useState(0);

  const [reviewList, setReviewList] = useState<SprintReviewItem[]>(reviews);
  const [feedbackInput, setFeedbackInput] = useState("");
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [feedbackErr, setFeedbackErr] = useState("");
  const [feedbackOk, setFeedbackOk] = useState("");

  useEffect(() => {
    setReviewList(reviews);
  }, [reviews]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("og-timezone", { detail: timezone }));
    return () => {
      window.dispatchEvent(new CustomEvent("og-timezone", { detail: DEFAULT_TIMEZONE }));
    };
  }, [timezone]);

  useEffect(() => {
    const el = videoStageRef.current;
    if (!el) return;
    const measure = () =>
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [currentIndex, isFullscreen, isPseudoFullscreen]);

  // Store resolved durations (fallback to 60s only before metadata loads if unknown)
  const [durations, setDurations] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const c of clips) {
      if (c.durationSeconds && c.durationSeconds > 0) {
        map[c.id] = c.durationSeconds;
      }
    }
    return map;
  });

  const activeClip = clips[currentIndex] ?? null;
  const isDriveIframe = Boolean(
    activeClip?.sourceType === "drive" && activeClip.externalId
  );
  const playableVideoSrc =
    activeClip && activeClip.sourceType === "r2" ? activeClip.videoUrl || "" : "";

  const myPrivateVideoReviews = useMemo(() => {
    if (viewerRole === "faculty" || !viewerMemberId) return [];
    return reviewList.filter(
      (rev) => Boolean(rev.targetMemberId) && rev.targetMemberId === viewerMemberId
    );
  }, [reviewList, viewerRole, viewerMemberId]);

  const hasFeedbackWindow = Boolean(
    (viewerRole === "faculty" && activeClip) || myPrivateVideoReviews.length > 0
  );

  const submittedLedgerCount = useMemo(
    () => transparencyLedger.filter((r) => Boolean(r.submissionId)).length,
    [transparencyLedger]
  );

  useEffect(() => {
    setFeedbackErr("");
    setFeedbackOk("");
  }, [activeClip?.id]);

  async function handleSubmitVideoFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (!activeClip || !feedbackInput.trim()) return;
    setFeedbackErr("");
    setFeedbackOk("");
    setSavingFeedback(true);
    try {
      const res = await fetch(`/api/sprints/${sprintId}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: activeClip.id,
          comment: feedbackInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackErr(data.error || "Could not save private feedback.");
        return;
      }
      if (data.review) {
        setReviewList((prev) => [data.review as SprintReviewItem, ...prev]);
      }
      setFeedbackInput("");
      setFeedbackOk(`Private feedback sent to ${activeClip.displayName}.`);
    } catch {
      setFeedbackErr("Network error while saving feedback.");
    } finally {
      setSavingFeedback(false);
    }
  }

  const segmentStats = useMemo(() => {
    let acc = 0;
    const items = clips.map((clip) => {
      const dur = durations[clip.id] ?? 30;
      const start = acc;
      acc += dur;
      return { id: clip.id, duration: dur, start, end: acc };
    });
    return { items, totalDuration: acc };
  }, [clips, durations]);

  const currentGlobalTime = useMemo(() => {
    const seg = segmentStats.items[currentIndex];
    if (!seg) return 0;
    return seg.start + clipTime;
  }, [segmentStats, currentIndex, clipTime]);

  // Apply playback rate & mute when clip changes for R2 or YouTube
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.muted = muted;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setPlaybackRate(playbackRate);
        if (muted) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      } catch {
        // Ignore until player ready
      }
    }
  }, [currentIndex, playbackRate, muted]);

  // Mount / tear down YouTube IFrame API player whenever activeClip is YouTube
  useEffect(() => {
    if (!activeClip || activeClip.sourceType !== "youtube" || !activeClip.externalId) {
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let pollId: ReturnType<typeof setInterval> | null = null;

    const mountPlayer = () => {
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;
      ytContainerRef.current.innerHTML = "";
      const targetDiv = document.createElement("div");
      ytContainerRef.current.appendChild(targetDiv);

      ytPlayerRef.current = new window.YT.Player(targetDiv, {
        videoId: activeClip.externalId,
        playerVars: {
          autoplay: isPlaying ? 1 : 0,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            const dur = e.target.getDuration();
            if (dur > 0) {
              setDurations((prev) =>
                prev[activeClip.id] === dur ? prev : { ...prev, [activeClip.id]: dur }
              );
            }
            if (pendingSeekInClip !== null) {
              e.target.seekTo(pendingSeekInClip, true);
              setPendingSeekInClip(null);
            }
            if (muted) e.target.mute();
            e.target.setPlaybackRate(playbackRate);
            if (isPlaying) e.target.playVideo();

            pollId = setInterval(() => {
              if (!ytPlayerRef.current) return;
              try {
                const t = ytPlayerRef.current.getCurrentTime();
                if (Number.isFinite(t)) setClipTime(t);
                const frac = ytPlayerRef.current.getVideoLoadedFraction?.();
                if (typeof frac === "number" && Number.isFinite(frac)) {
                  const pct = Math.min(100, Math.max(0, Math.round(frac * 100)));
                  setBufferedPct(pct);
                  const d = ytPlayerRef.current.getDuration();
                  if (Number.isFinite(d) && d > 0) {
                    setBufferedSeconds(frac * d);
                  }
                }
              } catch {
                // Ignore
              }
            }, 400);
          },
          onStateChange: (e) => {
            if (cancelled) return;
            if (e.data === 1) {
              setIsBuffering(false);
              setIsPlaying(true);
            } else if (e.data === 2) {
              setIsBuffering(false);
              setIsPlaying(false);
            } else if (e.data === 3) {
              setIsBuffering(true);
            } else if (e.data === 0) {
              setIsBuffering(false);
              handleClipEnded();
            }
          },
        },
      });
    };

    if (window.YT?.Player) {
      mountPlayer();
    } else {
      const prevCb = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (prevCb) prevCb();
        mountPlayer();
      };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
      }
    }

    return () => {
      cancelled = true;
      if (pollId) clearInterval(pollId);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore
        }
        ytPlayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeClip?.id]);

  function syncBufferedProgress(vid: HTMLVideoElement | null) {
    if (!vid || !activeClip) return;
    const total =
      Number.isFinite(vid.duration) && vid.duration > 0
        ? vid.duration
        : durations[activeClip.id] ?? 0;
    if (!vid.buffered || vid.buffered.length === 0) {
      setBufferedSeconds(0);
      setBufferedPct(0);
      return;
    }
    let maxEnd = 0;
    for (let i = 0; i < vid.buffered.length; i += 1) {
      const start = vid.buffered.start(i);
      const end = vid.buffered.end(i);
      if (vid.currentTime >= start && vid.currentTime <= end + 0.5) {
        maxEnd = Math.max(maxEnd, end);
      } else {
        maxEnd = Math.max(maxEnd, end);
      }
    }
    setBufferedSeconds(maxEnd);
    if (total > 0) {
      setBufferedPct(Math.min(100, Math.round((maxEnd / total) * 100)));
    }
  }

  function selectClip(index: number, autoPlay = true, seekOffset: number | null = null) {
    if (index < 0 || index >= clips.length) return;
    setCurrentIndex(index);
    setClipTime(seekOffset ?? 0);
    setPendingSeekInClip(seekOffset);
    setBufferedPct(0);
    setBufferedSeconds(0);
    setIsBuffering(autoPlay);
    setIsPlaying(autoPlay);
  }

  function handleLoadedMetadata() {
    const vid = videoRef.current;
    if (!vid || !activeClip) return;
    if (Number.isFinite(vid.duration) && vid.duration > 0) {
      setDurations((prev) =>
        prev[activeClip.id] === vid.duration ? prev : { ...prev, [activeClip.id]: vid.duration }
      );
    }
    syncBufferedProgress(vid);
    if (pendingSeekInClip !== null) {
      vid.currentTime = pendingSeekInClip;
      setPendingSeekInClip(null);
    }
    vid.playbackRate = playbackRate;
    if (isPlaying) {
      vid.play().catch(() => setIsPlaying(false));
    }
  }

  function handleClipEnded() {
    if (currentIndex + 1 < clips.length) {
      selectClip(currentIndex + 1, true, 0);
    } else {
      setIsPlaying(false);
    }
  }

  function togglePlayPause() {
    if (isDriveIframe) return;
    if (activeClip?.sourceType === "youtube" && ytPlayerRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
        setIsPlaying(false);
      } else {
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
      }
      return;
    }
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  }

  function handleTimelineSeek(globalSec: number) {
    const targetIdx = segmentStats.items.findIndex(
      (seg) => globalSec >= seg.start && globalSec <= seg.end
    );
    const idx = targetIdx === -1 ? clips.length - 1 : targetIdx;
    const seg = segmentStats.items[idx];
    const offset = Math.max(0, globalSec - seg.start);

    if (idx === currentIndex) {
      if (activeClip?.sourceType === "youtube" && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(offset, true);
        setClipTime(offset);
      } else if (!isDriveIframe && videoRef.current) {
        videoRef.current.currentTime = offset;
        setClipTime(offset);
      }
    } else {
      selectClip(idx, isPlaying, offset);
    }
  }

  // Track fullscreen state across standard & webkit browsers
  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener("fullscreenchange", syncFs);
    document.addEventListener("webkitfullscreenchange", syncFs);
    return () => {
      document.removeEventListener("fullscreenchange", syncFs);
      document.removeEventListener("webkitfullscreenchange", syncFs);
    };
  }, []);

  // Keyboard shortcuts (Space: play/pause, F: fullscreen, M: mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.code === "Space" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (e.key === "Escape" && isPseudoFullscreen) {
        setIsPseudoFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const isFsActive = isFullscreen || isPseudoFullscreen;

  function toggleFullscreen() {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const el = playerContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> })
      | null;
    const vid = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null;

    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) {
        doc.exitFullscreen().catch(() => {});
      } else if (doc.webkitExitFullscreen) {
        doc.webkitExitFullscreen().catch(() => {});
      }
      setIsPseudoFullscreen(false);
      return;
    }

    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }

    if (el?.requestFullscreen) {
      el.requestFullscreen().catch(() => {
        if (vid?.webkitEnterFullscreen) {
          vid.webkitEnterFullscreen();
        } else {
          setIsPseudoFullscreen(true);
        }
      });
    } else if (el?.webkitRequestFullscreen) {
      try {
        el.webkitRequestFullscreen();
      } catch {
        setIsPseudoFullscreen(true);
      }
    } else if (vid?.webkitEnterFullscreen) {
      vid.webkitEnterFullscreen();
    } else {
      setIsPseudoFullscreen(true);
    }
  }

  function copyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function getClipInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  return (
    <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Desktop Watch Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-display-90 text-2xl sm:text-3xl font-bold text-[var(--text)]">
              {projectName}: {sprintTitle}
            </h1>
            <span
              className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 border"
              style={
                isPublic
                  ? {
                      color: "var(--ok)",
                      background: "var(--ok-bg)",
                      borderColor: "var(--ok-border)",
                    }
                  : {
                      color: "var(--warn)",
                      background: "var(--warn-bg)",
                      borderColor: "var(--warn-border)",
                    }
              }
            >
              <span
                className="w-2 h-2 border border-[#000]"
                style={{ background: isPublic ? "var(--ok)" : "var(--warn)" }}
                aria-hidden="true"
              />
              {isPublic ? "Public" : "Private (members only)"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular">
            <span className="px-2 py-0.5 win-well">
              Watch ID: <span className="font-bold text-[var(--text)]">{watchId}</span>
            </span>
            <span className="px-2 py-0.5 win-well">
              Deadline ({timezoneOffset}):{" "}
              <span className="font-bold text-[var(--text)]">{deadlineAtGmt6}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={copyLink}
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            {copied ? "Copied link" : "Share link"}
          </button>
          {isMemberViewer && (
            <Link
              href={`/project/${projectCode}`}
              className="btn-primary text-xs py-1.5 px-3.5 no-underline"
            >
              Back to workspace
            </Link>
          )}
        </div>
      </div>

      {clips.length === 0 ? (
        <div className="win-window">
          <div className="win-titlebar">
            <span>Sprint Media Player</span>
          </div>
          <div className="p-10 text-center space-y-2">
            <h2 className="text-base font-bold text-[var(--text)]">No sprint videos submitted yet</h2>
            <p className="text-sm text-[var(--muted)] max-w-md mx-auto">
              Submitted videos from project members will automatically assemble into this sequential
              screening player.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div
            className={`grid grid-cols-1 lg:grid-cols-12 gap-6 ${
              queueOpen ? "lg:items-stretch" : "lg:items-start"
            }`}
          >
            {/* Left Desktop Media Player Window */}
            <div className="lg:col-span-8">
              <div
                ref={playerContainerRef}
                className={
                  isFsActive
                    ? "fixed inset-0 z-50 flex flex-col w-screen h-dvh bg-[#000000] overflow-hidden"
                    : "win-window h-full flex flex-col"
                }
              >
                {!isFsActive && (
                  <div className="win-titlebar">
                    <span className="truncate">
                      Sprint Player - {activeClip ? `${activeClip.displayName} (${currentIndex + 1}/${clips.length})` : sprintTitle}
                    </span>
                    <span className="text-xs font-mono-tabular font-normal shrink-0">
                      [{activeClip?.sourceType.toUpperCase() || "VIDEO"}]
                    </span>
                  </div>
                )}

                <div className={!isFsActive ? "p-2.5 sm:p-3 space-y-3" : "flex flex-col flex-1 min-h-0"}>
                  {/* Sunken Black Video Screen */}
                  <div
                    ref={videoStageRef}
                    className={
                      isFsActive
                        ? "relative w-full flex-1 min-h-0 bg-black overflow-hidden"
                        : "relative w-full aspect-video bg-black overflow-hidden border border-[var(--control-border)]"
                    }
                    style={!isFsActive ? { boxShadow: "var(--shadow-sunken)" } : undefined}
                  >
                    {activeClip?.sourceType === "youtube" && activeClip.externalId ? (
                      <div
                        ref={ytContainerRef}
                        className="absolute inset-0 w-full h-full [&>div]:w-full [&>div]:h-full [&_iframe]:w-full [&_iframe]:h-full"
                      />
                    ) : isDriveIframe && activeClip?.externalId ? (
                      (() => {
                        const virtualW = 960;
                        const virtualH = 540;
                        const useScaledDesktopFrame =
                          stageSize.width > 0 &&
                          (stageSize.width < 768 ||
                            (stageSize.height > 0 && stageSize.height < 440));
                        const scale = useScaledDesktopFrame
                          ? stageSize.height > 0
                            ? Math.min(stageSize.width / virtualW, stageSize.height / virtualH)
                            : stageSize.width / virtualW
                          : 1;
                        return (
                          <iframe
                            key={activeClip.id}
                            src={`https://drive.google.com/file/d/${activeClip.externalId}/preview`}
                            className={
                              useScaledDesktopFrame
                                ? "absolute border-0"
                                : "absolute inset-0 w-full h-full border-0"
                            }
                            style={
                              useScaledDesktopFrame
                                ? {
                                    width: `${virtualW}px`,
                                    height: `${virtualH}px`,
                                    left: "50%",
                                    top: "50%",
                                    transform: `translate(-50%, -50%) scale(${scale})`,
                                    transformOrigin: "center center",
                                  }
                                : undefined
                            }
                            allow="autoplay; fullscreen"
                            allowFullScreen
                            title={`${activeClip.displayName} sprint video`}
                          />
                        );
                      })()
                    ) : playableVideoSrc ? (
                      <video
                        key={activeClip.id}
                        ref={videoRef}
                        src={playableVideoSrc}
                        className="absolute inset-0 w-full h-full object-contain"
                        playsInline
                        onClick={togglePlayPause}
                        onDoubleClick={toggleFullscreen}
                        onLoadStart={() => {
                          setBufferedPct(0);
                          setBufferedSeconds(0);
                          if (isPlaying) setIsBuffering(true);
                        }}
                        onProgress={() => syncBufferedProgress(videoRef.current)}
                        onLoadedMetadata={handleLoadedMetadata}
                        onLoadedData={() => {
                          setIsBuffering(false);
                          syncBufferedProgress(videoRef.current);
                        }}
                        onCanPlay={() => {
                          setIsBuffering(false);
                          syncBufferedProgress(videoRef.current);
                        }}
                        onWaiting={() => {
                          setIsBuffering(true);
                          syncBufferedProgress(videoRef.current);
                        }}
                        onSeeking={() => {
                          if (isPlaying) setIsBuffering(true);
                        }}
                        onSeeked={() => {
                          setIsBuffering(false);
                          syncBufferedProgress(videoRef.current);
                        }}
                        onTimeUpdate={() => {
                          if (videoRef.current) {
                            setClipTime(videoRef.current.currentTime);
                            syncBufferedProgress(videoRef.current);
                          }
                        }}
                        onPlay={() => setIsPlaying(true)}
                        onPlaying={() => {
                          setIsBuffering(false);
                          syncBufferedProgress(videoRef.current);
                        }}
                        onPause={() => {
                          setIsBuffering(false);
                          setIsPlaying(false);
                        }}
                        onEnded={() => {
                          setIsBuffering(false);
                          handleClipEnded();
                        }}
                        onError={() => {
                          setIsBuffering(false);
                        }}
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-white text-sm">
                        Video URL unavailable
                      </div>
                    )}

                    {/* Video Loading / Buffering Portion Overlay */}
                    {isBuffering && isPlaying && !isDriveIframe && activeClip && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 px-4">
                        <div className="win-window w-64 sm:w-72">
                          <div className="win-titlebar">
                            <span className="text-xs">Loading Video Stream</span>
                            <span className="text-[11px] font-mono-tabular font-normal">
                              {bufferedPct}%
                            </span>
                          </div>
                          <div className="p-3 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2 font-bold text-[var(--text)]">
                              <span>Buffering Part {currentIndex + 1}...</span>
                              <span className="font-mono-tabular text-[var(--accent)]">
                                {bufferedPct}% loaded
                              </span>
                            </div>
                            <div
                              className="w-full h-3 border border-[var(--control-border)] overflow-hidden"
                              style={{
                                background: "var(--surface-well)",
                                boxShadow: "var(--shadow-sunken)",
                              }}
                            >
                              <div
                                className="h-full transition-[width] duration-150"
                                style={{
                                  width: `${bufferedPct}%`,
                                  background: "var(--accent)",
                                }}
                              />
                            </div>
                            <div
                              className="flex items-center justify-between font-mono-tabular text-[11px]"
                              style={{ color: "var(--muted)" }}
                            >
                              <span>Buffered portion</span>
                              <span>
                                {formatDuration(bufferedSeconds)}
                                {(durations[activeClip.id] ?? activeClip.durationSeconds)
                                  ? ` / ${formatDuration(
                                      durations[activeClip.id] ?? activeClip.durationSeconds
                                    )}`
                                  : ""}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Presenter Overlay Plate (kept clear of Drive iframe controls) */}
                    {activeClip && !isDriveIframe && (
                      <div className="absolute top-2.5 left-2.5 max-w-[calc(100%-20px)] truncate px-2.5 py-1 bg-[#000080] border border-white text-white text-[11px] sm:text-xs flex items-center gap-2">
                        <span className="font-mono-tabular font-bold shrink-0">
                          {currentIndex + 1}/{clips.length}
                        </span>
                        <span className="font-bold truncate">{activeClip.displayName}</span>
                        <span className="hidden sm:inline font-mono-tabular shrink-0 text-[#d9e2f3]">
                          ({activeClip.memberCode})
                        </span>
                        {isPlaying && (
                          <span className="flex items-end gap-0.5 h-3 ml-0.5 shrink-0" aria-hidden="true">
                            <span className="w-0.5 h-full bg-white animate-eq-bar" style={{ animationDelay: "0ms" }} />
                            <span className="w-0.5 h-full bg-white animate-eq-bar" style={{ animationDelay: "180ms" }} />
                            <span className="w-0.5 h-full bg-white animate-eq-bar" style={{ animationDelay: "360ms" }} />
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Multi-Segment Timeline & Transport Toolbar */}
                  <div
                    className="space-y-2.5 shrink-0"
                    style={
                      isFsActive
                        ? {
                            background: "#18181b",
                            color: "#ffffff",
                            padding: "10px 12px",
                            borderTop: "1px solid #555555",
                          }
                        : undefined
                    }
                  >
                    {/* Hover Chapter Readout Status Bar */}
                    <div
                      className="flex items-center justify-between text-[11px] px-2.5 py-1 border min-h-[26px]"
                      style={
                        isFsActive
                          ? { background: "#000000", borderColor: "#555555", color: "#ffffff" }
                          : {
                              background: "var(--surface-well)",
                              borderColor: "var(--control-border)",
                              boxShadow: "var(--shadow-sunken)",
                              color: "var(--text)",
                            }
                      }
                    >
                      {hoveredSegIdx !== null && clips[hoveredSegIdx] ? (
                        <span className="font-bold truncate" style={{ color: isFsActive ? "#93c5fd" : "var(--accent)" }}>
                          Jump to Part {hoveredSegIdx + 1}: {clips[hoveredSegIdx].displayName}{" "}
                          <span className="font-mono-tabular">
                            ({(durations[clips[hoveredSegIdx].id] ?? clips[hoveredSegIdx].durationSeconds)
                              ? formatDuration(
                                  durations[clips[hoveredSegIdx].id] ??
                                    clips[hoveredSegIdx].durationSeconds
                                )
                              : "stream"})
                          </span>
                        </span>
                      ) : activeClip ? (
                        <span className="truncate">
                          Playing Part {currentIndex + 1}:{" "}
                          <strong>{activeClip.displayName}</strong>
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className="font-mono-tabular font-bold shrink-0 ml-2 flex items-center gap-2">
                        {!isDriveIframe && (
                          <span style={{ color: isFsActive ? "#93c5fd" : "var(--muted)" }}>
                            Loaded {bufferedPct}%
                          </span>
                        )}
                        <span>[{activeClip?.sourceType.toUpperCase() || "VIDEO"}]</span>
                      </span>
                    </div>

                    {/* Sunken Multi-Segment Timeline Track */}
                    <div
                      className="flex items-center gap-1 w-full h-4 p-0.5 border"
                      style={
                        isFsActive
                          ? { background: "#000000", borderColor: "#555555" }
                          : {
                              background: "var(--surface-well)",
                              borderColor: "var(--control-border)",
                              boxShadow: "var(--shadow-sunken)",
                            }
                      }
                    >
                      {segmentStats.items.map((seg, idx) => {
                        const widthPct =
                          segmentStats.totalDuration > 0
                            ? (seg.duration / segmentStats.totalDuration) * 100
                            : 100 / clips.length;
                        let filledPct = 0;
                        let segBufferedPct = 0;
                        if (idx < currentIndex) {
                          filledPct = 100;
                          segBufferedPct = 100;
                        } else if (idx === currentIndex) {
                          filledPct =
                            seg.duration > 0 ? Math.min(100, (clipTime / seg.duration) * 100) : 0;
                          segBufferedPct = Math.max(filledPct, bufferedPct);
                        }

                        return (
                          <button
                            key={seg.id}
                            type="button"
                            title={`Part ${idx + 1}: ${clips[idx].displayName}`}
                            onMouseEnter={() => setHoveredSegIdx(idx)}
                            onMouseLeave={() => setHoveredSegIdx(null)}
                            onClick={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              const ratio = Math.min(
                                1,
                                Math.max(0, (e.clientX - rect.left) / rect.width)
                              );
                              handleTimelineSeek(seg.start + ratio * seg.duration);
                            }}
                            style={{
                              width: `${widthPct}%`,
                              background: isFsActive ? "#27272a" : "var(--surface)",
                            }}
                            className="relative h-full overflow-hidden cursor-pointer border-0 p-0"
                          >
                            {idx === currentIndex && segBufferedPct > 0 && (
                              <span
                                className="absolute inset-y-0 left-0 block transition-[width] duration-150"
                                style={{
                                  width: `${segBufferedPct}%`,
                                  background: isFsActive ? "#3f3f46" : "#93c5fd",
                                }}
                              />
                            )}
                            <span
                              className="relative z-10 block h-full transition-[width] duration-150"
                              style={{
                                width: `${filledPct}%`,
                                background:
                                  idx === currentIndex ? "var(--accent)" : "#3b82f6",
                              }}
                            />
                          </button>
                        );
                      })}
                    </div>

                    {/* Raised Transport Control Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => selectClip(currentIndex - 1, isPlaying, 0)}
                          disabled={currentIndex === 0}
                          className="btn-secondary text-xs py-1 px-2.5 min-h-[32px]"
                        >
                          Prev
                        </button>
                        {!isDriveIframe && (
                          <button
                            type="button"
                            onClick={togglePlayPause}
                            className="btn-primary text-xs py-1 px-4 min-h-[32px]"
                          >
                            {isPlaying ? "Pause" : "Play"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => selectClip(currentIndex + 1, isPlaying, 0)}
                          disabled={currentIndex >= clips.length - 1}
                          className="btn-secondary text-xs py-1 px-2.5 min-h-[32px]"
                        >
                          Next
                        </button>
                        <span
                          className="font-mono-tabular px-2 py-1 border"
                          style={
                            isFsActive
                              ? { background: "#000", borderColor: "#555", color: "#fff" }
                              : {
                                  background: "var(--surface-well)",
                                  borderColor: "var(--control-border)",
                                  boxShadow: "var(--shadow-sunken)",
                                  color: "var(--text)",
                                }
                          }
                        >
                          {formatDuration(currentGlobalTime)} /{" "}
                          {formatDuration(segmentStats.totalDuration)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-1.5 flex-wrap">
                        {isDriveIframe ? (
                          <span
                            className="text-[11px] font-bold px-2 py-1 border flex-1 sm:flex-none text-center truncate"
                            style={{
                              color: "var(--amber)",
                              background: "var(--amber-bg)",
                              borderColor: "var(--amber-border)",
                            }}
                          >
                            Use controls inside Drive player
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setMuted((m) => !m)}
                              className="btn-secondary text-xs py-1 px-2.5 min-h-[32px]"
                            >
                              {muted ? "Unmute" : "Mute"}
                            </button>
                            <DesktopSelect
                              ariaLabel="Playback speed"
                              value={String(playbackRate)}
                              options={[
                                { value: "1", label: "1x" },
                                { value: "1.25", label: "1.25x" },
                                { value: "1.5", label: "1.5x" },
                                { value: "2", label: "2x" },
                              ]}
                              onChange={(val) => setPlaybackRate(Number(val))}
                              className="w-20"
                              buttonClassName="text-xs font-mono-tabular min-h-[32px]"
                              menuAlign="right"
                              openUpwards
                            />
                          </>
                        )}
                        <button
                          type="button"
                          onClick={toggleFullscreen}
                          aria-label={isFsActive ? "Exit fullscreen" : "Enter fullscreen"}
                          className="btn-secondary text-xs py-1 px-2.5 min-h-[32px]"
                        >
                          {isFsActive ? "Exit fullscreen" : "Fullscreen"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Collapsible Playlist Window */}
            <aside className={`lg:col-span-4 ${queueOpen ? "flex flex-col" : ""}`}>
              <div className={`win-window ${queueOpen ? "flex-1 flex flex-col" : ""}`}>
                <div className={`win-titlebar ${!queueOpen ? "win-titlebar-inactive" : ""}`}>
                  <span>Presentation Queue ({clips.length})</span>
                  <button
                    type="button"
                    onClick={() => setQueueOpen((v) => !v)}
                    className="win-chrome-btn"
                    aria-label={queueOpen ? "Collapse playlist window" : "Expand playlist window"}
                  >
                    {queueOpen ? "_" : "+"}
                  </button>
                </div>
                {queueOpen && (
                  <>
                    <div className="p-2.5 flex-1 flex flex-col">
                      <div
                        className="win-well flex-1 divide-y max-h-[460px] overflow-y-auto"
                        style={{ borderColor: "var(--border)" }}
                      >
                      {clips.map((clip, idx) => {
                        const active = idx === currentIndex;
                        const hasClipFeedback = reviewList.some(
                          (r) =>
                            r.submissionId === clip.id ||
                            (r.targetMemberId && r.targetMemberId === clip.memberId)
                        );
                        return (
                          <button
                            key={clip.id}
                            type="button"
                            onClick={() => selectClip(idx, true, 0)}
                            className="w-full text-left px-3 py-2.5 flex items-center justify-between gap-3 cursor-pointer border-0 transition-colors"
                            style={{
                              background: active ? "var(--accent)" : "transparent",
                              color: active ? "var(--on-accent)" : "var(--text)",
                            }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-6 h-6 text-xs font-mono-tabular font-bold flex items-center justify-center shrink-0 border"
                                style={
                                  active
                                    ? {
                                        background: "var(--surface-well)",
                                        color: "var(--accent)",
                                        borderColor: "#000000",
                                      }
                                    : {
                                        background: "var(--surface)",
                                        color: "var(--text)",
                                        borderColor: "var(--control-border)",
                                        boxShadow: "var(--shadow)",
                                      }
                                }
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-bold truncate">
                                    {clip.displayName}
                                  </span>
                                  {hasClipFeedback && (
                                    <span
                                      className="text-[10px] font-bold px-1.5 py-0.5 border shrink-0"
                                      style={
                                        active
                                          ? {
                                              background: "var(--surface-well)",
                                              color: "var(--ok)",
                                              borderColor: "#000000",
                                            }
                                          : {
                                              background: "var(--ok-bg)",
                                              color: "var(--ok)",
                                              borderColor: "var(--ok-border)",
                                            }
                                      }
                                    >
                                      Feedback
                                    </span>
                                  )}
                                  {active && isPlaying && (
                                    <span className="flex items-end gap-0.5 h-3 shrink-0" aria-hidden="true">
                                      <span className="w-0.5 h-full bg-white animate-eq-bar" style={{ animationDelay: "0ms" }} />
                                      <span className="w-0.5 h-full bg-white animate-eq-bar" style={{ animationDelay: "180ms" }} />
                                      <span className="w-0.5 h-full bg-white animate-eq-bar" style={{ animationDelay: "360ms" }} />
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="text-[11px] font-mono-tabular truncate mt-0.5"
                                  style={{ color: active ? "#d9e2f3" : "var(--muted)" }}
                                >
                                  [{clip.sourceType.toUpperCase()}] {clip.submittedAtGmt6}
                                </div>
                              </div>
                            </div>
                            <span
                              className="text-xs font-mono-tabular shrink-0"
                              style={{ color: active ? "#ffffff" : "var(--muted)" }}
                            >
                              {(durations[clip.id] ?? clip.durationSeconds)
                                ? formatDuration(durations[clip.id] ?? clip.durationSeconds)
                                : "--"}
                            </span>
                          </button>
                        );
                      })}
                      </div>
                    </div>
                    <div className="win-statusbar flex items-center justify-between font-mono-tabular">
                      <span>{clips.length} clips</span>
                      <span>Total {formatDuration(segmentStats.totalDuration)}</span>
                    </div>
                  </>
                )}
              </div>
            </aside>
          </div>

          {/* Balanced Dossier Windows Below Player */}
          <section
            className={`grid grid-cols-1 lg:grid-cols-12 gap-6 ${
              ledgerOpen ? "lg:items-stretch" : "lg:items-start"
            }`}
          >
            <div
              className={`${
                hasFeedbackWindow ? "lg:col-span-7" : "lg:col-span-6"
              } flex flex-col gap-5`}
            >
              {activeClip && (
                <div
                  className={`win-window ${
                    !hasFeedbackWindow ? "flex-1 flex flex-col" : ""
                  }`}
                >
                  <div className="win-titlebar">
                    <span>Presenter Details - Part {currentIndex + 1}</span>
                  </div>
                  <div className="p-4 sm:p-5 space-y-3 flex-1">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="avatar-chip text-xs">
                          {getClipInitials(activeClip.displayName)}
                        </span>
                        <div className="min-w-0">
                          <h2 className="text-base font-bold text-[var(--text)] truncate">
                            {activeClip.displayName}
                          </h2>
                          <p className="text-xs font-mono-tabular text-[var(--muted)]">
                            {activeClip.memberCode} [{activeClip.sourceType.toUpperCase()}]
                          </p>
                        </div>
                      </div>
                      <div className="text-xs font-mono-tabular px-2.5 py-1 win-well text-[var(--text)]">
                        Submitted {activeClip.submittedAtGmt6}
                      </div>
                    </div>

                    {activeClip.note && (
                      <p className="text-sm leading-relaxed text-[var(--text)] win-well p-3">
                        {activeClip.note}
                      </p>
                    )}

                    {projectDescription && (
                      <p
                        className="text-xs pt-2 border-t text-[var(--muted)]"
                        style={{ borderColor: "var(--border)" }}
                      >
                        Project: {projectDescription}
                      </p>
                    )}
                  </div>
                  {!hasFeedbackWindow && (
                    <div className="win-statusbar flex items-center justify-between font-mono-tabular">
                      <span>Part {currentIndex + 1} of {clips.length}</span>
                      <span>{activeClip.sourceType.toUpperCase()} stream</span>
                    </div>
                  )}
                </div>
              )}

              {viewerRole === "faculty" && activeClip && (
                <div className="win-window">
                  <div className="win-titlebar">
                    <span className="truncate">
                      Private Faculty Feedback - {activeClip.displayName} ({activeClip.memberCode})
                    </span>
                    <span
                      className="text-[11px] font-bold px-2 py-0.5 border shrink-0"
                      style={{
                        background: "var(--faculty-bg)",
                        borderColor: "var(--faculty-border)",
                        color: "var(--faculty)",
                      }}
                    >
                      Private to {activeClip.displayName}
                    </span>
                  </div>
                  <div className="p-4 sm:p-5 space-y-3">
                    {isArchived ? (
                      <div
                        className="text-xs p-3 border font-bold"
                        style={{
                          background: "var(--amber-bg)",
                          borderColor: "var(--amber-border)",
                          color: "var(--amber)",
                        }}
                      >
                        This project is archived. Only the Project Manager can unarchive it before new feedback can be added.
                      </div>
                    ) : (
                      <form onSubmit={handleSubmitVideoFeedback} className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: "var(--muted)" }}>
                          <span>
                            Reviewing Part {currentIndex + 1}:{" "}
                            <strong className="text-[var(--text)]">{activeClip.fileName}</strong>
                          </span>
                          <span>Only {activeClip.displayName} and faculty see this note.</span>
                        </div>

                        {feedbackErr && (
                          <div
                            role="alert"
                            className="text-xs px-3 py-2 border font-bold"
                            style={{
                              color: "var(--warn)",
                              background: "var(--warn-bg)",
                              borderColor: "var(--warn-border)",
                            }}
                          >
                            {feedbackErr}
                          </div>
                        )}

                        {feedbackOk && (
                          <div
                            className="text-xs px-3 py-2 border font-bold"
                            style={{
                              color: "var(--ok)",
                              background: "var(--ok-bg)",
                              borderColor: "var(--ok-border)",
                            }}
                          >
                            {feedbackOk}
                          </div>
                        )}

                        <textarea
                          rows={3}
                          className="field-input text-sm"
                          value={feedbackInput}
                          onChange={(e) => setFeedbackInput(e.target.value)}
                          placeholder={`Write private feedback for ${activeClip.displayName}'s clip...`}
                          required
                        />

                        <div className="flex items-center justify-end">
                          <button
                            type="submit"
                            disabled={savingFeedback || !feedbackInput.trim()}
                            className="btn-primary text-sm"
                          >
                            {savingFeedback
                              ? "Saving feedback..."
                              : `Send feedback to ${activeClip.displayName}`}
                          </button>
                        </div>
                      </form>
                    )}

                    {(() => {
                      const clipReviews = reviewList.filter(
                        (rev) =>
                          rev.submissionId === activeClip.id ||
                          (rev.targetMemberId && rev.targetMemberId === activeClip.memberId)
                      );
                      if (clipReviews.length === 0) return null;
                      return (
                        <div className="pt-3 border-t space-y-2" style={{ borderColor: "var(--border)" }}>
                          <h3 className="text-xs font-bold text-[var(--text)]">
                            Feedback already sent to {activeClip.displayName} ({clipReviews.length})
                          </h3>
                          <div className="win-well divide-y text-sm" style={{ borderColor: "var(--border)" }}>
                            {clipReviews.map((rev) => (
                              <div key={rev.id} className="p-3 space-y-1">
                                <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                                  <span className="font-bold text-[var(--text)]">{rev.displayName}</span>
                                  <span className="font-mono-tabular text-[var(--muted)]">
                                    {rev.createdAtFormatted}
                                  </span>
                                </div>
                                <p className="text-sm leading-relaxed text-[var(--text)]">{rev.comment}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {myPrivateVideoReviews.length > 0 && (
                <div className="win-window">
                  <div className="win-titlebar">
                    <span>Your Private Video Feedback ({myPrivateVideoReviews.length})</span>
                  </div>
                  <div className="p-3.5">
                    <div className="win-well divide-y text-sm" style={{ borderColor: "var(--border)" }}>
                      {myPrivateVideoReviews.map((rev) => {
                        const targetIdx = rev.submissionId
                          ? clips.findIndex((c) => c.id === rev.submissionId)
                          : rev.targetMemberId
                          ? clips.findIndex((c) => c.memberId === rev.targetMemberId)
                          : -1;
                        return (
                          <div key={rev.id} className="p-3.5 space-y-1.5">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                              <div className="flex items-center flex-wrap gap-2">
                                <span className="avatar-chip text-[11px]">
                                  {getClipInitials(rev.displayName)}
                                </span>
                                <span className="font-bold text-[var(--text)]">{rev.displayName}</span>
                                <span
                                  className="text-[11px] font-bold px-2 py-0.5 border"
                                  style={{
                                    background: "var(--faculty-bg)",
                                    borderColor: "var(--faculty-border)",
                                    color: "var(--faculty)",
                                  }}
                                >
                                  {rev.role === "faculty" ? "Faculty" : "Manager"}
                                </span>
                                <span
                                  className="text-[11px] font-bold px-2 py-0.5 border"
                                  style={{
                                    background: "var(--ok-bg)",
                                    borderColor: "var(--ok-border)",
                                    color: "var(--ok)",
                                  }}
                                >
                                  Private to you
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {targetIdx >= 0 && targetIdx !== currentIndex && (
                                  <button
                                    type="button"
                                    onClick={() => selectClip(targetIdx, false, 0)}
                                    className="btn-secondary text-[11px] py-0.5 px-2 min-h-0"
                                  >
                                    Jump to clip #{targetIdx + 1}
                                  </button>
                                )}
                                <span className="text-xs font-mono-tabular text-[var(--muted)]">
                                  {rev.createdAtFormatted}
                                </span>
                              </div>
                            </div>
                            <p className="text-sm leading-relaxed text-[var(--text)] pl-9">{rev.comment}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Right Dossier: Collapsible Transparency Ledger Window */}
            <div
              className={`${
                hasFeedbackWindow ? "lg:col-span-5" : "lg:col-span-6"
              } ${ledgerOpen ? "flex flex-col" : ""}`}
            >
              <div className={`win-window ${ledgerOpen ? "flex-1 flex flex-col" : ""}`}>
                <div className={`win-titlebar ${!ledgerOpen ? "win-titlebar-inactive" : ""}`}>
                  <span>{timezoneOffset} Submission Transparency ({transparencyLedger.length})</span>
                  <button
                    type="button"
                    onClick={() => setLedgerOpen((v) => !v)}
                    className="win-chrome-btn"
                    aria-label={ledgerOpen ? "Collapse transparency ledger" : "Expand transparency ledger"}
                  >
                    {ledgerOpen ? "_" : "+"}
                  </button>
                </div>
                {ledgerOpen && (
                  <>
                    <div className="p-3.5 flex-1 flex flex-col">
                      <div
                        className="win-well flex-1 divide-y text-xs max-h-[460px] overflow-y-auto"
                        style={{ borderColor: "var(--border)" }}
                      >
                        {transparencyLedger.map((row) => (
                          <div
                            key={row.memberId}
                            className="p-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="avatar-chip text-[11px]">
                                {getClipInitials(row.displayName)}
                              </span>
                              <div className="min-w-0">
                                <div className="font-bold text-[var(--text)] truncate">
                                  {row.displayName}{" "}
                                  <span className="font-mono-tabular font-normal text-[var(--muted)]">
                                    ({row.memberCode})
                                  </span>
                                </div>
                                <div className="font-mono-tabular mt-0.5 text-[var(--muted)]">
                                  {row.submittedAtGmt6}
                                </div>
                              </div>
                            </div>
                            <span
                              className="shrink-0 px-2 py-0.5 border font-bold"
                              style={
                                row.timingStatus.state === "on_time" ||
                                row.timingStatus.state === "submitted"
                                  ? {
                                      color: "var(--ok)",
                                      background: "var(--ok-bg)",
                                      borderColor: "var(--ok-border)",
                                    }
                                  : row.timingStatus.state === "late"
                                  ? {
                                      color: "var(--warn)",
                                      background: "var(--warn-bg)",
                                      borderColor: "var(--warn-border)",
                                    }
                                  : {
                                      color: "var(--muted)",
                                      background: "var(--surface)",
                                      borderColor: "var(--border)",
                                    }
                              }
                            >
                              {row.timingStatus.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="win-statusbar flex items-center justify-between font-mono-tabular">
                      <span>{submittedLedgerCount} / {transparencyLedger.length} submitted</span>
                      <span>{timezoneOffset}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
