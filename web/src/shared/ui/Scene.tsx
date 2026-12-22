import { BellRing, CalendarDays, CheckCheck, Database, KeyRound, MapPin, Search, Workflow } from "lucide-react";
import s from "./ui.module.css";

const symbols = {
  alerts: BellRing,
  selection: MapPin,
  rules: CheckCheck,
  plan: CalendarDays,
  search: Search,
  sources: Database,
  access: KeyRound,
  scenarios: Workflow,
};
export type SceneKind =
  | keyof typeof symbols
  | "districts"
  | "gate"
  | "depots"
  | "works"
  | "metrics"
  | "bridge"
  | "server"
  | "junction";
const sky = "#91a2ed",
  violet = "#655ede",
  mint = "#53bdb7",
  gold = "#e8aa57",
  light = "var(--panel)",
  edge = "var(--scene-edge)";
function Block({ x, y, h, w = 21, tone = sky }: { x: number; y: number; h: number; w?: number; tone?: string }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={edge} strokeWidth=".7">
      <path d={`M0 0l${-w} ${-w / 2}v${-h}l${w} ${w / 2}z`} fill={light} />
      <path d={`M0 0l${w} ${-w / 2}v${-h}l${-w} ${w / 2}z`} fill={tone} />
      <path d={`M0 ${-h}l${-w} ${-w / 2} ${w} ${-w / 2} ${w} ${w / 2}z`} fill="var(--scene-sky)" />
      {Array.from({ length: Math.max(0, Math.floor((h - 3) / 7)) }, (_, j) => (j + 1) * 7).map((d) => (
        <path key={d} d={`M${3 - w} ${-d - w / 2 + 1.5}l${w - 6} ${(w - 6) / 2}`} stroke={tone} strokeWidth="2" />
      ))}
    </g>
  );
}
function Grove({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M0 -12V0" stroke={violet} strokeWidth="2" />
      <path d="M-5 -9Q0 -32 5 -9Q5 -3 0 -3T-5 -9" fill={mint} />
    </g>
  );
}
function Platform() {
  return (
    <>
      <path d="M44 91l106 51 106 -51v7l-106 51L44 98Z" fill={sky} />
      <path d="M44 91l106 -51 106 51 -106 51Z" fill="var(--scene-sky)" stroke={edge} />
      <path d="M60 99L166 48M73 105L179 54M122 128L228 77M135 135L241 84" stroke={light} strokeWidth="5" />
    </>
  );
}
export function Scene({ kind }: { kind: SceneKind }) {
  const SymbolIcon = kind in symbols ? symbols[kind as keyof typeof symbols] : null;
  return (
    <svg
      className={s.scene}
      viewBox="0 0 300 160"
      aria-hidden="true"
      focusable="false"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>Городская логистика</title>
      <path d="M4 99L67 67 96 81M202 101l30 15 63 -31" stroke={sky} strokeDasharray="4 5" fill="none" strokeWidth="2" />
      <circle cx="7" cy="97" r="3" fill={mint} />
      <circle cx="292" cy="87" r="3" fill={gold} />
      <Platform />
      {kind === "bridge" ? (
        <>
          <path d="M72 105l50 23 106 -51 -50 -23z" fill="#77cbd2" />
          <path d="M53 88l184 20 9 -14 -183 -20Z" fill={violet} />
          <path d="M74 81l152 18" stroke="white" strokeDasharray="6 6" strokeWidth="2" />
          {[98, 193].map((x) => (
            <g key={x} transform={`translate(${x} ${x / 9 + 67})`}>
              <path d="M-37 -5L0 -53 38 3M-21 -2L0 -53 21 2" fill="none" stroke={sky} strokeWidth="2" />
              <path d="M0 -54V3" stroke={violet} strokeWidth="6" />
            </g>
          ))}
        </>
      ) : kind === "gate" || kind === "works" ? (
        <>
          <path d="M75 77l115 55 42 -20L117 57Z" fill={sky} />
          <path d="M98 68L208 121" stroke="white" strokeWidth="2" strokeDasharray="8 7" />
          <Block x={103} y={109} w={17} h={34} tone={violet} />
          <path d="M122 105V76l64 -32v29" fill="none" stroke={violet} strokeWidth="5" />
          <path d="M124 76l60 -30" stroke={gold} strokeWidth="7" strokeDasharray="7 7" />
          {kind === "gate" ? (
            <g>
              <circle cx="191" cy="37" r="17" fill={light} stroke={violet} strokeWidth="4" />
              <path d="M182 37h18" stroke={gold} strokeWidth="5" />
            </g>
          ) : (
            <path d="M187 53l17 -32 17 32Z" fill={gold} stroke={light} strokeWidth="2" />
          )}
        </>
      ) : kind === "metrics" || kind === "server" ? (
        <>
          {[29, 51, 78].map((h, i) => (
            <Block
              key={h}
              x={113 + i * 39}
              y={118 - i * 17}
              w={19}
              h={kind === "server" ? 52 : h}
              tone={[sky, mint, violet][i]}
            />
          ))}
        </>
      ) : kind === "junction" || kind === "scenarios" ? (
        <>
          <path d="M64 82L171 134M112 123L220 71M112 59l107 52" stroke={sky} strokeWidth="14" />
          <path d="M75 87L132 115 189 86 165 73" fill="none" stroke={violet} strokeWidth="4" strokeDasharray="4 6" />
          <Block x={113} y={85} h={28} w={15} tone={mint} />
          <MapPin x={144} y={31} width={43} height={43} fill={violet} stroke="white" strokeWidth={1.3} />
        </>
      ) : (
        <>
          <Block x={155} y={82} w={26} h={kind === "districts" ? 52 : 25} tone={sky} />
          <Block x={196} y={104} w={21} h={kind === "depots" ? 22 : 36} tone={mint} />
          <Block x={108} y={104} w={23} h={kind === "districts" ? 40 : 24} tone={sky} />
          <Block x={151} y={124} w={27} h={kind === "districts" ? 71 : kind === "depots" ? 20 : 31} tone={violet} />
          {kind === "depots" && (
            <>
              <Block x={182} y={122} w={9} h={11} tone={gold} />
              <Block x={206} y={112} w={9} h={11} tone={violet} />
            </>
          )}
          {kind === "alerts" && (
            <g stroke={violet} strokeWidth="3" fill="none">
              <path d="M149 72V40M133 26Q119 40 133 54M165 26Q179 40 165 54M124 18Q102 40 124 62M174 18Q196 40 174 62" />
              <circle cx="149" cy="40" r="6" fill={gold} />
            </g>
          )}
        </>
      )}
      <Grove x={79} y={101} />
      <Grove x={211} y={106} />
      <Grove x={220} y={100} />
      {SymbolIcon && kind !== "alerts" && kind !== "scenarios" && (
        <g>
          <circle cx="145" cy="44" r="28" fill={violet} stroke="var(--panel)" strokeWidth="3" />
          <SymbolIcon x={130} y={29} width="30" height="30" color="white" strokeWidth={1.65} />
        </g>
      )}
    </svg>
  );
}
