"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[OG_Submission] Unhandled error:", error);
  }, [error]);

  return (
    <html>
      <body className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-[#fafafa]">
        <div className="max-w-md">
          <h2 className="text-xl font-bold text-[#0f172a] mb-2">
            Something went wrong
          </h2>
          <p className="text-sm text-[#64748b] mb-6">
            {error?.message || "An unexpected error occurred."}
          </p>
          <button
            onClick={() => reset()}
            className="btn-primary w-full"
          >
            Try again
          </button>
          <p className="text-xs mt-4" style={{ color: "var(--muted)" }}>
            If this keeps happening, open an issue at{" "}
            <a
              href="https://github.com/the-lethalcoder/OG_Submission/issues/new"
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-blue-600"
            >
              GitHub
            </a>
            .
          </p>
        </div>
      </body>
    </html>
  );
}
