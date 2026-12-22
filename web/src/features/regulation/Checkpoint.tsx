import s from "./regulation.module.css";

const ink = "#5b5bd6",
  teal = "#4cb9ae",
  wall = "var(--wall)",
  roof = "var(--roof)",
  shade = "var(--shade)";

function Tower({ x, y, h, tone = shade }: { x: number; y: number; h: number; tone?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-23 -11L0 -22L45 -7L23 5L0 0Z" fill={ink} opacity=".1" />
      <path d={`M0 0l-23-11v-${h}l23 11Z`} fill={wall} />
      <path d={`M0 0l23-11v-${h}l-23 11Z`} fill={tone} />
      <path d={`M-23 -${h + 11}l23 -11 23 11 -23 11Z`} fill={roof} stroke={shade} />
      {Array.from({ length: Math.floor((h - 4) / 8) }, (_, i) => (i + 1) * 8).map((d) => (
        <path key={d} d={`M-19 -${d + 9}l15 7m8 0l15-7`} stroke={ink} strokeWidth="2.6" opacity=".42" />
      ))}
    </g>
  );
}

function Trees({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {[0, 15, 30].map((dx, i) => (
        <g key={dx} transform={`translate(${dx} ${dx / 2}) scale(${i === 1 ? 1.24 : 0.87})`}>
          <ellipse cx="5" cy="0" rx="10" ry="3" fill={ink} opacity=".13" />
          <path d="M0 -12V0" stroke={ink} strokeWidth="2" />
          <path d="M0 -32C-7 -26 -12 -6 0 -6S7 -26 0 -32Z" fill={teal} />
          <path d="M0 -32C-7 -26 -12 -6 0 -6Z" fill="#b9f1dc" opacity=".7" />
        </g>
      ))}
    </g>
  );
}

function Truck() {
  return (
    <g transform="translate(409 36)">
      <path d="M-6 7L26 -8L97 27L65 44Z" fill="#424391" opacity=".22" />
      <path d="M0 0V-28L26 -41L75 -17V11L49 24Z" fill={shade} />
      <path d="M0 -28L26 -41L75 -17L49 -4Z" fill={roof} />
      <path d="M0 -28L49 -4V24L0 0Z" fill={wall} stroke={shade} />
      <path d="M0 -6L49 18V24L0 0Z" fill={ink} />
      <path d="M50 24V2L76 -11L89 -4L94 10V19L68 33Z" fill={ink} />
      <path d="M50 2L76 -11L89 -4L63 9Z" fill="#a8a6fd" />
      <path d="M68 33V24L63 9L89 -4L94 10V19Z" fill="#4544b8" />
      <path d="M70 21L66 10L88 -1L91 10ZM53 7L61 11L64 20L53 15Z" fill="#292c61" />
      <path d="M71 27L76 24M87 19L92 16" stroke="#ffe0a2" strokeWidth="3" />
      {[8, 19, 45, 61].map((x) => (
        <g key={x} transform={`translate(${x} ${x / 2}) skewY(26)`}>
          <circle r="5.6" fill="#292c61" />
          <circle r="2.4" fill="#bfc6ff" />
        </g>
      ))}
      <path d="M12 -5V-17L20 -13M12 -11L18 -8M24 1V-11L32 -7M24 -5L30 -2" stroke={ink} strokeWidth="2.6" fill="none" />
    </g>
  );
}

const road =
  "M-158 103L-29 39Q-8 28 13 39L175 120Q196 131 217 120L374 42Q395 32 416 42L605 136Q626 147 647 136L840 40Q861 29 882 40L1040 119Q1061 130 1082 119L1218 51";

export function Checkpoint() {
  return (
    <header className={s.banner} data-illustration="gate">
      <h1>Регулирование</h1>
      <div className={s.scenery} aria-hidden="true">
        <svg
          viewBox="308 -26 444 222"
          className={s.checkpoint}
          data-scene="gate"
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
          focusable="false"
        >
          <title>Грузовой пропускной пункт</title>
          <g opacity=".43">
            <path
              d="M-420 14L-96 176L184 36L448 168L702 41L977 178L1261 36L1520 166M-375 157L-130 34L140 169L392 43M721 180L1049 16L1374 178"
              stroke={shade}
              strokeWidth="9"
            />
            <path d="M-184 176L145 12M-205 24L86 170M651 12L993 183M1043 177L1370 14" stroke={shade} strokeWidth="3" />
            <Tower x={151} y={80} h={39} />
            <Tower x={195} y={73} h={55} />
            <Tower x={174} y={99} h={58} tone={teal} />
            <Tower x={705} y={64} h={40} />
            <Tower x={661} y={74} h={49} />
            <Tower x={693} y={93} h={53} tone={ink} />
            <Tower x={1020} y={74} h={43} />
            <Tower x={988} y={90} h={67} />
            <Trees x={101} y={65} />
            <Trees x={744} y={57} />
          </g>
          <defs>
            <linearGradient id="checkpoint-road" x1="-140" x2="1200" y1="0" y2="0" gradientUnits="userSpaceOnUse">
              <stop stopColor="white" stopOpacity="0" />
              <stop offset=".23" stopColor="white" stopOpacity=".46" />
              <stop offset=".39" stopColor="white" />
              <stop offset=".61" stopColor="white" />
              <stop offset=".77" stopColor="white" stopOpacity=".46" />
              <stop offset="1" stopColor="white" stopOpacity="0" />
            </linearGradient>
            <mask id="checkpoint-fade" maskUnits="userSpaceOnUse" x="-150" y="-25" width="1360" height="220">
              <rect x="-150" y="-25" width="1360" height="220" fill="url(#checkpoint-road)" />
            </mask>
          </defs>
          <g mask="url(#checkpoint-fade)">
            <path d={road} stroke={shade} strokeWidth="45" transform="translate(0 6)" opacity=".55" />
            <path d={road} stroke="var(--road)" strokeWidth="44" />
            <path d={road} stroke={roof} strokeWidth="2.6" strokeDasharray="12 10" />
            <path d="M421 29L608 122M419 60L595 148" stroke={roof} strokeWidth="1.6" />
          </g>
          <Trees x={325} y={115} />
          <path d="M353 139L418 107L506 150L443 181Z" fill={shade} opacity=".42" />
          <Tower x={393} y={144} h={32} />
          <Tower x={428} y={158} h={52} />
          <Truck />
          <path d="M575 91V46" stroke={ink} strokeWidth="5" />
          <circle cx="575" cy="39" r="20" stroke={roof} strokeWidth="4" fill="#e96760" />
          <path d="M565 39H585" stroke="white" strokeWidth="6" />
          <path d="M504 113L562 84V63L504 92Z" fill={ink} opacity=".15" />
          <path d="M502 111V90L563 60V83" stroke={ink} strokeWidth="8" />
          <path d="M503 90L562 60" stroke="white" strokeWidth="9" />
          <path d="M503 90L562 60" stroke="#ed9f4d" strokeWidth="9" strokeDasharray="7 10" strokeLinecap="butt" />
          <path d="M444 119L480 101L512 117L477 136Z" fill={shade} />
          <path d="M449 83L477 97V131L449 117Z" fill={wall} />
          <path d="M477 97L499 86V120L477 131Z" fill={shade} />
          <path d="M453 92L473 102V114L453 104ZM481 102L495 95V107L481 114Z" fill="#393c92" />
          <path d="M445 77L471 64L503 80V87L477 100L445 84Z" fill={ink} />
          <path d="M445 77L471 64L503 80L477 93Z" fill={roof} stroke={shade} />
          <Trees x={521} y={149} />
          <Trees x={797} y={108} />
          <g opacity=".64">
            <Tower x={885} y={139} h={56} />
            <Tower x={928} y={132} h={34} tone={teal} />
            <Tower x={908} y={155} h={64} />
          </g>
        </svg>
      </div>
    </header>
  );
}
