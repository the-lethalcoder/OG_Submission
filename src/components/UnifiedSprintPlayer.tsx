"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { SprintReviewItem, SubmissionItem, TransparencyRow } from "@/lib/project-queries";
import { DEFAULT_TIMEZONE, formatDuration } from "@/lib/time";

interface YTPlayerInstance {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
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
  isPublic: boolean;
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
}

export default function UnifiedSprintPlayer({
  watchId,
  isPublic,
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
}: WatchPresentationProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [clipTime, setClipTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pendingSeekInClip, setPendingSeekInClip] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("og-timezone", { detail: timezone }));
    return () => {
      window.dispatchEvent(new CustomEvent("og-timezone", { detail: DEFAULT_TIMEZONE }));
    };
  }, [timezone]);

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
              } catch {
                // Ignore
              }
            }, 400);
          },
          onStateChange: (e) => {
            if (cancelled) return;
            if (e.data === 1) setIsPlaying(true);
            else if (e.data === 2) setIsPlaying(false);
            else if (e.data === 0) handleClipEnded();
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

  function selectClip(index: number, autoPlay = true, seekOffset: number | null = null) {
    if (index < 0 || index >= clips.length) return;
    setCurrentIndex(index);
    setClipTime(seekOffset ?? 0);
    setPendingSeekInClip(seekOffset);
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
      } else if (videoRef.current) {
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
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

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
      return;
    }

    if (el?.requestFullscreen) {
      el.requestFullscreen().catch(() => {
        if (vid?.webkitEnterFullscreen) vid.webkitEnterFullscreen();
      });
    } else if (el?.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    } else if (vid?.webkitEnterFullscreen) {
      vid.webkitEnterFullscreen();
    }
  }

  function copyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Watch Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0F172A]">
              {projectName} — {sprintTitle}
            </h1>
            <span
              className="text-xs font-medium px-2.5 py-0.5 rounded-full border"
              style={
                isPublic
                  ? {
                      color: "var(--ok)",
                      background: "var(--ok-bg)",
                      borderColor: "#bbf7d0",
                    }
                  : {
                      color: "var(--warn)",
                      background: "var(--warn-bg)",
                      borderColor: "#fecaca",
                    }
              }
            >
              {isPublic ? "Public" : "Private"}
            </span>
          </div>
          <p className="text-xs font-mono-tabular" style={{ color: "var(--muted)" }}>
            Watch ID: {watchId} · Deadline: {deadlineAtGmt6}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={copyLink} className="btn-secondary text-xs py-1.5 px-3">
            {copied ? "Copied link" : "Share link"}
          </button>
          {isMemberViewer && (
            <Link
              href={`/project/${projectCode}`}
              className="btn-primary text-xs py-1.5 px-3 no-underline"
            >
              Back to workspace
            </Link>
          )}
        </div>
      </div>

      {clips.length === 0 ? (
        <div className="hairline-card p-12 text-center space-y-2">
          <h2 className="text-base font-semibold text-[#0F172A]">No sprint videos submitted yet</h2>
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            Submitted videos from project members will automatically assemble into this sequential
            player.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Theater Player Column */}
          <div className="lg:col-span-8 space-y-4">
            <div
              ref={playerContainerRef}
              className={
                isFullscreen
                  ? "flex flex-col w-screen h-screen bg-[#09090B] overflow-hidden"
                  : "rounded-xl overflow-hidden border"
              }
              style={
                isFullscreen
                  ? { background: "var(--player-bg)" }
                  : { background: "var(--player-bg)", borderColor: "#1e293b" }
              }
            >
              {/* Single Unified Video Element */}
              <div
                className={
                  isFullscreen
                    ? "relative flex-1 min-h-0 bg-black flex items-center justify-center"
                    : "relative aspect-video bg-black flex items-center justify-center"
                }
              >
                {activeClip?.sourceType === "youtube" && activeClip.externalId ? (
                  <div
                    ref={ytContainerRef}
                    className="w-full h-full [&>div]:w-full [&>div]:h-full [&_iframe]:w-full [&_iframe]:h-full"
                  />
                ) : activeClip?.sourceType === "drive" && activeClip.externalId ? (
                  <iframe
                    key={activeClip.id}
                    src={`https://drive.google.com/file/d/${activeClip.externalId}/preview`}
                    className="w-full h-full border-0"
                    allow="autoplay; fullscreen"
                    allowFullScreen
                    title={`${activeClip.displayName} sprint video`}
                  />
                ) : activeClip?.videoUrl ? (
                  <video
                    key={activeClip.id}
                    ref={videoRef}
                    src={activeClip.videoUrl}
                    className="w-full h-full object-contain"
                    playsInline
                    onClick={togglePlayPause}
                    onDoubleClick={toggleFullscreen}
                    onLoadedMetadata={handleLoadedMetadata}
                    onTimeUpdate={() => {
                      if (videoRef.current) setClipTime(videoRef.current.currentTime);
                    }}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onEnded={handleClipEnded}
                  />
                ) : (
                  <div className="text-white text-sm">Video URL unavailable</div>
                )}

                {/* Presenter Overlay Pill */}
                {activeClip && (
                  <div className="absolute top-2.5 left-2.5 max-w-[calc(100%-20px)] truncate px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-md bg-black/75 text-white text-[11px] sm:text-xs backdrop-blur-sm flex items-center gap-1.5 sm:gap-2">
                    <span className="font-mono-tabular font-semibold text-blue-400 shrink-0">
                      {currentIndex + 1}/{clips.length}
                    </span>
                    <span className="font-medium truncate">{activeClip.displayName}</span>
                    <span className="hidden sm:inline text-slate-300 font-mono-tabular shrink-0">
                      ({activeClip.memberCode})
                    </span>
                  </div>
                )}
              </div>

              {/* Unified Multi-Segment Timeline & Controls */}
              <div className="p-3.5 space-y-3 text-white bg-[#09090B]">
                {/* Segmented Bar */}
                <div className="flex items-center gap-1 w-full h-2.5">
                  {segmentStats.items.map((seg, idx) => {
                    const widthPct =
                      segmentStats.totalDuration > 0
                        ? (seg.duration / segmentStats.totalDuration) * 100
                        : 100 / clips.length;
                    let filledPct = 0;
                    if (idx < currentIndex) filledPct = 100;
                    else if (idx === currentIndex) {
                      filledPct = seg.duration > 0 ? Math.min(100, (clipTime / seg.duration) * 100) : 0;
                    }

                    return (
                      <button
                        key={seg.id}
                        type="button"
                        title={`Part ${idx + 1}: ${clips[idx].displayName}`}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = Math.min(
                            1,
                            Math.max(0, (e.clientX - rect.left) / rect.width)
                          );
                          handleTimelineSeek(seg.start + ratio * seg.duration);
                        }}
                        style={{ width: `${widthPct}%` }}
                        className="relative h-full rounded-sm bg-slate-700 hover:bg-slate-600 overflow-hidden cursor-pointer border-0 p-0 transition-colors"
                      >
                        <span
                          className="block h-full"
                          style={{
                            width: `${filledPct}%`,
                            background: idx === currentIndex ? "#3B82F6" : "#60A5FA",
                          }}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Transport Controls */}
                <div className="flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => selectClip(currentIndex - 1, isPlaying, 0)}
                      disabled={currentIndex === 0}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white cursor-pointer border-0"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      onClick={togglePlayPause}
                      className="px-3.5 py-1 rounded font-semibold text-white cursor-pointer border-0"
                      style={{ background: "var(--accent)" }}
                    >
                      {isPlaying ? "Pause" : "Play"}
                    </button>
                    <button
                      type="button"
                      onClick={() => selectClip(currentIndex + 1, isPlaying, 0)}
                      disabled={currentIndex >= clips.length - 1}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white cursor-pointer border-0"
                    >
                      Next
                    </button>
                    <span className="font-mono-tabular text-slate-300 ml-1">
                      {formatDuration(currentGlobalTime)} /{" "}
                      {formatDuration(segmentStats.totalDuration)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer border-0"
                    >
                      {muted ? "Unmute" : "Mute"}
                    </button>
                    <select
                      aria-label="Playback speed"
                      value={playbackRate}
                      onChange={(e) => setPlaybackRate(Number(e.target.value))}
                      className="px-2 py-1 rounded bg-slate-800 text-slate-200 border-0 cursor-pointer font-mono-tabular"
                    >
                      <option value={1}>1x</option>
                      <option value={1.25}>1.25x</option>
                      <option value={1.5}>1.5x</option>
                      <option value={2}>2x</option>
                    </select>
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer border-0 inline-flex items-center gap-1.5"
                    >
                      {isFullscreen ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                        </svg>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                        </svg>
                      )}
                      <span>{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Active Presenter Metadata */}
            {activeClip && (
              <div className="hairline-card p-5 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="text-base font-semibold text-[#0F172A]">
                    Part {currentIndex + 1}: {activeClip.displayName} ({activeClip.memberCode})
                  </div>
                  <div className="text-xs font-mono-tabular" style={{ color: "var(--muted)" }}>
                    Submitted {activeClip.submittedAtGmt6}
                  </div>
                </div>
                {activeClip.note && (
                  <p className="text-sm" style={{ color: "var(--muted)" }}>
                    {activeClip.note}
                  </p>
                )}
                {projectDescription && (
                  <p className="text-xs pt-2 border-t" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>
                    Project: {projectDescription}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right Sidebar: Sequential Queue + GMT+6 Timing Transparency */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="hairline-card overflow-hidden">
              <div className="px-4 py-3" style={{ borderBottom: "1px solid var(--border)" }}>
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  Presentation queue ({clips.length} clips)
                </h2>
              </div>
              <div className="divide-y" style={{ borderColor: "var(--border)" }}>
                {clips.map((clip, idx) => {
                  const active = idx === currentIndex;
                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => selectClip(idx, true, 0)}
                      className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 cursor-pointer border-0 transition-colors"
                      style={{
                        background: active ? "#eff6ff" : "var(--surface)",
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-6 h-6 rounded text-xs font-mono-tabular font-semibold flex items-center justify-center shrink-0"
                          style={{
                            background: active ? "var(--accent)" : "var(--bg)",
                            color: active ? "#ffffff" : "var(--ink)",
                            border: active ? "none" : "1px solid var(--border)",
                          }}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#0F172A] truncate">
                            {clip.displayName}
                          </div>
                          <div
                            className="text-xs font-mono-tabular truncate"
                            style={{ color: "var(--muted)" }}
                          >
                            [{clip.sourceType.toUpperCase()}] {clip.submittedAtGmt6}
                          </div>
                        </div>
                      </div>
                      <span
                        className="text-xs font-mono-tabular shrink-0"
                        style={{ color: "var(--muted)" }}
                      >
                        {(durations[clip.id] ?? clip.durationSeconds)
                          ? formatDuration(durations[clip.id] ?? clip.durationSeconds)
                          : "—"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="hairline-card overflow-hidden">
              <div className="px-4 py-3" style={{ borderBottom: "1px solid var(--border)" }}>
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {timezoneOffset} submission transparency
                </h2>
              </div>
              <div className="divide-y text-xs" style={{ borderColor: "var(--border)" }}>
                {transparencyLedger.map((row) => (
                  <div key={row.memberId} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-[#0F172A] truncate">
                        {row.displayName} ({row.memberCode})
                      </div>
                      <div className="font-mono-tabular" style={{ color: "var(--muted)" }}>
                        {row.submittedAtGmt6}
                      </div>
                    </div>
                    <span
                      className="shrink-0 px-2 py-0.5 rounded-full border font-medium"
                      style={
                        row.timingStatus.state === "on_time" ||
                        row.timingStatus.state === "submitted"
                          ? {
                              color: "var(--ok)",
                              background: "var(--ok-bg)",
                              borderColor: "#bbf7d0",
                            }
                          : row.timingStatus.state === "late"
                          ? {
                              color: "var(--warn)",
                              background: "var(--warn-bg)",
                              borderColor: "#fecaca",
                            }
                          : {
                              color: "var(--muted)",
                              background: "var(--bg)",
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

            {reviews.length > 0 && (
              <div className="hairline-card overflow-hidden">
                <div className="px-4 py-3" style={{ borderBottom: "1px solid var(--border)" }}>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    Faculty &amp; reviewer feedback ({reviews.length})
                  </h2>
                </div>
                <div className="divide-y text-xs" style={{ borderColor: "var(--border)" }}>
                  {reviews.map((rev) => (
                    <div key={rev.id} className="px-4 py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0F172A]">
                          {rev.displayName} ({rev.role === "faculty" ? "Faculty" : "Manager"})
                        </span>
                        <span className="font-mono-tabular" style={{ color: "var(--muted)" }}>
                          {rev.createdAtFormatted}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#0F172A]">{rev.comment}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
