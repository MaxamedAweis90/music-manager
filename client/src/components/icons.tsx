import { useId, type SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function IconBase({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function WaveMark({ className }: { className?: string }) {
  const gradientId = useId();
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff6b8c" />
          <stop offset="0.52" stopColor="#d91e45" />
          <stop offset="1" stopColor="#7c0b24" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="13" fill={`url(#${gradientId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="37"
        height="37"
        rx="12.5"
        fill="none"
        stroke="#fff3f5"
        strokeOpacity="0.24"
      />
      <path
        d="M7.5 21.5h4.3c1.8-6.6 3.6-6.6 5.4 0s3.6 6.6 5.4 0 3.6-6.2 5.3-1.7"
        fill="none"
        stroke="#fff3f5"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="30.5" cy="12" r="2.2" fill="#ffb56e" />
    </svg>
  );
}

export function LibraryIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.4" />
      <path d="M12 3.5v3.2M12 17.3v3.2M3.5 12h3.2M17.3 12h3.2" />
    </IconBase>
  );
}

export function ImportIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 4v10.5" />
      <path d="m8.2 11 3.8 3.8 3.8-3.8" />
      <path d="M5 16.5v2.2A1.3 1.3 0 0 0 6.3 20h11.4a1.3 1.3 0 0 0 1.3-1.3v-2.2" />
    </IconBase>
  );
}

export function PlaylistIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 7h11M4 12h8M4 17h5" />
      <path d="M16.5 16.2V6.5l4-1v9.4" />
      <circle cx="15" cy="17.2" r="1.7" />
      <circle cx="19" cy="15.7" r="1.7" />
    </IconBase>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="13" cy="17" r="2" />
    </IconBase>
  );
}

export function LogoutIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 5H6.3A1.3 1.3 0 0 0 5 6.3v11.4A1.3 1.3 0 0 0 6.3 19H10" />
      <path d="M14.5 8.5 18 12l-3.5 3.5M18 12H9.5" />
    </IconBase>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M8.5 5.8v12.4L19 12 8.5 5.8Z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="7" y="5.5" width="3.2" height="13" rx="1.1" fill="currentColor" stroke="none" />
      <rect x="13.8" y="5.5" width="3.2" height="13" rx="1.1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="6.8" y="6.8" width="10.4" height="10.4" rx="2.2" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function ExpandIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m6.5 14.5 5.5-5.5 5.5 5.5" />
    </IconBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
    </IconBase>
  );
}

export function LyricsIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5 7h14M5 12h9M5 17h11" />
    </IconBase>
  );
}

export function QueueIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 7h9M4 12h7M4 17h5" />
      <path d="M16.5 6.5v9.8" />
      <path d="m16.5 6.5 3.5-.8v9.6" />
      <circle cx="14.8" cy="16.6" r="1.7" />
    </IconBase>
  );
}

export function ListIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M8.5 7h11M8.5 12h11M8.5 17h11" />
      <circle cx="4.5" cy="7" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="17" r="1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function GridIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="4.5" y="4.5" width="6" height="6" rx="1.4" />
      <rect x="13.5" y="4.5" width="6" height="6" rx="1.4" />
      <rect x="4.5" y="13.5" width="6" height="6" rx="1.4" />
      <rect x="13.5" y="13.5" width="6" height="6" rx="1.4" />
    </IconBase>
  );
}

export function DiscIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.2" />
    </IconBase>
  );
}

export function PrevIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7 6v12" />
      <path d="M18 6.5v11L9.5 12 18 6.5Z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function NextIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M17 6v12" />
      <path d="M6 6.5v11L14.5 12 6 6.5Z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function VolumeIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 9.8h3l4-3.3v11l-4-3.3h-3V9.8Z" />
      <path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8" />
    </IconBase>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10.8" cy="10.8" r="6.3" />
      <path d="m15.5 15.5 4 4" />
    </IconBase>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
      <path d="M6.5 7l.8 11.1A1.6 1.6 0 0 0 8.9 19.6h6.2a1.6 1.6 0 0 0 1.6-1.5L17.5 7" />
      <path d="M10.2 10.5v5.5M13.8 10.5v5.5" />
    </IconBase>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m5.5 12.4 4.2 4.2 8.8-9.2" />
    </IconBase>
  );
}

export function CloudIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7.4 18.5h9.3a3.6 3.6 0 0 0 .4-7.2 5.5 5.5 0 0 0-10.5-1.4 4.3 4.3 0 0 0 .8 8.6Z" />
      <path d="M12 11v4.2M10.2 13.2 12 15l1.8-1.8" />
    </IconBase>
  );
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={`${className} uw-spin`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function MinimizeIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M16 3h5v5" />
      <path d="M8 21H3v-5" />
      <path d="M3 16h5" />
      <path d="M21 8v5" />
    </IconBase>
  );
}

export function MiniPlayerIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <rect
        x="11.5"
        y="11"
        width="7.5"
        height="5.5"
        rx="1.2"
        fill="currentColor"
        stroke="none"
      />
    </IconBase>
  );
}

export function GripIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="9" cy="6.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="17.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="17.5" r="1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function PreviousIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7 6v12" />
      <path d="M18 6.5v11L9.5 12 18 6.5Z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function VolumeHighIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 9.8h3l4-3.3v11l-4-3.3h-3V9.8Z" />
      <path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8" />
    </IconBase>
  );
}

export function VolumeMuteIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 9.8h3l4-3.3v11l-4-3.3h-3V9.8Z" />
      <path d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8" />
      <path d="M6 6l12 12" strokeWidth="2" />
    </IconBase>
  );
}

export function RepeatIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m17 2.5 3.5 3.5L17 9.5" />
      <path d="M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5" />
      <path d="m7 21.5-3.5-3.5L7 14.5" />
      <path d="M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5" />
    </IconBase>
  );
}

export function RepeatOneIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m17 2.5 3.5 3.5L17 9.5" />
      <path d="M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5" />
      <path d="m7 21.5-3.5-3.5L7 14.5" />
      <path d="M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5" />
      <path d="m11.2 10.6 1.4-.8v4.8" />
    </IconBase>
  );
}

export function ShuffleIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m18 14 4 4-4 4" />
      <path d="m18 2 4 4-4 4" />
      <path d="M2 18h1.97a4 4 0 0 0 3.3-1.7l5.46-8.6A4 4 0 0 1 16.03 6H22" />
      <path d="M2 6h1.97a4 4 0 0 1 3.6 2.2" />
      <path d="M22 18h-5.97a4 4 0 0 1-3.3-1.8l-.36-.45" />
    </IconBase>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3v12" />
      <path d="m8 11 4 4 4-4" />
      <path d="M4 17h16" />
    </IconBase>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m6 9 6 6 6-6" />
    </IconBase>
  );
}

export function ChevronUpIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="m18 15-6-6-6 6" />
    </IconBase>
  );
}

export function MoreIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function MusicIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </IconBase>
  );
}
