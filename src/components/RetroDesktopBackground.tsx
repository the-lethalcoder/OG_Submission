import React from "react";

function MyComputerIcon({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="3" y="1" width="10" height="8" fill="#000000" />
      <rect x="4" y="2" width="8" height="6" fill="#c0c0c0" />
      <rect x="4" y="2" width="8" height="1" fill="#ffffff" />
      <rect x="5" y="3" width="6" height="4" fill="#008080" />
      <rect x="5" y="3" width="2" height="2" fill="#00ffff" />
      <rect x="6" y="9" width="4" height="1" fill="#808080" />
      <rect x="2" y="10" width="12" height="4" fill="#000000" />
      <rect x="3" y="11" width="10" height="2" fill="#c0c0c0" />
      <rect x="4" y="12" width="1" height="1" fill="#00ff00" />
      <rect x="8" y="12" width="4" height="1" fill="#000000" />
    </svg>
  );
}

function FolderIcon({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="1" y="2" width="6" height="2" fill="#000000" />
      <rect x="2" y="3" width="4" height="1" fill="#ffff00" />
      <rect x="1" y="4" width="14" height="10" fill="#000000" />
      <rect x="2" y="5" width="12" height="8" fill="#c0a000" />
      <rect x="3" y="7" width="11" height="6" fill="#ffff00" />
    </svg>
  );
}

function RecycleBinIcon({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <rect x="5" y="1" width="3" height="2" fill="#ffffff" />
      <rect x="8" y="2" width="3" height="1" fill="#ffffc0" />
      <rect x="2" y="3" width="12" height="2" fill="#000000" />
      <rect x="3" y="4" width="10" height="1" fill="#ffffff" />
      <rect x="3" y="5" width="10" height="10" fill="#000000" />
      <rect x="4" y="5" width="8" height="9" fill="#c0c0c0" />
      <rect x="7" y="7" width="2" height="1" fill="#00a000" />
      <rect x="6" y="9" width="2" height="2" fill="#00a000" />
      <rect x="9" y="9" width="1" height="2" fill="#00a000" />
    </svg>
  );
}

function DesktopShortcut({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="w-[68px] flex flex-col items-center gap-1 text-center">
      {children}
      <span
        className="text-[10px] leading-[1.1] font-mono text-white"
        style={{ textShadow: "1px 1px 0 #000000" }}
      >
        {label}
      </span>
    </div>
  );
}

export default function RetroDesktopBackground() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden"
    >
      {/* Sparse, subtle pixel-icon desktop wallpaper */}
      <svg className="w-full h-full opacity-[0.07]" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id="win95-desktop-pattern"
            width="340"
            height="340"
            patternUnits="userSpaceOnUse"
          >
            {/* CRT PC */}
            <g transform="translate(36 36) scale(1.75)" shapeRendering="crispEdges">
              <rect x="3" y="1" width="10" height="8" fill="#0f2f2f" />
              <rect x="5" y="3" width="6" height="4" fill="#ffffff" />
              <rect x="2" y="10" width="12" height="4" fill="#0f2f2f" />
            </g>

            {/* Folder */}
            <g transform="translate(210 120) scale(1.75)" shapeRendering="crispEdges">
              <rect x="1" y="2" width="6" height="2" fill="#0f2f2f" />
              <rect x="1" y="4" width="14" height="9" fill="#0f2f2f" />
              <rect x="3" y="6" width="10" height="1" fill="#ffffff" />
            </g>

            {/* Floppy */}
            <g transform="translate(96 230) scale(1.75)" shapeRendering="crispEdges">
              <rect x="2" y="1" width="12" height="14" fill="#0f2f2f" />
              <rect x="5" y="2" width="6" height="4" fill="#ffffff" />
              <rect x="4" y="8" width="8" height="5" fill="#ffffff" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#win95-desktop-pattern)" />
      </svg>

      {/* Minimal outer-margin desktop icons */}
      <div className="hidden xl:flex flex-col gap-5 fixed left-4 top-16 opacity-75">
        <DesktopShortcut label="My Computer">
          <MyComputerIcon />
        </DesktopShortcut>
        <DesktopShortcut label="Projects">
          <FolderIcon />
        </DesktopShortcut>
      </div>

      <div className="hidden xl:flex fixed right-4 bottom-14 opacity-75">
        <DesktopShortcut label="Recycle Bin">
          <RecycleBinIcon />
        </DesktopShortcut>
      </div>
    </div>
  );
}
