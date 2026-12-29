export function SignalOrb({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 480 480"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="uwOrbCore" cx="38%" cy="32%" r="72%">
          <stop offset="0" stopColor="#ff8eab" />
          <stop offset="0.38" stopColor="#e0244c" />
          <stop offset="0.78" stopColor="#5c0a1d" />
          <stop offset="1" stopColor="#1a050c" />
        </radialGradient>
        <radialGradient id="uwOrbHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ff5c82" stopOpacity="0.55" />
          <stop offset="0.55" stopColor="#d91e45" stopOpacity="0.18" />
          <stop offset="1" stopColor="#d91e45" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="uwOrbStroke" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffb56e" />
          <stop offset="0.52" stopColor="#ff5c82" />
          <stop offset="1" stopColor="#8d1030" stopOpacity="0.2" />
        </linearGradient>
      </defs>

      <circle cx="240" cy="240" r="222" fill="url(#uwOrbHalo)" />

      <g fill="none" stroke="#ffe9ee">
        <circle cx="240" cy="240" r="88" strokeOpacity="0.16" />
        <circle cx="240" cy="240" r="132" strokeOpacity="0.12" />
        <circle cx="240" cy="240" r="176" strokeOpacity="0.09" />
        <circle cx="240" cy="240" r="218" strokeOpacity="0.06" />
      </g>

      <g className="uw-orbit" fill="none" strokeLinecap="round">
        <path
          d="M52 240a188 188 0 0 1 330-122"
          stroke="url(#uwOrbStroke)"
          strokeWidth="2"
        />
        <path
          d="M428 240a188 188 0 0 1-142 182"
          stroke="#ffb56e"
          strokeOpacity="0.5"
          strokeWidth="1.4"
          strokeDasharray="4 10"
        />
        <circle cx="52" cy="240" r="4" fill="#ffb56e" stroke="none" />
        <circle cx="286" cy="58" r="3" fill="#ff5c82" stroke="none" />
      </g>

      <g className="uw-pulse-soft">
        <circle cx="240" cy="240" r="60" fill="url(#uwOrbCore)" />
        <circle
          cx="240"
          cy="240"
          r="60"
          fill="none"
          stroke="#ffd3de"
          strokeOpacity="0.35"
          strokeWidth="1.2"
        />
        <circle cx="240" cy="240" r="34" fill="none" stroke="#fff3f5" strokeOpacity="0.25" />
      </g>

      <path
        d="M150 240h34c10-38 20-38 30 0s20 38 30 0 20-36 30-10 18 18 26 0 16-18 24-10 14 16 26 10"
        fill="none"
        stroke="#fff3f5"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <g fill="#fff3f5">
        <circle cx="112" cy="112" r="2" opacity="0.75" />
        <circle cx="388" cy="132" r="1.5" opacity="0.55" />
        <circle cx="348" cy="378" r="2.2" opacity="0.6" />
        <circle cx="128" cy="358" r="1.4" opacity="0.5" />
        <circle cx="312" cy="86" r="1.2" opacity="0.45" />
      </g>
    </svg>
  );
}
