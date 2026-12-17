"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface DesktopSelectOption {
  value: string;
  label: string;
}

export default function DesktopSelect({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  disabled = false,
  className = "",
  buttonClassName = "",
  menuAlign = "left",
  openUpwards = false,
}: {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: readonly DesktopSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  menuAlign?: "left" | "right";
  openUpwards?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value)
    )
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  const selectedOption = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    const idx = options.findIndex((o) => o.value === value);
    if (idx >= 0) setActiveIdx(idx);
  }, [value, options]);

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onDocKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onDocKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onDocKeyDown);
    };
  }, [open]);

  function selectIndex(idx: number) {
    const chosen = options[idx];
    if (!chosen) return;
    onChange(chosen.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = e.key === "ArrowDown" ? 1 : -1;
      setActiveIdx((prev) => (prev + delta + options.length) % Math.max(1, options.length));
    } else if (e.key === "Enter" || e.key === " ") {
      if (open) {
        e.preventDefault();
        selectIndex(activeIdx);
      }
    }
  }

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => {
            if (!v) {
              setActiveIdx(
                Math.max(
                  0,
                  options.findIndex((o) => o.value === value)
                )
              );
            }
            return !v;
          });
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`w-full min-h-[40px] text-sm flex items-stretch justify-between text-left border border-[var(--control-border)] cursor-pointer p-[2px] disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-dotted focus-visible:outline-[#000080] ${buttonClassName}`}
        style={{
          background: disabled ? "var(--surface-subtle)" : "var(--surface-well)",
          boxShadow: "var(--shadow-sunken)",
          color: disabled ? "var(--muted)" : "var(--text)",
        }}
      >
        <span className="flex-1 min-w-0 truncate px-2 py-1.5 flex items-center">
          {selectedOption?.label ?? value}
        </span>
        <span
          className="w-7 shrink-0 flex items-center justify-center border-l border-[var(--control-border)]"
          style={{
            background: "var(--surface)",
            boxShadow: open
              ? "inset 1px 1px #555555, inset -1px -1px #ffffff"
              : "inset -1px -1px #000000, inset 1px 1px #ffffff, inset -2px -2px #7f7f7f, inset 2px 2px #dfdfdf",
            color: "var(--text)",
          }}
          aria-hidden="true"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
            <polygon points="1,3 9,3 5,7.5" />
          </svg>
        </span>
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute z-50 min-w-full max-h-60 overflow-y-auto win-well p-0.5 text-left ${
            openUpwards ? "bottom-full mb-0.5" : "top-full mt-0.5"
          } ${menuAlign === "right" ? "right-0" : "left-0"}`}
          style={{
            boxShadow: "2px 2px 0px #000000, inset 2px 2px #555555, inset -2px -2px #ffffff",
          }}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === activeIdx;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => selectIndex(idx)}
                className="px-2.5 py-1.5 cursor-pointer whitespace-nowrap select-none text-xs sm:text-sm"
                style={
                  isHighlighted
                    ? {
                        background: "var(--accent)",
                        color: "var(--on-accent)",
                        fontWeight: isSelected ? 700 : 500,
                      }
                    : {
                        background: "var(--surface-well)",
                        color: isSelected ? "var(--accent)" : "var(--text)",
                        fontWeight: isSelected ? 700 : 500,
                      }
                }
              >
                {opt.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
