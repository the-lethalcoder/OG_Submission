import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "OG_Submission — Sprint Video Submissions";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#FAFAFA",
          padding: "64px 72px",
          fontFamily: "sans-serif",
          color: "#0F172A",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "14px",
              backgroundColor: "#0052FF",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              padding: "10px",
            }}
          >
            <svg width="36" height="36" viewBox="0 0 64 64" fill="none">
              <path
                d="M25.5 14.5C25.5 12.9 27.3 12 28.6 12.9L42.2 21.4C43.4 22.2 43.4 24 42.2 24.8L28.6 33.3C27.3 34.2 25.5 33.3 25.5 31.7V14.5Z"
                fill="#FFFFFF"
              />
              <rect x="13" y="38.5" width="38" height="4.8" rx="2.4" fill="#FFFFFF" />
              <rect x="13" y="46" width="29" height="4.8" rx="2.4" fill="#FFFFFF" fillOpacity="0.82" />
              <rect x="13" y="53.5" width="19" height="4.8" rx="2.4" fill="#FFFFFF" fillOpacity="0.58" />
            </svg>
          </div>
          <span style={{ fontSize: "30px", fontWeight: 700, letterSpacing: "-0.02em" }}>
            OG_Submission
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "960px" }}>
          <div style={{ fontSize: "58px", fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.03em" }}>
            Sprint video submissions with full timing transparency
          </div>
          <div style={{ fontSize: "26px", color: "#64748B", lineHeight: 1.4 }}>
            Upload clips or link YouTube &amp; Drive, arrange presentation order, and share one unified sequential player.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div
            style={{
              padding: "10px 18px",
              borderRadius: "10px",
              backgroundColor: "#EFF6FF",
              border: "1px solid #BFDBFE",
              color: "#0052FF",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            Direct R2 / YouTube / Drive
          </div>
          <div
            style={{
              padding: "10px 18px",
              borderRadius: "10px",
              backgroundColor: "#FFFFFF",
              border: "1px solid #E2E8F0",
              color: "#0F172A",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            Timezone-Accurate Logs
          </div>
          <div
            style={{
              padding: "10px 18px",
              borderRadius: "10px",
              backgroundColor: "#FFFFFF",
              border: "1px solid #E2E8F0",
              color: "#0F172A",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            Sequential Player
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
