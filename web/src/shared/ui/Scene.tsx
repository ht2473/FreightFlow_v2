import {
  BellPlus,
  BookMarked,
  BookOpenText,
  Braces,
  Building2,
  CalendarDays,
  ChartBarIncreasing,
  ChartSpline,
  CheckCheck,
  CircleMinus,
  Cone,
  Construction,
  Crosshair,
  Database,
  DatabaseZap,
  Filter,
  FolderSearch,
  GitBranch,
  Hexagon,
  History,
  KeyRound,
  Landmark,
  Layers,
  ListChecks,
  LocateFixed,
  MailCheck,
  Map as MapIcon,
  MapPin,
  MapPinned,
  Network,
  Radar,
  RadioTower,
  RefreshCw,
  Route,
  ScrollText,
  Search,
  Send,
  Signpost,
  SlidersHorizontal,
  Split,
  Truck,
  UserRoundSearch,
  Warehouse,
  Webhook,
  Workflow,
} from "lucide-react";
import s from "./ui.module.css";

const subjects = {
  terminal: Truck,
  boundary: MapPinned,
  ranking: ChartBarIncreasing,
  forecast: ChartSpline,
  clusters: Hexagon,
  triggers: ListChecks,
  trip: Route,
  reach: Radar,
  pinboard: Building2,
  layers: Layers,
  rulebook: BellPlus,
  draft: GitBranch,
  impact: Split,
  rating: LocateFixed,
  refresh: RefreshCw,
  license: BookMarked,
  approach: Signpost,
  limits: CircleMinus,
  repair: Construction,
  around: Landmark,
  origin: DatabaseZap,
  timeline: History,
  post: Send,
  python: Braces,
  node: Network,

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
export type SceneKind =
  | keyof typeof subjects
  | "districts"
  | "depots"
  | "works"
  | "metrics"
  | "bridge"
  | "server"
  | "team"
  | "ledger"
  | "policy"
  | "beacon"
  | "formula"
  | "pipeline"
  | "balance"
  | "parcel"
  | "inbox"
  | "passport"
  | "timetable"
  | "exports"
  | "locator"
  | "borough"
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
    case "timetable":
      return (
        <>
          <path d="M34 110L120 65L254 108L168 155Z" fill={paper} />
          <rect x="73" y="24" width="125" height="103" rx="13" fill={light} stroke={violet} strokeWidth="6" />
          <path d="M74 52H196M102 13V34M166 13V34" stroke={violet} strokeWidth="9" />
          <path d="M96 75h72M96 99h44" stroke={sky} strokeWidth="11" strokeDasharray="4 22" />
          <circle cx="203" cy="99" r="38" fill={light} stroke={mint} strokeWidth="7" />
          <path d="M203 78V99L218 109" stroke={violet} strokeWidth="6" fill="none" />
        </>
      );
    case "team":
      return (
        <>
          <path d="M37 99l97-49 124 54-109 52Z" fill={paper} />
          <path d="M66 91l81 42 86-42" stroke={sky} strokeWidth="5" fill="none" />
          {[
            [70, 80, mint],
            [223, 80, sky],
            [147, 116, violet],
          ].map(([x, y, color]) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <ellipse cy="10" rx="33" ry="12" fill={edge} />
              <path d="M-31 6v-11c0-32 62-32 62 0V6Q0 24-31 6" fill={String(color)} />
              <circle cy="-41" r="20" fill={String(color)} stroke={light} strokeWidth="5" />
            </g>
          ))}
          <path d="M117 37h55m-10-10 10 10-10 10" stroke={gold} strokeWidth="6" fill="none" />
        </>
      );
    case "policy":
      return (
        <>
          <path d="M48 101l90-45 122 51-95 45Z" fill={paper} />
          {[0, 1, 2].map((n) => (
            <g key={n} transform={`translate(55 ${93 - n * 22})`}>
              <path d="M0 0l67-32 70 33-68 33Z" fill={n === 2 ? paper : sky} stroke={edge} strokeWidth="2" />
              <path d="M0 0v9l69 34v-9Z" fill={violet} />
              <path d="M69 34v9l68-33V1Z" fill={mint} />
            </g>
          ))}
          <path d="M197 24l48 18c0 53-19 78-48 94-30-16-48-41-48-94Z" fill={violet} stroke={light} strokeWidth="5" />
          <path d="M197 32l40 15q-2 53-40 80Z" fill={sky} />
          <path d="M173 76l16 16 32-35" stroke="white" fill="none" strokeWidth="8" />
        </>
      );
    case "ledger":
      return (
        <>
          <path d="M30 102l126-62 111 52-125 61Z" fill={paper} />
          <path d="M61 48l84-38 12 7v103l-85 35-11-7Z" fill={violet} />
          <path d="M72 54l85-37v103l-85 35Z" fill={light} stroke={edge} strokeWidth="3" />
          {[0, 1, 2].map((n) => (
            <g key={n} transform={`translate(88 ${68 + n * 27})`}>
              <circle r="5" fill={n === 1 ? gold : mint} />
              <path d="M14-6l39-17" stroke={sky} strokeWidth="6" />
            </g>
          ))}
          <circle cx="206" cy="93" r="46" fill={light} stroke={violet} strokeWidth="8" />
          <path d="M206 63v30l19 11" stroke={mint} fill="none" strokeWidth="8" />
        </>
      );
    case "beacon":
      return (
        <>
          <ellipse cx="149" cy="121" rx="108" ry="30" fill={paper} />
          <ellipse cx="149" cy="121" rx="67" ry="16" stroke={sky} strokeWidth="4" fill="none" />
          <path d="M110 109v16q39 16 78 0v-16" fill={violet} />
          <ellipse cx="149" cy="109" rx="39" ry="12" fill={sky} />
          <path d="M121 105V65a28 28 0 0 1 56 0v40q-28 12-56 0" fill={gold} />
          <path d="M133 79V65q0-12 11-14" stroke="white" strokeWidth="6" fill="none" />
          <path d="M99 35q-28 26-9 58m109-58q28 26 9 58" stroke={violet} strokeWidth="7" fill="none" />
          <path d="M74 14Q33 49 56 92m168-78q41 35 18 78" stroke={mint} strokeWidth="6" fill="none" />
        </>
      );
    case "inbox":
      return (
        <>
          <path d="M22 104L152 43 275 102 142 154Z" fill={paper} />
          <path d="M69 59l70-46 72 46v70H69Z" fill={violet} />
          <rect x="91" y="33" width="97" height="76" rx="6" fill={light} stroke={edge} strokeWidth="3" />
          <path d="M110 51h56m-56 15h31" stroke={mint} strokeWidth="6" />
          <path d="M69 59l74 43 68-43v70H69Z" fill={sky} />
          <path d="M69 129l70-43 72 43" fill={violet} />
          <circle cx="219" cy="58" r="25" fill={gold} stroke={light} strokeWidth="4" />
          <path d="M219 45v13m0 11v1" stroke="white" strokeWidth="6" />
        </>
      );
    case "formula":
      return (
        <>
          <path d="M18 98l132-65 128 62-131 60Z" fill={paper} stroke={edge} strokeWidth="2" />
          <path d="M52 95l96 45m-64-60 94 45m-62-60 96 45m-120 1 88-44m-58 58 89-44" stroke={sky} strokeWidth="3" />
          <path d="M81 112Q155 144 227 99" stroke={mint} fill="none" strokeWidth="7" />
          <path d="M105 121L153 31l55 81M153 31V11" stroke={violet} strokeWidth="10" fill="none" />
          <circle cx="153" cy="36" r="14" stroke={violet} strokeWidth="5" fill={light} />
          <path d="M111 83h89" stroke={gold} strokeWidth="7" />
        </>
      );
    case "pipeline":
      return (
        <>
          <path d="M33 53l100 49-104 42M264 54l-103 49 105 41" stroke={sky} strokeWidth="5" fill="none" />
          {[
            ["37 56", gold],
            ["262 61", mint],
            ["151 124", violet],
          ].map(([pos, c]) => (
            <g key={pos} transform={`translate(${pos}) scale(${c === violet ? 1 : 0.65})`}>
              <path d="M-43-64V0a43 16 0 0 0 86 0v-64" fill={c} />
              <ellipse cy="-64" rx="43" ry="16" fill={paper} stroke={c} strokeWidth="4" />
              <path d="M-42-43a42 15 0 0 0 84 0m-84 23a42 15 0 0 0 84 0" stroke={light} strokeWidth="4" fill="none" />
            </g>
          ))}
          <circle cx="29" cy="144" r="7" fill={mint} />
          <circle cx="266" cy="144" r="7" fill={gold} />
        </>
      );
    case "exports":
      return (
        <>
          <path d="M39 106L154 51 262 100 149 155Z" fill={paper} />
          <path d="M61 52l104-39 16 7v91L77 153l-16-8Z" fill={sky} />
          <path d="M77 59l104-39v91L77 153Z" fill={light} stroke={edge} strokeWidth="3" />
          <path d="M94 79l70-27m-70 45 38-15" stroke={violet} strokeWidth="7" />
          <path d="M94 124l40-16" stroke={mint} strokeWidth="7" />
          <circle cx="208" cy="96" r="47" fill={violet} />
          <path d="M207 60v36h36a36 36 0 0 0-36-36" fill={mint} stroke={light} strokeWidth="4" />
          <path d="M208 97l28 22q6-7 7-22Z" fill={gold} />
        </>
      );
    case "passport":
      return (
        <>
          <path d="M27 109l96-49 142 54-104 40Z" fill={paper} />
          <g transform="translate(63 46) skewY(-10)">
            <rect width="171" height="102" rx="13" fill={violet} />
            <circle cx="47" cy="38" r="16" fill="white" />
            <path d="M18 79c0-33 57-33 57 0Z" fill={sky} />
            <path d="M92 37h55m-55 19h36" stroke={light} strokeWidth="6" />
            <path d="M92 78h55" stroke={mint} strokeWidth="8" strokeDasharray="3 7" />
            <rect x="68" y="-17" width="34" height="31" rx="9" stroke={edge} strokeWidth="4" fill={paper} />
          </g>
        </>
      );
    case "balance":
      return (
        <>
          <path d="M13 97l68-33 65 34-65 35ZM155 98l64-33 68 33-68 35Z" fill={paper} />
          <Block x={80} y={109} w={36} h={34} tone={mint} />
          <Block x={220} y={109} w={36} h={59} tone={violet} />
          <path d="M109 138h82m-69-12-13 12 13 12m56 0 13-12-13-12" fill="none" stroke={gold} strokeWidth="6" />
        </>
      );
    case "locator":
      return (
        <>
          <path
            d="M28 52L100 26 162 56 235 28V121L162 150 100 118 28 143Z"
            fill={paper}
            stroke={edge}
            strokeWidth="3"
          />
          <path d="M100 26l62 30v94l-62-32Z" fill={sky} />
          <path d="M42 100l58-33 62 42 49-36" stroke={light} strokeWidth="11" fill="none" />
          <circle cx="187" cy="60" r="44" stroke={violet} strokeWidth="10" fill={light} fillOpacity=".8" />
          <path d="M219 93l43 43" stroke={violet} strokeWidth="16" />
          <circle cx="187" cy="60" r="15" fill={mint} />
        </>
      );
    case "parcel":
      return (
        <>
          <path d="M25 92L155 28 285 91 157 153Z" fill={paper} />
          <path d="M48 91l107-52 104 51-102 51Z" fill="none" stroke={mint} strokeWidth="5" strokeDasharray="12 11" />
          <path d="M85 52l61-30 68 33v47l-61 30-68-33Z" fill={sky} />
          <path d="M85 52l61-30 68 33-61 30Z" fill={light} stroke={edge} strokeWidth="2" />
          <path d="M153 85l61-30v47l-61 30Z" fill={violet} />
          <path d="M119 69l61-30" stroke={gold} strokeWidth="12" />
          <path d="M118 69v19" stroke={gold} strokeWidth="12" strokeLinecap="butt" />
          <path d="M96 78l11 6" stroke="white" strokeWidth="7" />
        </>
      );
    case "borough":
      return (
        <>
          <path d="M12 91L154 19 288 86 148 156Z" fill={paper} />
          <path d="M36 103Q70 79 149 93T263 75L280 84Q230 116 152 108T53 112Z" fill={mint} />
          <path d="M96 48l107 69" stroke={light} strokeWidth="17" />
          <path d="M95 48l107 69" stroke={violet} strokeWidth="9" />
          <Block x={169} y={73} h={38} w={22} />
          <Block x={208} y={71} h={19} w={15} tone={mint} />
          <Grove x={74} y={83} />
          <Grove x={94} y={76} />
          <Grove x={147} y={131} />
          <Grove x={165} y={124} />
        </>
      );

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
  if (kind in landscapes) {
    return (
      <>
        <path d="M14 109L149 42L286 109L151 174Z" fill={paper} />
        <path d="M40 110L150 55L260 110" stroke={edge} fill="none" strokeWidth="3" strokeDasharray="4 9" />
        <Block x={53} y={117} w={17} h={26} tone={mint} />
        <Block x={240} y={124} w={19} h={42} />
        <Grove x={212} y={143} />
        {glyph(88, 8, 124)}
      </>
    );
  }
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
      viewBox="-8 -8 316 176"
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

// Левый и правый планы подбираются по смыслу раздела.
// В узкой панели виден центр, дополнительные кварталы уходят в плавную растушёвку.
const landscapes = {
  terminal: ["rail", "town"],
  districts: ["river", "town"],
  borough: ["parks", "river"],
  boundary: ["town", "parks"],
  depots: ["rail", "cargo"],
  works: ["town", "road"],
  metrics: ["trend", "town"],
  ranking: ["bars", "trend"],
  forecast: ["trend", "bars"],
  clusters: ["parks", "points"],
  bridge: ["river", "road"],
  server: ["circuit", "bars"],
  team: ["points", "town"],
  ledger: ["circuit", "trend"],
  policy: ["town", "circuit"],
  beacon: ["town", "points"],
  triggers: ["points", "circuit"],
  formula: ["trend", "points"],
  pipeline: ["bars", "circuit"],
  balance: ["cargo", "town"],
  parcel: ["town", "cargo"],
  inbox: ["cargo", "points"],
  passport: ["parks", "town"],
  exports: ["town", "bars"],
  timetable: ["rail", "trend"],
  locator: ["points", "river"],
  api: ["circuit", "points"],
  junction: ["road", "town"],
  trip: ["road", "river"],
  reach: ["road", "points"],
  pinboard: ["river", "cargo"],
  layers: ["town", "river"],
  rulebook: ["bars", "points"],
  draft: ["points", "road"],
  impact: ["road", "bars"],
  rating: ["bars", "parks"],
  refresh: ["circuit", "town"],
  license: ["points", "bars"],
  approach: ["road", "cargo"],
  limits: ["cargo", "road"],
  repair: ["parks", "road"],
  around: ["river", "parks"],
  origin: ["cargo", "rail"],
  timeline: ["trend", "rail"],
  post: ["circuit", "rail"],
  python: ["rail", "circuit"],
  node: ["points", "trend"],
} as const;

export type PanoramaKind = keyof typeof landscapes;
type Setting = (typeof landscapes)[PanoramaKind][number];

function Landscape({ kind }: { kind: Setting }) {
  const city = kind === "town" || kind === "road" || kind === "parks" || kind === "river";
  const route = "M-50 86L80 21Q95 14 111 22L313 123Q331 132 348 123L477 59Q495 50 515 60L739 172";
  return (
    <g fill="none">
      <path
        d="M58 144L282 32L516 149L740 37M189 15L448 145M120 32L342 143M322 12L587 145M530 11L747 120"
        stroke={edge}
        opacity=".42"
        strokeWidth="2"
      />
      {city && (
        <>
          <path d={route} stroke={sky} opacity=".54" strokeWidth={kind === "road" ? 26 : 15} />
          <path d={route} stroke={light} strokeDasharray="9 10" strokeWidth="2.6" />
          {kind === "river" && (
            <>
              <path d="M55 128Q183 43 257 48T460 30Q557 25 683 114" stroke="#6cc5db" opacity=".65" strokeWidth="35" />
              <path d="M94 118Q173 74 223 62M422 46l60-5" stroke={light} strokeWidth="3" />
            </>
          )}
          {kind === "town" && (
            <>
              <Block x={197} y={126} h={51} w={24} />
              <Block x={236} y={147} h={82} w={28} tone={violet} />
              <Block x={285} y={140} h={38} w={22} tone={mint} />
            </>
          )}
          {kind === "parks" && (
            <>
              <path d="M102 91l108 -54 134 67 -108 54Z" fill={mint} opacity=".36" />
              <path d="M127 77l136 68M148 116l108-54" stroke={light} strokeWidth="7" />
              {[160, 185, 210, 262, 286].map((x, i) => (
                <Grove key={x} x={x} y={65 + i * 12} />
              ))}
            </>
          )}
          {kind === "road" && (
            <>
              <path d="M153 146L431 7" stroke={sky} strokeWidth="21" />
              <path d="M153 146L431 7" stroke={light} strokeWidth="2" strokeDasharray="6 9" />
              <path d="M203 114L297 67" stroke={violet} strokeWidth="3" />
            </>
          )}
          <Block x={461} y={136} h={45} w={25} tone={kind === "river" ? mint : sky} />
          <Block x={507} y={150} h={60} w={25} />
          {[364, 383, 402].map((x, i) => (
            <Grove key={x} x={x} y={81 - i * 9} />
          ))}
        </>
      )}
      {kind === "rail" && (
        <>
          <path d="M24 151L300 13M104 167L380 29M282 154L512 39" stroke={sky} strokeWidth="20" strokeDasharray="3 7" />
          {[0, 80, 254].map((x, i) => (
            <g key={x} transform={`translate(${x} ${i * 14})`}>
              <path d="M24 145L300 7M24 157L300 19" stroke={edge} strokeWidth="3" />
              <path d="M118 104l82-41v-21l-82 41Z" fill={[violet, mint, gold][i]} />
              <path d="M118 83l82-41 -20-10 -82 41Z" fill={light} stroke={edge} />
              <path d="M118 83l-20-10v21l20 10Z" fill={sky} />
            </g>
          ))}
        </>
      )}
      {kind === "cargo" && (
        <>
          <path d="M0 94L192 0L502 155" stroke={sky} strokeWidth="14" opacity=".5" />
          {[126, 181, 236, 291, 346, 401].map((x, i) => (
            <Block key={x} x={x} y={100 + (i % 3) * 20} h={20 + (i % 2) * 19} w={27} tone={[sky, mint, gold][i % 3]} />
          ))}
        </>
      )}
      {kind === "bars" && (
        <>
          <path d="M40 118L211 31L557 145" stroke={edge} strokeDasharray="4 9" strokeWidth="3" />
          {[119, 170, 221, 272, 323, 374, 425, 476].map((x, i) => (
            <Block
              key={x}
              x={x}
              y={136}
              w={20}
              h={[18, 51, 36, 95, 71, 35, 69, 101][i] ?? 36}
              tone={[mint, sky, violet][i % 3]}
            />
          ))}
        </>
      )}
      {kind === "trend" && (
        <>
          <path d="M19 141L138 93L216 126L306 47L394 86L534 31L665 71V160H19Z" fill={sky} opacity=".13" />
          <path d="M19 141L138 93L216 126L306 47L394 86L534 31L665 71" stroke={violet} strokeWidth="5" />
          <path d="M47 98L176 48L270 101L384 61L524 115" stroke={mint} strokeWidth="4" strokeDasharray="7 8" />
          {[
            [138, 93],
            [216, 126],
            [306, 47],
            [394, 86],
            [534, 31],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={8} fill={light} stroke={violet} strokeWidth="4" />
          ))}
        </>
      )}
      {kind === "circuit" && (
        <>
          {[0, 26, 52].map((y, i) => (
            <g key={y} transform={`translate(0 ${y})`} stroke={[sky, violet, mint][i]} strokeWidth="4">
              <path d="M22 30H136L190 84H278L346 16H522L601 95" />
              <circle cx={268 - i * 24} cy="84" r="8" fill={light} />
              <circle cx={411 + i * 24} cy="16" r="7" fill={light} />
            </g>
          ))}
        </>
      )}
      {kind === "points" && (
        <>
          <path d={route} stroke={sky} strokeWidth="4" strokeDasharray="7 7" />
          <path d="M110 100L227 41L340 97L437 48L566 113" stroke={mint} strokeWidth="4" />
          {[
            [110, 100],
            [227, 41],
            [340, 97],
            [437, 48],
            [566, 113],
          ].map(([x, y], i) => (
            <g key={x}>
              <ellipse cx={x} cy={y} rx={30} ry={14} fill={sky} opacity=".3" />
              <circle cx={x} cy={y} r={i % 2 ? 13 : 9} fill={light} stroke={i % 2 ? mint : violet} strokeWidth="5" />
            </g>
          ))}
        </>
      )}
    </g>
  );
}

export function Panorama({ kind, compact = false }: { kind: PanoramaKind; compact?: boolean }) {
  const [left, right] = landscapes[kind];
  return (
    <div className={compact ? s.strip : s.headerArt} aria-hidden="true" data-panorama={kind}>
      <svg
        className={s.panorama}
        viewBox="-54 -18 408 196"
        data-scene={kind}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <title>Городская логистика</title>
        <g opacity=".66">
          <g transform="translate(48 0) scale(-1 1)">
            <Landscape kind={left} />
          </g>
          <g transform="translate(252 0)">
            <Landscape kind={right} />
          </g>
        </g>
        <City kind={kind} />
      </svg>
    </div>
  );
}
