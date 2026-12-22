import {
  CalendarDays,
  CheckCheck,
  Cone,
  Crosshair,
  Database,
  Filter,
  FolderSearch,
  KeyRound,
  MapPin,
  RadioTower,
  ScrollText,
  Search,
  SlidersHorizontal,
  Webhook,
  Workflow,
} from "lucide-react";
import s from "./ui.module.css";

const subjects = {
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
export type SceneKind =
  | keyof typeof subjects
  | "districts"
  | "gate"
  | "depots"
  | "works"
  | "metrics"
  | "bridge"
  | "server"
  | "api"
  | "junction";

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

function City({ kind }: { kind: SceneKind }) {
  switch (kind) {
    case "api":
      return (
        <>
          <path d="M22 100L150 39 278 100 149 159Z" fill={paper} />
          <path d="M85 107 49 90 76 77M197 122 248 97 202 75" stroke={mint} strokeWidth="5" fill="none" />
          <path d="M77 106 86 110 205 52 196 48Z" fill={edge} />
          <path d="M77 106V60L167 14 178 19V107L86 151 77 146Z" fill={sky} />
          <path d="M86 64L178 19V107L86 151Z" fill={violet} />
          <path
            d="M114 85 101 102 114 106M148 68 161 72 148 89M138 65 124 110"
            stroke="white"
            fill="none"
            strokeWidth="6"
          />
          <circle cx="49" cy="90" r="8" fill={gold} />
          <circle cx="248" cy="97" r="8" fill={mint} />
          <path d="M196 100l20 10v22l-20-10Z" fill={sky} />
          <path d="M216 110l20-10v22l-20 10Z" fill={violet} />
          <path d="M196 100l20-10 20 10-20 10Z" fill={light} stroke={edge} />
        </>
      );
    case "server":
      return (
        <>
          <path
            d="M20 95L90 63 187 112 246 83 283 102M24 111L91 79 183 126 222 108"
            stroke={sky}
            fill="none"
            strokeWidth="3"
          />
          <path d="M41 84L89 60 167 99 118 123Z" fill={edge} />
          {[0, 1, 2].map((n) => (
            <g key={n} transform={`translate(52 ${82 - n * 21})`}>
              <path d="M0 0L42 -21 107 11 65 32Z" fill={paper} stroke={edge} />
              <path d="M0 0L65 32V48L0 16Z" fill={violet} />
              <path d="M65 32L107 11V27L65 48Z" fill={sky} />
              <path d="M10 13l26 13" stroke="white" strokeWidth="4" />
              <circle cx={54} cy={35} r="3" fill={n === 1 ? gold : mint} />
            </g>
          ))}
          <path d="M167 102l30 -15 44 21 -30 16Z" fill={edge} />
          <path d="M168 104V46L253 19V79Z" fill={violet} />
          <path d="M174 96V51L247 28V74Z" fill={light} />
          <path d="M179 74l15 -5 7 -14 11 23 8 -17 20 -7" stroke={mint} strokeWidth="5" fill="none" />
        </>
      );
    case "metrics":
      return (
        <>
          <path d="M28 103L159 38 269 91 135 151Z" fill={paper} />
          {[27, 46, 62].map((h, i) => (
            <Block key={h} x={112 + i * 46} y={128 - i * 18} w={21} h={h} tone={[sky, mint, violet][i]} />
          ))}
          <path d="M63 74L115 46 145 47 177 14M164 14H177V27" stroke={gold} strokeWidth="6" fill="none" />
        </>
      );
    case "bridge":
      return (
        <>
          <path d="M38 115L184 44 260 76 112 150Z" fill={mint} />
          <path d="M26 81l230 27 19 -17 -230 -27Z" fill={violet} />
          <path d="M42 74l214 25" stroke="white" strokeDasharray="6 6" strokeWidth="2" />
          {[95, 201].map((x) => (
            <g key={x} transform={`translate(${x} ${x / 9 + 69})`}>
              <path d="M-42 -5L0 -62 43 4M-23 -2L0 -62 24 2" fill="none" stroke={sky} strokeWidth="2.5" />
              <path d="M0 -64V4" stroke={violet} strokeWidth="6" />
            </g>
          ))}
          <path d="M32 113l37 -18 50 25 -37 18Z" fill={paper} />
          <Grove x={60} y={115} />
          <Grove x={82} y={125} />
        </>
      );
    case "gate":
      return (
        <g>
          <path d="M12 73L135 12 288 88 165 150Z" fill={paper} />
          <path d="M35 62L107 26 260 102 188 138Z" fill={sky} />
          <path d="M45 57L198 133M97 31L250 107" stroke="white" strokeWidth="2" />
          <path d="M72 44L213 114" stroke="white" strokeWidth="3" strokeDasharray="9 10" />
          <path d="M190 70l12 -6v-24l-12 6z" fill={violet} />
          <path d="M184 67l6 3V46l-6 -3z" fill={sky} />
          <path d="M111 78L194 36V46L111 88Z" fill={light} stroke={edge} strokeWidth="1.5" />
          <path d="M120 74l9 -5v10l-9 5ZM142 63l9 -5v10l-9 5ZM164 52l9 -5v10l-9 5ZM186 41l8 -4v9l-8 4Z" fill={gold} />
          <path d="M100 104l12 6 13 -7V77l-13 -6 -12 6Z" fill={violet} />
          <path d="M112 110l-12 -6V77l12 6Z" fill={sky} />
          <circle cx="118" cy="86" r="3" fill="white" />
          <g stroke={edge} strokeWidth="1.3">
            <path d="M37 67l31 15v39l-31 -15Z" fill={light} />
            <path d="M68 82l28 -14v39l-28 14Z" fill={sky} />
            <path d="M33 59l35 17 33 -16v9L68 85 33 68Z" fill={violet} />
            <path d="M33 59l33 -16 35 17 -33 16Z" fill={paper} />
          </g>
          <path d="M42 78l20 10v12L42 90ZM73 88l17 -9v12l-17 9Z" fill="#4849ac" />
          <path d="M240 89V53" stroke={violet} strokeWidth="5" />
          <circle cx="240" cy="38" r="21" fill={light} stroke={violet} strokeWidth="5" />
          <path d="M230 38h20" stroke={gold} strokeWidth="7" />
          <Grove x={145} y={128} />
          <Grove x={161} y={136} />
        </g>
      );
    case "works":
      return (
        <>
          <path d="M24 112L192 36 263 68 96 146Z" fill={sky} />
          <path d="M60 129L225 52" stroke="white" strokeWidth="3" strokeDasharray="12 10" />
          <path d="M87 100V66L181 111V141" fill="none" stroke={violet} strokeWidth="6" />
          <path d="M77 72V51L193 107V128Z" fill={light} stroke={edge} />
          {[90, 118, 146, 174].map((x) => (
            <path key={x} d={`M${x} ${x * 0.48 + 17}l8 17`} stroke={gold} strokeWidth="10" />
          ))}
          <path d="M191 13l-35 62h70Z" fill={gold} stroke={light} strokeWidth="4" />
          <path d="M191 37V52M191 62v1" stroke="white" strokeWidth="6" />
        </>
      );
    case "depots":
      return (
        <>
          <path d="M26 97L151 38 270 94 149 151Z" fill={paper} />
          <path d="M54 55L116 23 215 68 151 100Z" fill={light} stroke={sky} strokeWidth={2} />
          <path d="M54 55V95L151 140V100Z" fill={sky} />
          <path d="M151 100L215 68V108L151 140Z" fill={violet} />
          {[0, 1, 2].map((n) => (
            <g key={n} transform={`translate(${64 + n * 29} ${100 + n * 13.4})`}>
              <path d="M0 0V-25L17 -17V8Z" fill={light} />
              <path d="M14 -44l39 -20" stroke={edge} strokeWidth="7" />
            </g>
          ))}
          <Block x={211} y={128} w={15} h={13} tone={mint} />
          <Block x={242} y={112} w={13} h={14} tone={gold} />
        </>
      );
    case "junction":
      return (
        <g>
          <path d="M10 87L143 20 285 91 152 158Z" fill={edge} />
          <path d="M10 82L143 15 285 86 152 153Z" fill={paper} />
          <path d="M52 61L194 132M111 132L244 65" fill="none" stroke={sky} strokeWidth="17" strokeLinecap="butt" />
          <path
            d="M63 67L144 107Q152 111 160 107L231 71"
            fill="none"
            stroke={violet}
            strokeWidth="5"
            strokeDasharray="5 8"
          />
          <path
            d="M152 111L116 129M152 111L183 126"
            fill="none"
            stroke="white"
            strokeWidth="2.5"
            strokeDasharray="6 6"
          />
          <circle cx="64" cy="67" r="7" stroke={violet} strokeWidth="4" fill="white" />
          <Block x={125} y={74} h={34} w={21} tone={mint} />
          <Grove x={158} y={81} />
          <Grove x={173} y={73} />
          <ellipse cx="227" cy="73" rx="14" ry="6" fill={violet} opacity=".45" />
          <MapPin x={194} y={7} width={66} height={66} fill={violet} stroke="white" strokeWidth={1.5} />
        </g>
      );
    case "districts":
      return (
        <>
          <path d="M23 92L155 26 278 89 146 154Z" fill={paper} />
          <path d="M52 103L187 39M111 134L242 70" stroke={light} strokeWidth={6} />
          <Block x={147} y={90} w={28} h={53} />
          <Block x={203} y={106} w={24} h={38} tone={mint} />
          <Block x={93} y={104} w={24} h={40} />
          <Block x={147} y={135} w={30} h={75} tone={violet} />
          <Grove x={58} y={101} />
          <Grove x={73} y={112} />
          <Grove x={223} y={100} />
        </>
      );
    default:
      return <Vignette kind={kind} />;
  }
}
function Vignette({ kind }: { kind: keyof typeof subjects }) {
  const Icon = subjects[kind];
  const glyph = (x: number, y: number, n: number, tone = violet) => (
    <Icon x={x} y={y} width={n} height={n} strokeWidth={1.6} color={tone} />
  );
  switch (kind) {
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
          <path d="M82 34L142 10 203 34Q219 99 142 145Q66 99 82 34Z" fill={paper} stroke={edge} strokeWidth="3" />
          {glyph(101, 32, 89)}
          <circle cx="203" cy="110" r="13" fill={mint} />
        </>
      );
    case "hooks":
      return (
        <>
          <path d="M67 124L149 13 232 124Z" fill={paper} />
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
      viewBox="0 0 300 160"
      aria-hidden="true"
      focusable="false"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>Городская логистика</title>
      <City kind={kind} />
    </svg>
  );
}
