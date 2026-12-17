"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { SessionPayload } from "@/lib/auth";
import { DEFAULT_TIMEZONE, formatInTimeZone } from "@/lib/time";

export default function RetroTaskbar({
  initialSession,
}: {
  initialSession: SessionPayload | null;
}) {
  const pathname = usePathname();
  const [startOpen, setStartOpen] = useState(false);
  const [timeZone, setTimeZone] = useState<string>(DEFAULT_TIMEZONE);
  const [fullClock, setFullClock] = useState<string>("");
  const [compactClock, setCompactClock] = useState<string>("");
  const startContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onTz = (evt: Event) => {
      const next = (evt as CustomEvent<string>).detail;
      if (next) setTimeZone(next);
    };
    window.addEventListener("og-timezone", onTz);
    return () => window.removeEventListener("og-timezone", onTz);
  }, []);

  useEffect(() => {
    const tick = () => {
      const formatted = formatInTimeZone(new Date(), timeZone);
      const parts = formatted.split(" ");
      const timePart = parts[1] || formatted;
      const tzPart = parts.slice(2).join(" ");
      setFullClock(formatted);
      setCompactClock(tzPart ? `${timePart} ${tzPart}` : timePart);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timeZone]);

  useEffect(() => {
    if (!startOpen) return;
    function onDocMouseDown(e: MouseEvent) {
      if (startContainerRef.current && !startContainerRef.current.contains(e.target as Node)) {
        setStartOpen(false);
      }
    }
    function onDocKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setStartOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onDocKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onDocKeyDown);
    };
  }, [startOpen]);

  const isHome = pathname === "/";
  const isProject = pathname.startsWith("/project/");
  const isWatch = pathname.startsWith("/watch/");

  const pressedTaskStyle: React.CSSProperties = {
    background: "#dfdfdf",
    border: "1px solid #000000",
    boxShadow: "inset 1px 1px #555555, inset -1px -1px #ffffff",
    color: "var(--text)",
  };

  const raisedTaskStyle: React.CSSProperties = {
    background: "var(--surface)",
    border: "1px solid #000000",
    boxShadow: "var(--shadow-deep)",
    color: "var(--text)",
  };

  return (
    <footer
      aria-label="Desktop taskbar"
      className="fixed bottom-0 inset-x-0 z-30 select-none"
      style={{
        background: "var(--surface)",
        borderTop: "2px solid #ffffff",
        boxShadow: "0 -1px 0 #808080",
      }}
    >
      <div className="w-full px-2 py-1 flex items-center gap-1.5">
        {/* Start Button + Navigation Menu */}
        <div ref={startContainerRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setStartOpen((v) => !v)}
            aria-expanded={startOpen}
            aria-haspopup="menu"
            className="h-[30px] px-2.5 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
            style={startOpen ? pressedTaskStyle : raisedTaskStyle}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 12 12"
              shapeRendering="crispEdges"
              aria-hidden="true"
            >
              <rect x="0" y="1" width="5" height="4" fill="#d13438" />
              <rect x="6" y="1" width="5" height="4" fill="#107c10" />
              <rect x="0" y="6" width="5" height="4" fill="#0078d4" />
              <rect x="6" y="6" width="5" height="4" fill="#ffb900" />
            </svg>
            <span>Start</span>
          </button>

          {startOpen && (
            <div
              role="menu"
              className="absolute bottom-full left-0 mb-1 w-64 flex border"
              style={{
                background: "var(--surface)",
                borderColor: "var(--control-border)",
                boxShadow: "var(--shadow-deep)",
              }}
            >
              <div
                className="w-7 shrink-0 flex items-end justify-center py-2"
                style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                aria-hidden="true"
              >
                <span
                  className="font-display-90 text-xs font-bold leading-none whitespace-nowrap"
                  style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                >
                  OG_90
                </span>
              </div>

              <div className="flex-1 py-1 text-xs flex flex-col">
                <Link
                  href="/"
                  role="menuitem"
                  onClick={() => setStartOpen(false)}
                  className="px-3 py-2 flex items-center justify-between no-underline hover:bg-[#000080] hover:text-white text-[var(--text)]"
                >
                  <span className="font-bold">Portal Home</span>
                  <span className="font-mono-tabular opacity-75">/</span>
                </Link>

                {initialSession && (
                  <Link
                    href={`/project/${initialSession.projectCode}`}
                    role="menuitem"
                    onClick={() => setStartOpen(false)}
                    className="px-3 py-2 flex items-center justify-between no-underline hover:bg-[#000080] hover:text-white text-[var(--text)]"
                  >
                    <span className="font-bold truncate">
                      Workspace: {initialSession.projectCode}
                    </span>
                    <span className="font-mono-tabular opacity-75">[{initialSession.role}]</span>
                  </Link>
                )}

                <div className="my-1 border-t" style={{ borderColor: "var(--border)" }} />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setStartOpen(false);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="w-full text-left px-3 py-2 font-bold hover:bg-[#000080] hover:text-white text-[var(--text)] cursor-pointer border-0 bg-transparent"
                >
                  Scroll to top
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Vertical divider */}
        <span
          className="h-6 w-[2px] shrink-0"
          style={{ borderLeft: "1px solid #808080", borderRight: "1px solid #ffffff" }}
          aria-hidden="true"
        />

        {/* Open Window Task Switcher */}
        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto">
          <Link
            href="/"
            className="h-[30px] px-2.5 max-w-[170px] inline-flex items-center gap-1.5 text-xs no-underline shrink-0"
            style={isHome ? pressedTaskStyle : raisedTaskStyle}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              shapeRendering="crispEdges"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect x="1" y="1" width="10" height="9" fill="#000080" />
              <rect x="2" y="3" width="8" height="6" fill="#ffffff" />
            </svg>
            <span className={`truncate ${isHome ? "font-bold" : ""}`}>
              Portal
            </span>
          </Link>

          {initialSession && (
            <Link
              href={`/project/${initialSession.projectCode}`}
              className="h-[30px] px-2.5 max-w-[210px] inline-flex items-center gap-1.5 text-xs no-underline shrink-0"
              style={isProject ? pressedTaskStyle : raisedTaskStyle}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                shapeRendering="crispEdges"
                aria-hidden="true"
                className="shrink-0"
              >
                <rect x="1" y="2" width="4" height="2" fill="#c0a000" />
                <rect x="1" y="4" width="10" height="6" fill="#ffff00" />
              </svg>
              <span className={`truncate ${isProject ? "font-bold" : ""}`}>
                {initialSession.projectCode}
              </span>
            </Link>
          )}

          {isWatch && (
            <span
              className="h-[30px] px-2.5 max-w-[170px] inline-flex items-center gap-1.5 text-xs shrink-0"
              style={pressedTaskStyle}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                shapeRendering="crispEdges"
                aria-hidden="true"
                className="shrink-0"
              >
                <rect x="1" y="2" width="10" height="8" fill="#000080" />
                <rect x="4" y="4" width="4" height="4" fill="#ffffff" />
              </svg>
              <span className="truncate font-bold">Sprint Player</span>
            </span>
          )}
        </div>

        {/* System Tray — Single Live Clock */}
        <div
          className="h-[30px] px-2.5 shrink-0 inline-flex items-center gap-2 text-xs font-mono-tabular"
          style={{
            background: "var(--surface)",
            boxShadow: "inset 1px 1px #808080, inset -1px -1px #ffffff",
            color: "var(--text)",
          }}
          title={`Active timezone: ${timeZone}`}
        >
          <span
            className="w-2 h-2 shrink-0"
            style={{ background: "var(--ok)", border: "1px solid #000" }}
            aria-hidden="true"
          />
          <span className="hidden md:inline">{fullClock || "Loading..."}</span>
          <span className="md:hidden">{compactClock || "--:--:--"}</span>
        </div>
      </div>
    </footer>
  );
}
