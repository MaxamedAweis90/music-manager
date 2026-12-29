import type { SVGProps } from 'react';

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
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="38" height="38" rx="12" fill="#d98a2b" />
      <path
        d="M7.5 21.5h4.3c1.8-6.6 3.6-6.6 5.4 0s3.6 6.6 5.4 0 3.6-6.2 5.3-1.7"
        fill="none"
        stroke="#0a3834"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="30.5" cy="12" r="2.2" fill="#0a3834" />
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

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={`${className} uw-spin`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
