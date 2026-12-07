# Attendance Report exports run client-side as vector PDF and Canvas JPEG

Staff review the Attendance Report's Table view in meetings and share it across devices (desktop and
installed mobile PWA). Exporting that Table to **PDF** (multi-page Landscape A4 with repeated
Student/Rate columns and date/title headers) and **JPEG** (one complete, uncropped high-resolution
image) runs entirely client-side in the browser: a pure layout and pagination model feeds a true
vector PDF renderer (with an embedded Unicode font covering English, German and Turkish) and an HTML
Canvas JPEG renderer. Both render in a fixed light palette regardless of the user's Dark mode
setting, are staff-only like the Report itself, and write nothing to `audit_log`.

## Considered options

- **Browser print dialog (`window.print()`), like Duties' Current round view.** Rejected: browser
  print cannot trigger a direct `.pdf` file download on desktop or mobile PWA, cannot produce a
  JPEG, and does not reliably repeat sticky Student/Rate columns across horizontal slices of a wide
  Cycle matrix.
- **Server-side rendering with headless Chromium (Playwright / Puppeteer) in Docker.** Rejected:
  the production container (`node:24-slim` standalone) ships no browser binaries; adding Chromium
  would substantially inflate image size, memory footprint and attack surface for a single read-only
  export.
- **Rasterizing each PDF page from Canvas images instead of vector PDF.** Rejected: produces much
  larger files and non-selectable text when staff search or zoom a multi-page report in a meeting.

## Consequences

- The Table view's export visual language (mark cells, Rate bands, Group sections, vertical Roll
  call titles) is maintained alongside `ReportMatrix` rather than inherited automatically from CSS,
  mitigated by sharing the same pure `ReportMatrix` data model and light-mode colour tokens.
- The PDF generator and embedded Unicode font are loaded lazily on demand when staff click PDF
  export, keeping the initial Report page bundle unchanged.
- Very large tables (e.g. a full year of hundreds of Roll calls) can hit browser Canvas dimension
  limits for JPEG; the JPEG exporter gracefully scales down and falls back to recommending PDF
  export when a single image would become unreadable.
