import React from "react";

const S = ({ size = 24, children, fill = "none", sw = 2, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {children}
  </svg>
);

export const Home = ({ on, ...p }) =>
  on ? (
    <S {...p} fill="currentColor" stroke="none"><path d="M22 23h-6.001a1 1 0 0 1-1-1v-5.455a2.997 2.997 0 1 0-5.993 0V22a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V11.543a1.002 1.002 0 0 1 .31-.724l10-9.543a1.001 1.001 0 0 1 1.38 0l10 9.543a1.002 1.002 0 0 1 .31.724V22a1 1 0 0 1-1 1Z" /></S>
  ) : (
    <S {...p}><path d="M9.005 16.545a2.997 2.997 0 0 1 2.997-2.997A2.997 2.997 0 0 1 15 16.545V22h7V11.543L12 2 2 11.543V22h7.005Z" /></S>
  );
export const Search = ({ on, ...p }) => (
  <S {...p} sw={on ? 3 : 2}><circle cx="10.5" cy="10.5" r="7.5" /><path d="m16.5 16.5 5.5 5.5" /></S>
);
export const Explore = ({ on, ...p }) => (
  <S {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="m15.9 8.1-2.4 5.4-5.4 2.4 2.4-5.4z" fill={on ? "currentColor" : "none"} />
  </S>
);
export const Reels = ({ on, ...p }) => (
  <S {...p}>
    <rect x="2" y="2" width="20" height="20" rx="5" fill={on ? "currentColor" : "none"} />
    <path d="M2.5 7.5h19M9 2.5l3 5M15 2.5l3 5" stroke={on ? "var(--bg)" : "currentColor"} />
    <path d="M10 11v6l5-3z" fill={on ? "var(--bg)" : "currentColor"} stroke={on ? "var(--bg)" : "currentColor"} />
  </S>
);
export const Send = ({ on, ...p }) => (
  <S {...p} fill={on ? "currentColor" : "none"}>
    <path d="M22 3 9.2 10.1M22 3l-7 18-3.8-8.8L2 8.4z" />
  </S>
);
export const Messenger = ({ on, ...p }) => (
  <S {...p} fill={on ? "currentColor" : "none"}>
    <path d="M12 2C6.5 2 2 6.1 2 11.3c0 2.9 1.4 5.4 3.7 7.1V22l3.4-1.9c.9.3 1.9.4 2.9.4 5.5 0 10-4.1 10-9.2S17.5 2 12 2Z" />
    <path d="m6.5 14 3.7-4 2.3 2.4 4.2-2.4-3.7 4-2.3-2.4z" fill={on ? "var(--bg)" : "currentColor"} stroke={on ? "var(--bg)" : "currentColor"} sw="1" />
  </S>
);
export const Heart = ({ on, ...p }) =>
  on ? (
    <S {...p} fill="currentColor" stroke="none"><path d="M16.8 2.8c-2 0-3.8 1-4.8 2.7-1-1.7-2.8-2.7-4.8-2.7C4 2.8 1.6 5.3 1.6 8.6c0 3.4 2.9 5.9 7.3 9.8l2.5 2.2c.3.3.8.3 1.2 0l2.5-2.2c4.4-3.9 7.3-6.4 7.3-9.8 0-3.3-2.4-5.8-5.6-5.8Z" /></S>
  ) : (
    <S {...p}><path d="M16.8 3.4c-2.2 0-3.9 1.3-4.8 3-1-1.7-2.6-3-4.8-3-3 0-5.1 2.4-5.1 5.3 0 3.2 2.7 5.5 6.8 9.2l3.1 2.7 3.1-2.7c4.1-3.7 6.8-6 6.8-9.2 0-2.9-2.1-5.3-5.1-5.3Z" /></S>
  );
export const Plus = (p) => (
  <S {...p}><rect x="2" y="2" width="20" height="20" rx="6" /><path d="M12 7v10M7 12h10" /></S>
);
export const PlusThin = (p) => <S {...p}><path d="M12 4v16M4 12h16" /></S>;
export const Comment = (p) => <S {...p}><path d="M20.7 16.7A9.9 9.9 0 1 0 17 20.4L22 22Z" /></S>;
export const Bookmark = ({ on, ...p }) => <S {...p} fill={on ? "currentColor" : "none"}><path d="M20 21 12 13.4 4 21V3h16z" /></S>;
export const More = (p) => (
  <S {...p} fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></S>
);
export const Menu = (p) => <S {...p}><path d="M3 5h18M3 12h18M3 19h18" /></S>;
export const Back = (p) => <S {...p}><path d="M15 18 9 12l6-6" /></S>;
export const ChevronR = (p) => <S {...p}><path d="m9 18 6-6-6-6" /></S>;
export const ChevronL = (p) => <S {...p}><path d="m15 18-6-6 6-6" /></S>;
export const ChevronD = (p) => <S {...p}><path d="m6 9 6 6 6-6" /></S>;
export const Close = (p) => <S {...p}><path d="M18 6 6 18M6 6l12 12" /></S>;
export const VolumeOn = (p) => (
  <S {...p} fill="currentColor" stroke="none"><path d="M11 4 6 9H2v6h4l5 5zM15.5 8.5a5 5 0 0 1 0 7l-1-1a3.6 3.6 0 0 0 0-5zM18 6a8.5 8.5 0 0 1 0 12l-1-1a7 7 0 0 0 0-10z" /></S>
);
export const VolumeOff = (p) => (
  <S {...p} fill="currentColor" stroke="none"><path d="M11 4 6 9H2v6h4l5 5zM16 9l6 6M22 9l-6 6" stroke="currentColor" strokeWidth="2" /></S>
);
export const Play = (p) => <S {...p} fill="currentColor" stroke="none"><path d="M6 3.5v17l14-8.5z" /></S>;
export const Pause = (p) => <S {...p} fill="currentColor" stroke="none"><rect x="5" y="3" width="5" height="18" rx="1" /><rect x="14" y="3" width="5" height="18" rx="1" /></S>;
export const Settings = (p) => (
  <S {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></S>
);
export const Moon = (p) => <S {...p}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></S>;
export const Sun = (p) => (
  <S {...p}><circle cx="12" cy="12" r="4.5" /><path d="M12 1.5v2M12 20.5v2M4.6 4.6 6 6M18 18l1.4 1.4M1.5 12h2M20.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></S>
);
export const Download = (p) => <S {...p}><path d="M12 3v12M7 10l5 5 5-5M4 21h16" /></S>;
export const Megaphone = (p) => (
  <S {...p}><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1ZM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></S>
);
export const Shield = (p) => <S {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></S>;
export const Grid = (p) => (
  <S {...p} size={p.size || 12}><rect x="3" y="3" width="18" height="18" /><path d="M9 3v18M15 3v18M3 9h18M3 15h18" /></S>
);
export const Tag = (p) => (
  <S {...p} size={p.size || 12}><path d="M10 2H4a2 2 0 0 0-2 2v6l12 12 8-8Z" /><circle cx="7" cy="7" r="1.5" /></S>
);
export const UserIc = (p) => <S {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></S>;
export const Users = (p) => (
  <S {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M22 20a6.5 6.5 0 0 0-4-6" /></S>
);
export const Archive = (p) => <S {...p}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></S>;
export const Chart = (p) => <S {...p}><path d="M3 3v18h18" /><path d="M7 15v3M12 10v8M17 6v12" /></S>;
export const Check = (p) => <S {...p}><path d="M20 6 9 17l-5-5" /></S>;
export const Verified = ({ size = 14 }) => (
  <svg className="verified" width={size} height={size} viewBox="0 0 40 40" aria-label="Verified">
    <path fill="#0095F6" d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Z" />
    <path fill="#fff" d="m17.21 27.2-6.03-6.04 2.4-2.4 3.63 3.63 8.66-8.66 2.4 2.4z" />
  </svg>
);
export const LinkIc = (p) => <S {...p}><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></S>;
export const ImageIc = (p) => <S {...p}><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></S>;
export const Pin = (p) => <S {...p}><path d="M12 17v5M9 3h6l-1 7 4 3H6l4-3z" /></S>;
export const Location = (p) => <S {...p}><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z" /><circle cx="12" cy="10" r="2.5" /></S>;
export const Music = (p) => <S {...p}><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></S>;
export const Smile = (p) => <S {...p}><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></S>;
export const Camera = (p) => <S {...p}><path d="M3 8a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="4" /></S>;
export const Info = (p) => <S {...p}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></S>;
export const Edit = (p) => <S {...p}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></S>;
export const Trash = (p) => <S {...p}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></S>;
export const Lock = (p) => <S {...p}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></S>;
export const Logout = (p) => <S {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></S>;
export const Star = ({ on, ...p }) => <S {...p} fill={on ? "currentColor" : "none"}><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" /></S>;
export const Copy = (p) => <S {...p}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></S>;
export const Flag = (p) => <S {...p}><path d="M4 22V4s1-1 4-1 5 2 8 2 4-1 4-1v11s-1 1-4 1-5-2-8-2-4 1-4 1" /></S>;
export const Eye = ({ off, ...p }) => (
  <S {...p}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12Z" /><circle cx="12" cy="12" r="3" />{off && <path d="M3 3l18 18" />}</S>
);
export const Carousel = (p) => (
  <S {...p} fill="currentColor" stroke="none"><path d="M17 2H8a3 3 0 0 0-3 3v1h-.5A2.5 2.5 0 0 0 2 8.5V19a3 3 0 0 0 3 3h10.5a2.5 2.5 0 0 0 2.5-2.5V19h-.1 0A3 3 0 0 0 21 16V5a3 3 0 0 0-3-3Zm2 14a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1Z" /></S>
);
export const ReelBadge = (p) => <S {...p} fill="currentColor" stroke="none"><path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm5 6v7l6-3.5z" /></S>;
export const Phone = (p) => <S {...p}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" /></S>;
export const Activity = (p) => <S {...p}><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></S>;
export const Reply = (p) => <S {...p}><path d="M9 14 4 9l5-5" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></S>;
export const Gallery = ImageIc;

export const LogoMark = ({ size = 26, flat = false }) => {
  // unique gradient ids: a hidden copy elsewhere on the page must not break this one
  const id = React.useId().replace(/:/g, "");
  return (
  <svg className="lm" width={size} height={size} viewBox="0 0 512 512" aria-label="BLuxury">
    <defs>
      <linearGradient id={"g" + id} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#8a6a1f" /><stop offset=".35" stopColor="#d4af37" /><stop offset=".55" stopColor="#f6e09a" /><stop offset=".8" stopColor="#c9a24a" /><stop offset="1" stopColor="#8a6a1f" />
      </linearGradient>
      <radialGradient id={"n" + id} cx=".5" cy=".35" r=".8"><stop offset="0" stopColor="#0b7a50" /><stop offset=".6" stopColor="#00573a" /><stop offset="1" stopColor="#003422" /></radialGradient>
    </defs>
    {!flat && <rect width="512" height="512" rx="112" fill={"url(#n" + id + ")"} />}
    <circle cx="256" cy="256" r="206" fill="none" stroke={"url(#g" + id + ")"} strokeWidth="14" />
    <g transform="translate(-16,-2)">
      <path fillRule="evenodd" fill={"url(#g" + id + ")"} d="M150 128H292C346 128 378 156 378 196C378 224 362 242 336 252C372 262 394 288 394 324C394 362 362 388 306 388H150V370H174V146H150ZM222 148V242H284C314 242 330 224 330 195C330 166 314 148 284 148ZM222 264V366H296C330 366 346 348 346 315C346 282 330 264 296 264Z" />
    </g>
    <path fill={"url(#g" + id + ")"} d="M256 72l7 15 15 7-15 7-7 15-7-15-15-7 15-7z" />
  </svg>
);
};

// Full brand lock-up: monogram + "BLUXURY / SOCIAL MEDIA"
export const Wordmark = ({ size = 30, onClick }) => (
  <span className="logo-word" onClick={onClick}>
    <LogoMark size={size} />
    <span>BLUXURY<small>SOCIAL MEDIA</small></span>
  </span>
);
export const Bag = (p) => <S {...p}><path d="M5 8h14l-1 13H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></S>;
export const Upload = (p) => <S {...p}><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></S>;
export const AudioWave = (p) => <S {...p}><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" /></S>;
export const Flip = (p) => <S {...p}><path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2" /><path d="M20 4v4h-4M4 20v-4h4" /></S>;
export const VideoCall = (p) => <S {...p}><rect x="2" y="6" width="14" height="12" rx="2" /><path d="m16 10 6-3.5v11L16 14" /></S>;
export const CameraIc = (p) => <S {...p}><path d="M3 8a2 2 0 0 1 2-2h2.5l1.5-2h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><circle cx="12" cy="13" r="4" /></S>;
