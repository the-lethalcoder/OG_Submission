"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function WatchError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    console.error("[OG_Submission] Watch player error:", error);
  }, [error]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-[#fafafa]">
      <div className="max-w-md">
        <h2 className="text-xl font-bold text-[#0f172a] mb-2">
          Couldn&apos;t load the presentation
        </h2>
        <p className="text-sm text-[#64748b] mb-6">
          {error?.message || "An unexpected error occurred."}
        </p>
        <button onClick={() => reset()} className="btn-primary w-full mb-3">
          Try again
        </button>
        <button
          onClick={() => {
            router.push("/");
            router.refresh();
          }}
          className="btn-secondary w-full mb-4"
        >
          Back to home
        </button>
        <p className="text-xs" style={{ color: "var(--muted)" }}>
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
    </div>
  );
}
