import {
  BookOpenText,
  CalendarDays,
  CheckCheck,
  Cone,
  Crosshair,
  Database,
  Filter,
  FolderSearch,
  KeyRound,
  MailCheck,
  Map as MapIcon,
  MapPin,
  RadioTower,
  ScrollText,
  Search,
  SlidersHorizontal,
  UserRoundSearch,
  Warehouse,
  Webhook,
  Workflow,
} from "lucide-react";
import s from "./ui.module.css";

const subjects = {
  roster: UserRoundSearch,
  vacant: Warehouse,
  handbook: BookOpenText,
  atlas: MapIcon,
  replies: MailCheck,
  alerts: RadioTower,
  selection: MapPin,
  rules: CheckCheck,
  plan: CalendarDays,
  search: Search,
  sources: Database,
  access: KeyRound,
  scenarios: Workflow,
  audit: ScrollText,
  hooks: Webhook,
  filtered: Filter,
  missing: Crosshair,
  directory: FolderSearch,
  detour: Cone,
  comparison: SlidersHorizontal,
};
export type SceneKind = keyof typeof subjects;
export { Panorama, type PanoramaKind } from "./Panorama";

const sky = "#91a2ed",
  violet = "#655ede",
  mint = "#53bdb7",
  gold = "#e8aa57",
  light = "var(--panel)",
  edge = "var(--scene-edge)",
  paper = "var(--scene-sky)";
function Block({ x, y, h, w = 21, tone = sky }: { x: number; y: number; h: number; w?: number; tone?: string }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={edge} strokeWidth=".7">
      <path d={`M0 0l${-w} ${-w / 2}v${-h}l${w} ${w / 2}z`} fill={light} />
      <path d={`M0 0l${w} ${-w / 2}v${-h}l${-w} ${w / 2}z`} fill={tone} />
      <path d={`M0 ${-h}l${-w} ${-w / 2} ${w} ${-w / 2} ${w} ${w / 2}z`} fill={paper} />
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

function Vignette({ kind }: { kind: keyof typeof subjects }) {
  const Icon = subjects[kind];
  const glyph = (x: number, y: number, n: number, tone = violet) => (
    <Icon x={x} y={y} width={n} height={n} strokeWidth={1.6} color={tone} />
  );
  switch (kind) {
    case "roster":
      return (
        <>
          <rect x="41" y="40" width="216" height="88" rx="16" fill={paper} />
          <path d="M65 64h21M65 80h14M209 64h26" stroke={mint} strokeWidth="5" />
          {glyph(91, 13, 121)}
        </>
      );
    case "vacant":
      return (
        <>
          <path d="M14 117L110 70L278 109L184 155Z" fill={paper} />
          {glyph(68, 6, 127)}
          <Block x={219} y={127} w={21} h={20} tone={gold} />
          <Grove x={44} y={117} />
        </>
      );
    case "handbook":
      return (
        <>
          <path d="M37 106L146 55L261 109L150 154Z" fill={paper} />
          {glyph(82, 5, 134)}
          <path d="M174 31V77L187 67L199 77V29Z" fill={mint} />
        </>
      );
    case "atlas":
      return (
        <>
          <ellipse cx="149" cy="126" rx="101" ry="20" fill={paper} />
          {glyph(81, 11, 132)}
          <MapPin x={185} y={9} width={62} height={62} color={mint} fill={light} />
        </>
      );
    case "replies":
      return (
        <>
          <path d="M40 77L146 15L262 82L150 147Z" fill={paper} />
          <path d="M3 73h56M24 96h47" stroke={sky} strokeWidth="7" />
          {glyph(91, 13, 118)}
        </>
      );
    case "alerts":
      return (
        <>
          <ellipse cx="149" cy="114" rx="100" ry="33" fill={paper} />
          <ellipse cx="149" cy="114" rx="66" ry="19" stroke={mint} strokeWidth="2.5" fill="none" />
          <Block x={75} y={114} w={17} h={25} />
          <Block x={219} y={124} w={19} h={38} tone={mint} />
          {glyph(87, 3, 121)}
          <circle cx="147.5" cy="43.3" r="4" fill={gold} />
        </>
      );
    case "selection":
      return (
        <>
          <path d="M37 67L111 90 181 62 260 85V134L184 113 114 142 37 118Z" fill={paper} stroke={sky} strokeWidth="2" />
          <path d="M111 90L181 62 184 113 114 142Z" fill={sky} />
          <path d="M70 97l43 15 71 -26 46 15" fill="none" stroke={light} strokeWidth="5" strokeDasharray="5 7" />
          <MapPin x={101} y={7} width={92} height={92} stroke={light} fill={violet} strokeWidth={1.4} />
        </>
      );
    case "rules":
      return (
        <>
          {[0, 1, 2].map((n) => (
            <g key={n} transform={`translate(${58 + n * 16} ${77 - n * 32})`}>
              <rect width="146" height="46" rx="9" fill={light} stroke={sky} strokeWidth="2" />
              <circle cx={22} cy={23} r="9" fill={[gold, sky, mint][n]} />
              <path d="M45 18h66M45 29h32" stroke={edge} strokeWidth="5" />
            </g>
          ))}
          {glyph(153, 63, 92)}
        </>
      );
    case "audit":
      return (
        <>
          <path d="M33 112L137 72 256 106 151 148Z" fill={paper} />
          {glyph(76, 4, 126)}
          <circle cx="198" cy="97" r="23" stroke={gold} strokeWidth="6" fill={light} />
          <path d="M215 115l18 18" stroke={gold} strokeWidth="9" />
        </>
      );
    case "plan":
      return (
        <>
          <rect x="83" y="34" width="124" height="102" rx="10" transform="rotate(-9 142 80)" fill={paper} />
          {glyph(81, 2, 132)}
          <circle cx="202" cy="107" r="30" fill={mint} stroke={light} strokeWidth="4" />
          <path d="M202 89v20l12 6" fill="none" stroke="white" strokeWidth="5" />
        </>
      );
    case "search":
      return (
        <>
          <path d="M49 101l106 -50 111 50 -116 51Z" fill={paper} />
          <Block x={88} y={111} w={21} h={36} />
          <Block x={153} y={140} w={15} h={14} tone={mint} />
          {glyph(105, 0, 131)}
        </>
      );
    case "missing":
      return (
        <>
          <path
            d="M26 97L74 74 103 89M182 107L260 68"
            stroke={mint}
            fill="none"
            strokeWidth="4"
            strokeDasharray="6 7"
          />
          <circle cx="149" cy="75" r="52" fill={paper} />
          {glyph(86, 12, 126)}
          <path d="M143 70l12 12m0 -12l-12 12" stroke={gold} strokeWidth="5" />
        </>
      );
    case "sources":
      return (
        <>
          <path d="M64 116H248M65 72v13h158V72" stroke={sky} fill="none" strokeWidth="4" />
          {glyph(33, 13, 64, mint)}
          {glyph(191, 13, 64, gold)}
          <Database x={100} y={39} width={98} height={98} color={violet} fill={light} strokeWidth={1.65} />
        </>
      );
    case "directory":
      return (
        <>
          <path d="M47 120L132 75 250 112 176 149Z" fill={paper} />
          {glyph(73, 5, 142)}
        </>
      );
    case "access":
      return (
        <>
          <path d="M85 34L150 9 215 34V51Q215 110 150 148Q85 110 85 51Z" fill={paper} stroke={edge} strokeWidth="3" />
          <path d="M98 45L150 25 202 45" stroke={mint} strokeWidth="5" fill="none" />
          {glyph(111, 39, 78)}
        </>
      );
    case "hooks":
      return (
        <>
          <path d="M10 80H40L56 64H80M220 93H243L259 77H290" stroke={edge} strokeWidth="4" fill="none" />
          <path d="M27 72L36 80L27 88M265 69L274 77L265 85" stroke={mint} strokeWidth="5" fill="none" />
          {glyph(76, 4, 146)}
        </>
      );
    case "scenarios":
      return (
        <>
          <path
            d="M152 14Q210 7 231 75M59 66Q77 142 134 132"
            stroke={sky}
            strokeDasharray="5 8"
            strokeWidth="3.5"
            fill="none"
          />
          {glyph(83, 8, 133)}
          <Block x={119} y={54} w={11} h={13} tone={mint} />
          <Block x={181} y={116} w={11} h={13} tone={gold} />
        </>
      );
    case "filtered":
      return (
        <>
          {[23, 54, 85].map((y, i) => (
            <path
              key={y}
              d={`M54 ${y}h${174 - i * 19}`}
              stroke={[mint, sky, gold][i]}
              strokeWidth="11"
              strokeDasharray="12 15"
            />
          ))}
          <Filter x={84} y={19} width={128} height={128} color={violet} fill={light} strokeWidth={1.6} />
        </>
      );
    case "detour":
      return (
        <>
          <path d="M54 129L109 64 148 110 226 27" stroke={sky} fill="none" strokeWidth="19" />
          <path d="M54 129L109 64 148 110 226 27" stroke="white" strokeDasharray="5 9" strokeWidth="3" fill="none" />
          {glyph(143, 37, 97, gold)}
        </>
      );
    case "comparison":
      return (
        <>
          <path d="M16 99L90 63 152 94 222 62 285 92 214 128 151 98 84 134Z" fill={paper} />
          <Block x={83} y={113} w={29} h={39} />
          <Block x={217} y={113} w={29} h={59} tone={mint} />
          <path
            d="M119 62H178M165 51l14 11 -14 11M178 93H119M132 82l-14 11 14 11"
            stroke={violet}
            strokeWidth="5"
            fill="none"
          />
        </>
      );
  }
}
export function Scene({ kind }: { kind: SceneKind }) {
  return (
    <svg
      className={s.scene}
      data-scene={kind}
      viewBox="-8 -8 316 176"
      aria-hidden="true"
      focusable="false"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>Городская логистика</title>
      <Vignette kind={kind} />
    </svg>
  );
}
