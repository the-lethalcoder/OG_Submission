# OG_Submission Design System

## Controls
- `style`: `desktop90`
- `density`: `3` (body 16px, balanced window spacing, comfortable touch targets)
- `boldness`: `3` (one signature element, clean structural hierarchy)
- `motion`: `1` (tactile feedback on user press/hover actions only; `prefers-reduced-motion` respected)
- `theme`: `native` (classic teal desktop + silver window chrome + navy active titlebars)
- `corners`: `0px` (`--allow zero-radius`)

## Color Tokens (`src/app/globals.css`)
- `--bg`: `#62a8a8` (teal desktop canvas)
- `--surface`: `#c3c3c3` (raised window surface)
- `--surface-subtle`: `#d6d6d6` (active chrome hover surface)
- `--surface-well`: `#ffffff` (sunken input, table, and listbox well)
- `--text`: `#000000` (primary ink)
- `--muted`: `#262626` (secondary ink)
- `--border`: `#555555` (bevel shadow line)
- `--control-border`: `#333333` (outer control outline)
- `--accent`: `#000080` (active titlebar and selection fill)
- `--on-accent`: `#ffffff` (text on active accent)

## Typography (`src/app/layout.tsx`, `src/app/globals.css`)
- `--font-display`: `"Pixelify Sans", "Tahoma", system-ui, sans-serif` (page titles and window titlebars)
- `--font-body`: `"Tahoma", "Verdana", "Geneva", sans-serif` (UI controls, forms, and body copy)
- `--font-mono`: `"Google Sans Code", "Courier New", monospace` (timestamps, Member IDs, Project Codes, Watch IDs)

## Signature Element
Real 90s desktop windows (`.win-window`, `.win-titlebar`, `.win-chrome-btn` collapse toggles, `.win-well` sunken wells, classic raised 3D beveled controls `.btn-primary` / `.btn-secondary`, folder tabs, and segmented desktop player track) organizing project credentials, sprint timing ledgers, and sequential team video playback without wrapping the landing page in a decorative outer browser frame.
