const STARS: Array<[number, number, number, number]> = [
  [84, 92, 1.2, 0.55],
  [162, 214, 0.8, 0.35],
  [238, 64, 1, 0.45],
  [322, 146, 1.4, 0.65],
  [408, 88, 0.7, 0.35],
  [520, 190, 1.1, 0.5],
  [604, 52, 0.8, 0.4],
  [702, 128, 1.3, 0.55],
  [788, 232, 0.7, 0.3],
  [884, 76, 1, 0.5],
  [968, 168, 1.2, 0.5],
  [1084, 62, 0.8, 0.35],
  [1172, 142, 1.4, 0.6],
  [1268, 86, 0.9, 0.4],
  [1364, 196, 1.1, 0.45],
  [116, 392, 0.9, 0.4],
  [204, 528, 1.2, 0.45],
  [92, 656, 0.8, 0.3],
  [286, 742, 1, 0.4],
  [438, 614, 0.7, 0.3],
  [560, 794, 1.2, 0.45],
  [748, 674, 0.8, 0.35],
  [902, 812, 1.1, 0.45],
  [1048, 622, 0.9, 0.35],
  [1192, 764, 1.3, 0.5],
  [1338, 624, 0.8, 0.35],
  [1424, 782, 1, 0.4],
  [654, 386, 0.7, 0.3],
  [1012, 338, 1, 0.4],
  [1254, 452, 0.8, 0.3],
  [372, 332, 0.8, 0.3],
  [1492, 448, 1, 0.35],
];

export function CosmicBackdrop({ dense = false }: { dense?: boolean }) {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-void"
      aria-hidden="true"
    >
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_12%_-10%,rgba(217,30,69,0.36),transparent_55%),radial-gradient(90%_80%_at_92%_18%,rgba(255,92,130,0.18),transparent_58%),radial-gradient(100%_90%_at_50%_115%,rgba(124,11,36,0.45),transparent_60%)]" />

      <div className="uw-drift absolute -left-40 top-[-12rem] h-[38rem] w-[38rem] rounded-full bg-[radial-gradient(circle,rgba(255,61,105,0.32),transparent_68%)] blur-3xl" />
      <div
        className="uw-drift absolute right-[-14rem] top-[18%] h-[34rem] w-[34rem] rounded-full bg-[radial-gradient(circle,rgba(255,181,110,0.16),transparent_66%)] blur-3xl"
        style={{ animationDelay: '-7s', animationDuration: '24s' }}
      />
      <div
        className="uw-drift absolute bottom-[-16rem] left-[24%] h-[40rem] w-[40rem] rounded-full bg-[radial-gradient(circle,rgba(156,15,45,0.4),transparent_68%)] blur-3xl"
        style={{ animationDelay: '-12s', animationDuration: '28s' }}
      />

      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="uwRibbonA" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff5c82" stopOpacity="0.62" />
            <stop offset="0.45" stopColor="#d91e45" stopOpacity="0.3" />
            <stop offset="1" stopColor="#9c0f2d" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="uwRibbonB" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffb56e" stopOpacity="0.34" />
            <stop offset="0.5" stopColor="#ff5c82" stopOpacity="0.18" />
            <stop offset="1" stopColor="#7c0b24" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="uwRibbonC" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#3d0a1a" stopOpacity="0.85" />
            <stop offset="1" stopColor="#14040a" stopOpacity="0.2" />
          </linearGradient>
          <linearGradient id="uwRim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffb56e" stopOpacity="0.75" />
            <stop offset="0.5" stopColor="#ff5c82" stopOpacity="0.35" />
            <stop offset="1" stopColor="#ff5c82" stopOpacity="0" />
          </linearGradient>
          <filter id="uwSoften" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="18" />
          </filter>
        </defs>

        <g opacity={dense ? 0.95 : 0.8}>
          <path
            d="M-140 610C180 380 402 724 704 512C990 312 1192 462 1580 132L1580 470C1220 700 1004 560 748 730C438 936 196 610 -140 840Z"
            fill="url(#uwRibbonA)"
          />
          <path
            d="M-160 520C170 250 430 610 740 402C1030 208 1240 372 1590 66L1590 196C1248 448 1040 330 770 520C468 730 208 400 -160 682Z"
            fill="url(#uwRibbonB)"
          />
          <path
            d="M-120 760C260 604 520 884 880 628C1170 420 1350 520 1580 322L1580 940L-120 940Z"
            fill="url(#uwRibbonC)"
          />
          <path
            d="M-160 520C170 250 430 610 740 402C1030 208 1240 372 1590 66"
            fill="none"
            stroke="url(#uwRim)"
            strokeWidth="1.6"
            filter="url(#uwSoften)"
          />
          <path
            d="M-140 610C180 380 402 724 704 512C990 312 1192 462 1580 132"
            fill="none"
            stroke="url(#uwRim)"
            strokeWidth="1"
            opacity="0.7"
          />
        </g>

        <g fill="#ffe9ee">
          {STARS.map(([cx, cy, r, opacity]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} opacity={opacity} />
          ))}
        </g>
      </svg>

      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(7,2,5,0.12),rgba(7,2,5,0.52))]" />
    </div>
  );
}
