import type { ReactNode } from "react";
import s from "./ui.module.css";

const ink = "var(--ff-indigo)",
  sea = "var(--ff-sea)",
  blue = "var(--ff-blue)",
  warm = "#eea456",
  paper = "var(--panel)",
  ice = "var(--scene-sky)",
  rim = "var(--scene-edge)",
  glass = "var(--ff-glass)";
function line(d: string, stroke = ink, width = 2, dash?: string) {
  return <path d={d} stroke={stroke} strokeWidth={width} strokeDasharray={dash} />;
}
function shape(d: string, fill: string, opacity = 1) {
  return <path d={d} fill={fill} opacity={opacity} />;
}
function circle(x: number, y: number, r: number, fill = paper, stroke = ink, sw = 2) {
  return <circle cx={x} cy={y} r={r} fill={fill} stroke={stroke} strokeWidth={sw} />;
}
function repeat(n: number, f: (i: number) => ReactNode) {
  return Array.from({ length: n }, (_, i) => <g key={String(i)}>{f(i)}</g>);
}
function at(x: number, y: number, art: ReactNode, scale = 1, opacity = 1) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} opacity={opacity}>
      {art}
    </g>
  );
}
// Ближнее ребро задаёт опорную точку. Один наклон для крыш, фасадов и теней.
function prism(x: number, y: number, w: number, d: number, h: number, tone = ink, top = paper) {
  return at(
    x,
    y,
    <>
      {shape(`M0 0l${-w} ${-w / 2}v${-h}l${w} ${w / 2}Z`, tone)}
      {shape(`M0 0l${d} ${-d / 2}v${-h}l${-d} ${d / 2}Z`, tone)}
      {shape(`M0 0l${-w} ${-w / 2}v${-h}l${w} ${w / 2}Z`, paper, 0.47)}
      <path d={`M0 ${-h}l${-w} ${-w / 2} ${d} ${-d / 2} ${w} ${w / 2}Z`} stroke={tone} strokeWidth="1" fill={top} />
    </>,
  );
}
function office(x: number, y: number, w: number, h: number, c = blue) {
  return (
    <>
      {prism(x, y, w, w, h, c, ice)}
      {repeat(Math.floor((h - 2) / 7), (i) =>
        line(`M${x - w + 3} ${y - 6 - i * 7 - w / 2 + 1.5}l${w - 6} ${(w - 6) / 2}`, paper, 2.4),
      )}
    </>
  );
}
function trees(x: number, y: number, n: number, step = 12) {
  return at(
    x,
    y,
    repeat(n, (i) =>
      at(
        i * step,
        (i * step) / 2,
        <>
          <ellipse rx="9" ry="3" cx="4" fill={blue} opacity=".35" />
          {line("M0 0V-10", glass, 1.8)}
          {shape("M0-24Q-12-5 0-5T0-24", sea)}
          {shape("M0-24Q-12-5 0-5Z", paper, 0.4)}
        </>,
        i % 2 ? 0.76 : 1,
      ),
    ),
  );
}
function road(d: string, width = 19, tone = blue) {
  return (
    <>
      {line(d, ice, width + 5)}
      {line(d, tone, width)}
      {line(d, paper, 1.6, "9 8")}
    </>
  );
}
function pin(x: number, y: number, c = ink, k = 1) {
  return at(
    x,
    y,
    <>
      <ellipse rx="14" ry="5" fill={c} opacity=".19" />
      {shape("M0 0C-5-8-17-18-17-29a17 17 0 1 1 34 0C17-18 5-8 0 0", c)}
      {circle(0, -29, 6, paper, paper, 1)}
    </>,
    k,
  );
}
function shed(x: number, y: number, c = blue, k = 1) {
  return at(
    x,
    y,
    <>
      {prism(0, 0, 66, 47, 25, c, ice)}
      {repeat(4, (i) =>
        at(
          -60 + 15 * i,
          -30 + 7.5 * i,
          <>
            {shape("M0 0v-14l10 5V5Z", glass)}
            {line("M1-11l8 4M1-7l8 4", rim, 1.5)}
          </>,
        ),
      )}
      {repeat(3, (i) => line(`M${-51 + i * 19} ${-55 + i * 9.5}l31-15.5`, paper, 5))}
      {line("M5-14L42-32.5", glass, 4, "5 4")}
    </>,
    k,
  );
}
function van(x: number, y: number, k = 1, c = ink) {
  return at(
    x,
    y,
    <>
      {shape("M-7 2l20-10 52 26-21 11Z", glass, 0.21)}
      {prism(36, 15, 36, 19, 21, c)}
      {shape("M37 15V0l19-9 10 5 4 9v9l-19 9Z", c)}
      {shape("M37 0l19-9 10 5-19 9Z", blue)}
      {shape("M49 6l16-8 3 7-16 8ZM40 4l6 3 2 7-8-4Z", glass)}
      {line("M4-6l27 13.5", c, 3)}
      {line("M54 18l4-2m4-2 4-2", warm, 2)}
      {[6, 15, 31, 45].map((a) => (
        <g key={a}>
          {circle(a, a / 2 - 3, 3.8, glass, glass, 1)}
          {circle(a, a / 2 - 3, 1.4, paper, paper, 0)}
        </g>
      ))}
    </>,
    k,
  );
}
function freight(x: number, y: number, k = 1) {
  return at(
    x,
    y,
    <>
      {shape("M-46 0V-30H13V0Z", ice)}
      {line("M-46-30H13V0H-46Z", ink, 2)}
      {shape("M16 0V-23H32L43-11V0Z", ink)}
      {shape("M22-19H31L38-11H22Z", glass)}
      {line("M-43-6H10", blue, 4)}
      {line("M39-5H43", warm, 3)}
      {[-37, -23, 10, 31].map((a) => (
        <g key={a}>
          {circle(a, 0, 6, glass, glass, 0)}
          {circle(a, 0, 2.4, paper, paper, 0)}
        </g>
      ))}
    </>,
    k,
  );
}
function hub(x: number, y: number, c = ink) {
  return (
    <>
      {circle(x, y, 9, c, c, 0)}
      {circle(x, y, 4, paper, c, 0)}
    </>
  );
}
function rack(x: number, y: number, c: string, n: number) {
  return at(
    x,
    y,
    <>
      {prism(0, 0, 36, 30, n * 13 + 3, c, ice)}
      {repeat(n, (i) =>
        at(
          0,
          -i * 13,
          <>
            {shape("M-33-19l30 15v-10l-30-15Z", glass)}
            {line("M-28-21l13 6", blue, 2)}
            {circle(-9, -12, 1.8, sea, sea, 0)}
          </>,
        ),
      )}
    </>,
  );
}
function river(d: string, width: number) {
  return (
    <>
      {line(d, sea, width + 3)}
      {line(d, ice, width)}
      <g opacity=".22">{line(d, sea, width)}</g>
      {line(d, paper, 2, "17 22 5 64")}
    </>
  );
}
function towerBlock(x: number, y: number, k: number) {
  return at(
    x,
    y,
    <>
      {office(-24, 0, 18, 31)}
      {office(21, -2, 19, 49, sea)}
      {office(0, 15, 20, 62, ink)}
    </>,
    k,
  );
}
function radio(x: number, y: number, c: string, k = 1) {
  return at(
    x,
    y,
    <>
      {line("M-19 0L0-63L19 0M-13-19H13L-7-39H7L-13-19", c, 3.5)}
      {line("M-24 0H24", glass, 4)}
      {circle(0, -63, 6, warm, paper, 2)}
      {line("M-13-75Q-26-63-13-51M13-75Q26-63 13-51", sea, 3)}
    </>,
    k,
  );
}
function avatar(x: number, y: number, c: string, k = 1) {
  return at(
    x,
    y,
    <>
      {circle(0, 0, 32, paper, c, 2)}
      {circle(0, -8, 10, c, c, 1)}
      {shape("M-20 15Q-18 4 0 4T20 15Q0 35-20 15", c)}
    </>,
    k,
  );
}
function disk(x: number, y: number, c = ink, k = 1) {
  return at(
    x,
    y,
    <>
      {repeat(3, (i) =>
        at(
          0,
          -14 * i,
          <>
            <path fill={c} stroke={paper} strokeWidth="2" d="M-31-15v15a31 10 0 0 0 62 0v-15Z" />
            {line("M-21-3l8 2", paper, 2)}
          </>,
        ),
      )}
      <ellipse cy="-43" rx="31" ry="10" stroke={c} strokeWidth="2" fill={ice} />
    </>,
    k,
  );
}
function panel(x: number, y: number, w: number, h: number, c = ink) {
  return <rect x={x} y={y} width={w} height={h} rx="8" fill={paper} stroke={c} strokeWidth="2.5" />;
}
function page(x: number, y: number, c = ink, k = 1) {
  return at(
    x,
    y,
    <>
      {panel(-32, -42, 64, 84, c)}
      {line("M-20-26H1", c, 5)}
      {line("M-20-10H20M-20 0H12M-20 10H20M-20 20H4", rim, 3)}
    </>,
    k,
  );
}
function hex(x: number, y: number, r: number, c: string, h = 0) {
  const d = `M0 ${-r * 0.62}l${r} ${r * 0.31}v${r * 0.62}l${-r} ${r * 0.31} ${-r} ${-r * 0.31}v${-r * 0.62}Z`;
  return at(
    x,
    y,
    <>
      {h > 0 && shape(`M${-r} 0v${r * 0.31}l${r} ${r * 0.31} ${r} ${-r * 0.31}v${-r * 0.31}Z`, glass)}
      <path d={d} transform={`translate(0 ${-h})`} stroke={paper} strokeWidth="1.5" fill={c} />
    </>,
  );
}

const diagrams = {
  studies: () => (
    <>
      {line("M-402 65H-208L-168 45H-93M93 75H183L223 55H402", rim, 2)}
      {line("M-380 87H-186L-146 67H-93M93 53H161L201 33H380", blue, 2, "5 6")}
      {shape("M-86 78L0 39L86 78L0 117Z", ink, 0.2)}
      {shape("M-86 69L0 30L86 69L0 108Z", paper)}
      {line("M-86 69L0 30L86 69L0 108Z", blue)}
      {prism(-43, 76, 15, 15, 17, blue)}
      {prism(0, 95, 15, 15, 43, ink)}
      {prism(43, 76, 15, 15, 29, sea)}
      {line("M-69 42L-43 29L0 12L43 25L69 33", sea, 2)}
      {circle(-43, 29, 4, paper, sea)}
      {circle(0, 12, 5, sea, sea)}
      {circle(43, 25, 4, paper, sea)}
    </>
  ),
  forecasting: () => (
    <>
      {line("M-470 92H470", rim, 2)}
      {shape("M5 53L149 9L149 79Z", sea, 0.18)}
      {line("M-390 88H-132L-93 62L-56 72L-23 42L5 53", ink, 4)}
      {line("M5 53L53 36L88 47L149 22H430", sea, 3, "6 6")}
      {circle(-93, 62, 5)}
      {circle(-56, 72, 5)}
      {circle(-23, 42, 5)}
      {circle(5, 53, 6, paper, sea, 3)}
    </>
  ),
  modeling: () => (
    <>
      {line("M-480 61H-112Q-76 61 -39 31H45Q79 61 112 61H480", blue, 9)}
      {line("M-480 96H-108L-40 70H40L108 96H480", sea, 5)}
      {line("M-480 22H-132L-54 93H46L120 19H480", rim, 3)}
      {circle(-110, 61, 9, paper, ink, 4)}
      {circle(110, 61, 9, paper, ink, 4)}
      {line("M-12 21L3 31L-12 41M13 60L-2 70L13 80", ink, 5)}
    </>
  ),
  driver: () => (
    <>
      {line("M-480 65H-140L-94 42M94 86L144 61H480", rim, 3, "7 6")}
      {road("M-94 42H-59L29 86H94", 17)}
      {pin(-94, 42, sea, 0.73)}
      {van(-35, 57, 1.07)}
      {circle(94, 86, 15, sea, paper, 3)}
      {line("M87 86L92 91L101 81", paper, 3)}
    </>
  ),
  fleet: () => (
    <>
      {line("M-500 98H500", rim, 3)}
      {line("M-475 58H-129M130 58H475", rim, 2, "8 6")}
      {shed(37, 76, blue, 0.83)}
      {van(-122, 61, 0.96, ink)}
      {van(72, 73, 0.76, sea)}
      {line("M-56 104L-14 83M-12 104L30 83M32 104L74 83", rim, 2)}
    </>
  ),
  cartography: () => (
    <>
      {line("M-450 65H-140L-92 41M92 41L140 65H450", rim, 3)}
      {[94, 73, 52].map((y, i) => (
        <g key={y}>
          {at(
            0,
            y,
            <>
              <path
                d="M-78-11L-12-36L78-12L12 14Z"
                fill={i === 2 ? ice : paper}
                stroke={i === 1 ? sea : ink}
                strokeWidth="2"
              />
              {i === 2 && line("M-50-14L-15-3 15-17 52-10", blue, 3)}
            </>,
          )}
        </g>
      ))}
      {pin(15, 35, sea, 0.68)}
    </>
  ),
  quality: () => (
    <>
      {line("M-450 60H450", rim, 3, "7 7")}
      {page(-115, 60, blue, 0.59)}
      {page(115, 60, sea, 0.59)}
      {panel(-54, 14, 92, 92, ink)}
      {repeat(3, (i) => (
        <>
          {at(-32, 37 + i * 23, line("M-7 0l5 5 10-11", sea, 3))}
          {line("M-11 " + (37 + i * 23) + "h31", rim, 4)}
        </>
      ))}
      {circle(37, 71, 22, paper, ink, 4)}
      {line("M53 88l17 17", ink, 6)}
      {line("M27 71l7 7 14-15", sea, 4)}
    </>
  ),
  metrics: () => {
    // Единый профиль значений. Маркеры следуют верхним граням столбцов.
    const values = [9, 14, 20, 16, 24, 31, 23, 26, 38, 53, 40, 48, 66, 54, 38, 32, 41, 33, 24, 18, 23, 17, 12];
    return (
      <>
        {shape("M-500 85H460L500 105H-460Z", blue, 0.12)}
        {line("M-520 105H520", rim, 1.5)}
        {values.map((h, i) => {
          const x = (i - 11) * 35;
          return (
            <g key={x} opacity={Math.min(1, 1.26 - Math.abs(x) / 420)}>
              {prism(x, 103, 15, 15, h, i === 12 ? ink : i % 4 === 0 ? sea : blue, ice)}
            </g>
          );
        })}
        <path
          d={values.map((h, i) => `${i ? "L" : "M"}${(i - 11) * 35} ${78 - h}`).join("")}
          stroke={ink}
          strokeWidth="3"
        />
        {values.map((h, i) => (
          <g key={String((i - 11) * 35)}>
            {circle((i - 11) * 35, 78 - h, i === 12 ? 6 : 3.3, i === 12 ? warm : paper, ink, 2.2)}
          </g>
        ))}
      </>
    );
  },
  ranking: () => (
    <>
      {line("M-500 104H500", rim, 1.4)}
      {repeat(11, (i) => {
        const x = (i - 5) * 54;
        const h = [6, 14, 21, 32, 45, 68, 54, 28, 21, 16, 9][i] ?? 0;
        return (
          <g opacity={Math.max(0.24, 1 - Math.abs(x) / 340)}>
            {prism(x, 105, 24, 24, h, i === 5 ? ink : i === 6 ? sea : blue, i === 5 ? warm : ice)}
          </g>
        );
      })}
    </>
  ),
  forecast: () => (
    <>
      {line("M-500 30H500M-500 60H500M-500 90H500", rim, 1, "3 6")}
      {shape("M-500 70Q-390 22-310 58T-160 65Q-100 23-58 58T18 61V105H-500Z", blue, 0.18)}
      {shape("M18 61C82 8 121 8 194 24S323 3 510 12V106C362 74 320 117 197 91S110 50 18 61", sea, 0.24)}
      {line("M-500 70Q-390 22-310 58T-160 65Q-100 23-58 58T18 61", ink, 4)}
      {line("M18 61C100 7 125 46 197 56S329 22 510 43", sea, 4, "8 8")}
      {line("M18 12V106", blue, 2, "2 5")}
      {circle(18, 61, 6, paper, ink, 3)}
    </>
  ),
  clusters: () => (
    <>
      {repeat(5, (j) =>
        repeat(19, (i) => {
          const x = (i - 9) * 44 + (j % 2) * 22,
            y = 25 + j * 20;
          const a = Math.hypot((x + 44) / 52, (y - 63) / 22),
            b = Math.hypot((x - 100) / 65, (y - 49) / 22);
          return (
            <g opacity={Math.max(0.2, 1 - Math.abs(x) / 460)}>
              {hex(x, y, 21, a < 0.92 ? ink : b < 1 ? sea : Math.min(a, b) < 2 ? blue : ice)}
            </g>
          );
        }),
      )}
    </>
  ),
  formula: () => (
    <>
      {line("M-460 93H460", blue, 2)}
      {repeat(67, (i) => line(`M${(i - 33) * 12} 93v${i % 5 === 3 ? -17 : -7}`, rim, 1.6))}
      {line("M-166 93L-54 24 93 93Z", blue, 3)}
      {line("M-127 82L-54 38 44 82Z", sea, 2)}
      {line("M-54 25V93", rim, 2, "3 5")}
      {shape("M11 92L163 16 172 28 20 101 0 105Z", ink)}
      {line("M143 26l8 12", warm, 4)}
      {shape("M0 105L11 92 20 101Z", warm)}
    </>
  ),

  terminal: () => (
    <>
      <g opacity=".43">
        {towerBlock(-225, 65, 0.66)}
        {office(-170, 60, 15, 28)}
        {office(210, 33, 12, 11)}
        {trees(266, 81, 4)}
      </g>
      {road("M-510 54H-315Q-273 54-233 74L-191 95Q-170 105-149 105H98Q118 105 145 92L223 53Q248 40 270 40H510", 18)}
      {shed(-51, 83, ink, 0.93)}
      {trees(-169, 53, 3)}
      {freight(27, 105, 0.9)}
      {prism(130, 76, 27, 19, 12, sea, ice)}
      {prism(165, 59, 27, 19, 12, warm, ice)}
    </>
  ),
  districts: () => (
    <>
      {/* Застройка стоит на общей набережной. Границы районов сходятся у воды. */}
      {shape("M-640 59L-308 49L-203 61L-70 48H93L188 56L312 44L640 59V87H-640Z", rim, 0.32)}
      {shape("M-640 85H-269L-215 58L-163 84H-80L-36 62L10 85H123L191 51L258 85H640V92H-640Z", blue, 0.28)}
      <g opacity=".55">
        {office(-356, 78, 25, 32)}
        {office(-296, 75, 18, 20, sea)}
        {trees(-262, 68, 3)}
        {office(-214, 73, 17, 28)}
        {office(-174, 69, 18, 44)}
        {office(170, 70, 18, 24, sea)}
        {office(211, 77, 20, 39)}
        {trees(247, 65, 3)}
        {office(307, 74, 25, 33)}
        {office(368, 73, 21, 21)}
      </g>
      {trees(-147, 69, 3)}
      {office(-90, 76, 21, 28, blue)}
      {trees(-60, 73, 2)}
      {office(-20, 75, 20, 43, ink)}
      {office(15, 76, 16, 53, blue)}
      {office(50, 77, 15, 32, sea)}
      {trees(77, 70, 2)}
      {office(123, 76, 20, 25, blue)}
      {line("M-640 89H640", rim, 4)}
      {shape("M-640 93H640V108Q367 123 172 110T-212 112T-640 108Z", sea, 0.24)}
      {line("M-640 94H640", sea, 1.5)}
      {line("M-302 101h67M-134 100h33M-58 106h37M18 100h18M80 104h51M209 102h75M345 106h52", paper, 2.4)}
      {line("M-195 107h27M-17 100h18M42 106h21M164 109h19M309 99h17", sea, 2)}
    </>
  ),
  borough: () => (
    <>
      {shape("M-405 80L-230 30L-138 74L-37 23L101 90L209 36L406 90L301 112H-343Z", sea, 0.12)}
      {road("M-490 52H-260L-160 102H119L237 43H490", 12)}
      {office(-129, 69, 27, 27)}
      {office(-80, 79, 22, 49, ink)}
      {trees(-48, 72, 3)}
      {shed(56, 83, sea, 0.78)}
      {pin(29, 40, ink, 0.7)}
      {trees(93, 56, 3)}
      <g opacity=".4">
        {trees(-332, 28, 4)}
        {trees(211, 86, 3)}
        {office(307, 104, 26, 32)}
      </g>
    </>
  ),
  boundary: () => (
    <>
      {shape("M-500 58L-268 19-211 50-284 92-500 106ZM-267 94L-200 56-94 99-160 111Z", blue, 0.3)}
      {shape("M-204 48L-126 11-27 53-89 92Z", sea, 0.46)}
      {shape("M-75 95L-14 59 65 96 10 114Z", blue, 0.52)}
      {shape("M80 96L183 44 271 86 165 111ZM197 40L398 17 510 60 313 98Z", sea, 0.33)}
      {prism(67, 96, 79, 79, 10, ink, ice)}
      {line("M15 37L74 67 114 47M45 52L82 34 62 24", blue, 3)}
      {pin(82, 34, ink, 0.58)}
    </>
  ),
  depots: () => (
    <>
      {line("M-520 90H520M-520 105H520", blue, 1.5)}
      {<path d="M-520 97H520" stroke={rim} strokeWidth="10" strokeDasharray="2 12" strokeLinecap="butt" />}
      {repeat(4, (i) => prism(-355 + i * 49, 75, 28, 17, 14, i === 3 ? sea : blue, ice))}
      {shed(-88, 78, blue, 0.81)}
      {shed(28, 82, ink, 0.91)}
      {shed(132, 78, sea, 0.81)}
      {repeat(5, (i) => prism(220 + i * 49, 72, 28, 17, 14, i === 1 ? warm : blue, ice))}
    </>
  ),
  works: () => (
    <>
      {road("M-500 70H500", 45)}
      {line("M-240 55H-164L-123 83H123L164 55H259", warm, 3, "6 8")}
      {repeat(4, (i) =>
        at(
          [-106, -74, 74, 106][i] ?? 0,
          66,
          <>
            {shape("M-10 0L0-27 10 0Z", warm)}
            {line("M-5-9H5", paper, 4)}
            {line("M-12 0H12", glass, 3)}
          </>,
          0.72,
        ),
      )}
      {line("M-39 62V21M39 62V21", glass, 5)}
      {line("M-51 27H51", glass, 21)}
      {line("M-50 27H50", paper, 16)}
      {repeat(7, (i) => line(`M${-45 + i * 14} 33l8-12`, warm, 6))}
      {circle(-39, 11, 5, warm, glass, 2)}
      {circle(39, 11, 5, warm, glass, 2)}
    </>
  ),
  bridge: () => (
    <>
      {river("M-520 111Q-220 105-113 96T139 85 510 107", 28)}
      {line("M-370 76H370", blue, 9)}
      {line("M-137 79V102M137 79V98M-67 13V99M67 13V97", ink, 6)}
      {line("M-217 70Q-142 66-67 13Q0 96 67 13Q142 66 217 70", ink, 3)}
      {repeat(2, (j) => (
        <g transform={j ? "scale(-1 1)" : undefined}>
          {repeat(5, (i) => {
            const t = (i + 1) / 6;
            return line(`M${67 + 150 * t} ${13 + 106 * t - 49 * t * t}V73`, blue, 1.8);
          })}
          {repeat(4, (i) => {
            const t = (i + 1) / 8;
            return line(`M${67 - 134 * t} ${13 + 166 * t * (1 - t)}V73`, sea, 1.8);
          })}
        </g>
      ))}
      {line("M-500 71H500", glass, 3)}
      {shape("M-17 67V57H3V67Z", ink)}
      {shape("M5 67V59H11L15 63V67Z", sea)}
      {[-14, -7, 10].map((x) => (
        <g key={x}>{circle(x, 68, 3, glass, glass, 0)}</g>
      ))}
    </>
  ),
  junction: () => (
    <>
      {road("M-520 64H-172C-125 64-106 24-65 24H65C106 24 125 64 172 64H520", 14)}
      {road("M-172 64C-125 64-106 96-65 96H65C106 96 125 64 172 64", 14, sea)}
      {line("M-172 64H172", rim, 3, "4 7")}
      {hub(-172, 64)}
      {hub(172, 64)}
      {circle(0, 64, 16, paper, "#e77361", 5)}
      {line("M-9 64H9", "#e77361", 5)}
    </>
  ),
  trip: () => (
    <>
      {line("M-510 76H-130L-33 25H173L331 85H510M-310 33H-165L-47 95H197L307 40H510", rim, 3)}
      {line("M-137 76H-93Q-81 76-68 82L-54 90Q-44 95-30 95H18Q31 95 45 87L107 40H136", ink, 6)}
      {pin(-137, 76, sea, 0.86)}
      {pin(136, 40, ink, 0.75)}
      {hub(-33, 95, sea)}
      {hub(78, 62)}
    </>
  ),
  reach: () => (
    <>
      {repeat(5, (i) => (
        <ellipse
          rx={310 - 54 * i}
          ry={54 - 10 * i}
          cy="60"
          fill={i < 3 ? blue : sea}
          fillOpacity=".15"
          stroke={i < 3 ? blue : sea}
          strokeWidth="1.6"
        />
      ))}
      {line("M-480 45H-206L-82 88 78 35H245L386 73H480M-141 16L142 105", paper, 4)}
      {pin(0, 61)}
    </>
  ),
  pinboard: () => (
    <>
      {line("M-460 85H-241L-120 27 38 102 161 42H460M-208 30L-60 105 128 15M-120 27L-65 5M35 103L0 117", rim, 5)}
      {office(-156, 106, 16, 19, sea)}
      {office(-64, 45, 14, 20)}
      {pin(-5, 58, ink, 1.06)}
      {pin(114, 65, sea, 0.7)}
      {office(167, 103, 17, 19)}
    </>
  ),
  layers: () => (
    <>
      {repeat(3, (i) => (
        <g key={i}>
          {line(
            `M-490 ${96 - 34 * i}H-210L-142 ${79 - 21 * i}H-55M55 ${75 - 21 * i}H142L210 ${96 - 34 * i}H490`,
            [blue, sea, ink][i],
            2,
          )}
          {prism(0, 110 - i * 21, 58, 58, 5, [blue, sea, ink][i], i === 2 ? ice : paper)}
        </g>
      ))}
      {line("M-36 23L14 48M-6 14L34 34M-26 46L15 26", blue, 3)}
    </>
  ),
  draft: () => (
    <>
      {line("M-520 64H-110L-29 24H107L211 77H520", rim, 5, "6 9")}
      {shape("M-110 64L-29 24H107L39 92Z", blue, 0.26)}
      {line("M-110 64L-29 24H107L39 92Z", ink, 3)}
      {hub(-110, 64)}
      {hub(-29, 24)}
      {hub(107, 24)}
      {hub(39, 92, sea)}
      {shape("M48 68L99 88 76 94 68 114Z", glass)}
    </>
  ),
  impact: () => (
    <>
      {line("M-500 58H-129C-90 58-73 87-32 87H37C79 87 90 58 129 58H500", sea, 7)}
      {line("M-129 58C-91 58-79 20-40 20H39C85 20 85 58 129 58", blue, 6, "9 10")}
      {hub(-129, 58)}
      {hub(129, 58)}
      {line("M-14 37V68H16M5 57L16 68 5 79", ink, 4)}
    </>
  ),
  rating: () => (
    <>
      {repeat(13, (i) =>
        hex((i - 6) * 55, 76 + (i % 2 ? 15 : 0), 26, i === 6 ? sea : i === 4 || i === 8 ? blue : ice, i === 6 ? 10 : 0),
      )}
      {pin(0, 63, ink, 1.05)}
      {circle(0, 32, 9, paper, paper, 0)}
      {line("M-5 32L-1 36 6 28", sea, 3)}
    </>
  ),
  parcel: () => (
    <>
      {road("M-520 75H-253L-186 105H111L211 55H490", 13)}
      {trees(-185, 43, 3)}
      {shed(9, 88, ink, 0.98)}
      {van(72, 77, 0.53, sea)}
      {prism(-91, 92, 25, 16, 13, sea)}
      {prism(-136, 78, 25, 16, 13, warm)}
    </>
  ),
  approach: () => (
    <>
      {road("M-510 91H-63L60 30H510", 18)}
      {shed(111, 107, blue, 0.76)}
      {line("M-300 91H-63L33 43", ink, 4)}
      {line("M13 40L33 43 23 61", ink, 4)}
      {freight(-138, 91, 0.76)}
    </>
  ),
  limits: () => (
    <>
      {road("M-520 88H520", 22)}
      {line("M-92 82V25H92V82", glass, 7)}
      {line("M-91 25H91", warm, 7, "10 10")}
      {line("M0 39V85M-7 46L0 39 7 46M-7 78L0 85 7 78", ink, 4)}
      {freight(-151, 88, 0.8)}
    </>
  ),
  repair: () => (
    <>
      {line("M-490 92H490", rim, 6)}
      {line("M-93 89V21H96V89", glass, 5)}
      {repeat(8, (i) => line(`M${-84 + i * 22} 51l14-30`, warm, 11))}
      {line("M-103 18H107M-103 53H107", ink, 6)}
      {repeat(2, (i) =>
        at(
          i ? 136 : -136,
          89,
          <>
            {shape("M-14 0L0-44 14 0Z", warm)}
            {line("M-6-16H6", paper, 5)}
            {line("M-16 0H16", glass, 4)}
          </>,
        ),
      )}
    </>
  ),
  around: () => (
    <>
      <ellipse
        rx="187"
        ry="48"
        cy="63"
        stroke={sea}
        strokeWidth="3"
        strokeDasharray="4 7"
        fill={sea}
        fillOpacity=".09"
      />
      {office(-97, 80, 23, 30)}
      {trees(-66, 65, 2)}
      {pin(0, 70)}
      {shed(94, 83, sea, 0.65)}
    </>
  ),

  server: () => (
    <>
      {repeat(4, (i) => (
        <>
          {line(`M-490 ${15 + i * 29}H-211L-148 ${44 + i * 15}H-30`, i === 1 ? sea : rim, 2.5)}
          {line(`M30 ${44 + i * 15}H148L211 ${15 + i * 29}H490`, i === 2 ? ink : rim, 2.5)}
          {circle(-211, 15 + i * 29, 4, paper, blue)}
          {circle(211, 15 + i * 29, 4, paper, blue)}
        </>
      ))}
      {rack(-68, 81, blue, 3)}
      {rack(72, 81, sea, 3)}
      {rack(0, 110, ink, 5)}
    </>
  ),
  research: () => (
    <>
      {line("M-480 76H-182L-132 50H-15M15 50H132L182 76H480", rim, 3, "6 7")}
      {page(-107, 50, blue, 0.58)}
      {panel(84, 26, 47, 49, sea)}
      {line("M94 61L102 52L111 56L122 40", sea, 3)}
      {shape("M-49 90V28Q-49 21-42 21H-16L-6 32H41Q49 32 49 40V90Z", ink)}
      {panel(-34, 36, 68, 46, blue)}
      {shape("M-48 94L-55 54Q-56 49-49 49H50Q56 49 55 54L48 94Q47 100 39 100H-39Q-47 100-48 94Z", blue)}
      {shape("M-9 49H9V80L0 73L-9 80Z", paper)}
    </>
  ),
  workspaces: () => (
    <>
      {line("M-480 72H-181L-137 49H-54M54 49H137L181 72H480", rim, 3)}
      {avatar(-115, 49, sea, 0.68)}
      {avatar(115, 49, blue, 0.68)}
      {panel(-58, 17, 116, 85)}
      {line("M-56 35H56", ink)}
      {circle(-46, 26, 3, ink, ink, 0)}
      {circle(-35, 26, 3, sea, sea, 0)}
      {shape("M-46 46H-9V90H-46Z", ice)}
      {line("M-41 79L-32 66L-25 70L-16 56", sea, 3)}
      {line("M4 51H35M4 63H45M4 75H26", blue, 4)}
      {shape("M42 70L74 90L61 94L55 107Z", ink)}
    </>
  ),
  team: () => (
    <>
      {line("M-480 76H-213L-126 42 0 64 126 42 213 76H480", blue, 3)}
      {avatar(-216, 76, blue, 0.58)}
      {avatar(-126, 42, sea, 0.86)}
      {avatar(0, 64, ink, 1.42)}
      {avatar(126, 42, blue, 0.87)}
      {avatar(216, 76, sea, 0.58)}
    </>
  ),
  ledger: () => (
    <>
      {line("M-500 62H500", blue, 3)}
      {repeat(19, (i) => line(`M${(i - 9) * 44} 58v8`, blue, 2))}
      {line("M-132 62V22H-191M132 62V102H191", rim, 3)}
      {hub(-132, 62, sea)}
      {hub(132, 62)}
      {line("M-182 32h42M142 92h42", rim, 3)}
      {at(
        0,
        60,
        <>
          {circle(0, 0, 45, paper, ink, 4)}
          {repeat(12, (i) => (
            <g transform={`rotate(${30 * i})`}>{line("M0-38V-34", blue, 2.4)}</g>
          ))}
          {line("M-17-16L0 0 24-12", glass, 5)}
          {line("M0 0V27", warm, 2)}
          {circle(0, 0, 4, warm, ink, 2)}
        </>,
      )}
    </>
  ),
  policy: () => (
    <>
      {line("M-480 63H-40M40 63H480", rim, 3)}
      {repeat(3, (i) => (
        <g transform={`translate(${-170 - i * 62} 63)`}>
          {circle(0, 0, 16, paper, sea)}
          {line("M-7 0l5 5 9-11", sea, 3)}
        </g>
      ))}
      {repeat(3, (i) => circle(166 + i * 62, 63, 12, paper, blue))}
      <path d="M-65 12L-14 29V59Q-14 89-65 108Q-116 89-116 59V29Z" stroke={ink} strokeWidth="3" fill={ice} />
      {circle(-65, 58, 24, paper, ink, 8)}
      {line("M-40 58H90V81M66 58V74", ink, 10)}
    </>
  ),
  beacon: () => (
    <>
      {line("M-510 76H-246L-228 61-210 91-190 51-171 76H-93M93 76H180L197 43 219 93 237 76H500", blue, 3)}
      {repeat(3, (i) => (
        <g opacity={1 - i * 0.25}>
          {line(
            `M${-41 - i * 22} ${14 - i * 2}q${-24 - i * 9} 31 0 ${62 + i * 7}M${41 + i * 22} ${14 - i * 2}q${24 + i * 9} 31 0 ${62 + i * 7}`,
            blue,
            3,
          )}
        </g>
      ))}
      {radio(0, 103, ink)}
      {line("M-70 104H70", rim, 2)}
    </>
  ),
  triggers: () => (
    <>
      {line("M-480 61H-90Q-60 61-60 36T-30 11H88M-90 61Q-60 61-60 84T-30 107H88M-90 61H480", blue, 3)}
      {hub(-90, 61)}
      {hub(88, 11, sea)}
      {hub(88, 107)}
      {repeat(3, (i) => at(-192 + i * 18, 61, <rect x="-4" y="-13" width="8" height="26" rx="3" fill={sea} />))}
      {panel(-28, 44, 74, 34, ink)}
      {line("M-12 61H3M16 61H30", ink, 4)}
      {circle(10, 61, 6, paper, sea, 3)}
      {circle(162, 61, 21, paper, sea)}
      {line("M153 61l7 7 12-15", sea, 4)}
    </>
  ),
  rulebook: () => (
    <>
      {repeat(3, (i) => (
        <>
          {line(`M-370 ${26 + i * 34}H370`, rim, 4)}
          {at(
            [-91, 45, -28][i] ?? 0,
            26 + i * 34,
            <>
              {panel(-24, -12, 48, 24, i === 1 ? sea : ink)}
              {line("M-6-4V4M0-4V4M6-4V4", blue, 2)}
            </>,
          )}
        </>
      ))}
    </>
  ),
  pipeline: () => (
    <>
      {repeat(3, (i) => (
        <>
          {line(`M-440 ${23 + i * 37}H-108L-49 61H0`, [blue, sea, ink][i], 3)}
          {disk(-157 - 58 * Math.abs(i - 1), 26 + 37 * i, [blue, sea, ink][i], 0.38)}
        </>
      ))}
      {line("M0 61H490", sea, 4)}
      {disk(0, 86, ink, 1.3)}
      {repeat(3, (i) => line(`M${79 + i * 24} 51l10 10-10 10`, sea, 4))}
      {panel(193, 31, 96, 60, blue)}
      {line("M211 50h60M211 62h36M211 74h49", blue, 4)}
    </>
  ),
  refresh: () => (
    <>
      {line("M-450 59H-61M61 59H450", rim, 3, "6 9")}
      {line("M-47 60A47 47 0 0 1 36 30M19 30H36V13M47 60A47 47 0 0 1-36 90M-19 90H-36V107", ink, 5)}
      {disk(0, 72, sea, 0.67)}
    </>
  ),
  license: () => (
    <>
      {shape("M-330 46H330L303 64 330 82H-330L-303 64Z", blue, 0.25)}
      {page(-10, 59, ink, 1.13)}
      {shape("M12 80V112L25 103 38 112V80Z", sea)}
      {circle(25, 75, 18, paper, sea, 4)}
      {line("M18 75l5 5 10-11", ink, 3)}
    </>
  ),
  origin: () => (
    <>
      {line("M-434 36H-103L-42 64 22 32H420M-434 87H-103L-42 64 22 96H420", rim, 4)}
      {disk(-119, 46, ink, 0.68)}
      {disk(-119, 98, sea, 0.68)}
      {hub(-42, 64)}
      {prism(74, 105, 66, 66, 8, ink, ice)}
      {prism(74, 93, 66, 66, 8, blue, paper)}
      {prism(74, 81, 66, 66, 8, sea, ice)}
    </>
  ),
  api: () => (
    <>
      {line("M-515 34H-174L-143 65H-69M-515 88H-207L-168 49H-159M69 65H143L174 34H515M207 34L261 88H515", rim, 3)}
      {hub(-174, 34)}
      {hub(-207, 88, sea)}
      {hub(261, 88, sea)}
      {hub(174, 34)}
      {panel(-83, 12, 166, 96, ink)}
      {line("M-82 31H82", blue, 2)}
      {[-68, -58, -48].map((x) => (
        <g key={x}>{circle(x, 22, 3, blue, blue, 0)}</g>
      ))}
      {line("M-29 51L-52 70-29 89M29 51L52 70 29 89", ink, 7)}
      {line("M8 46L-8 94", sea, 6)}
    </>
  ),
  post: () => (
    <>
      {line("M-410 59H-88M83 59H420", blue, 4, "5 10")}
      {line("M-122 45L-108 59-122 73M132 45L146 59 132 73", ink, 4)}
      {panel(-67, 22, 134, 76, ink)}
      {line("M-64 25L0 73 64 25", ink, 4)}
      {line("M-63 95L-24 64M63 95L24 64", blue, 3)}
    </>
  ),
  python: () => (
    <>
      {line("M-440 43H-124Q-98 43-98 66V83Q-98 104-76 104H-8Q18 104 18 80V58Q18 41 36 41H62", ink, 12)}
      {line("M440 83H124Q98 83 98 63V37Q98 17 74 17H11Q-9 17-9 37V62Q-9 80-29 80H-55", warm, 12)}
    </>
  ),
  node: () => (
    <>
      {line("M-420 56H-119L-65 23 0 60 65 23 119 56H420M-119 56L-65 94 0 60 65 94 119 56", sea, 3)}
      {repeat(2, (i) => (
        <g transform={`scale(${i ? -1 : 1} 1)`}>
          {hub(65, 23, sea)}
          {hub(65, 94, sea)}
          {hub(119, 56)}
        </g>
      ))}
      {shape("M0 22L33 41V79L0 98-33 79V41Z", ink)}
      {line("M-15 76V44L15 76V44", paper, 5)}
    </>
  ),
  passport: () => (
    <>
      {shape("M-530 42H-81L-35 77H-530ZM530 42H81L35 77H530Z", blue, 0.17)}
      {line("M-420 20H-96L0 21 96 20H420", sea, 9)}
      {panel(-70, 24, 140, 84, ink)}
      {avatar(-34, 66, ink, 0.72)}
      {line("M2 50H50M2 63H38", blue, 4)}
      {line("M2 83H54", glass, 7, "1 9 2 9")}
      <rect x="-14" y="12" width="28" height="20" rx="4" fill={sea} />
    </>
  ),
  timeline: () => (
    <>
      {line("M-470 72H470", blue, 5)}
      {repeat(9, (i) => {
        const x = (i - 4) * 64;
        return (
          <>
            {line(`M${x} 72v${i % 2 ? -36 : 25}`, rim, 3)}
            {hub(x, 72, i === 4 ? warm : ink)}
            {line(`M${x - 13} ${i % 2 ? 34 : 99}h26`, sea, 5)}
          </>
        );
      })}
    </>
  ),
  balance: () => (
    <>
      {line("M-490 100H490", blue, 2)}
      {prism(-98, 100, 60, 60, 6, blue, ice)}
      {prism(98, 100, 60, 60, 6, sea, ice)}
      {office(-98, 84, 31, 43, ink)}
      {shed(103, 86, sea, 0.88)}
      {line("M-20 50H20L10 40M10 60L20 50M20 75H-20L-10 85M-10 65L-20 75", ink, 4)}
    </>
  ),
  inbox: () => (
    <>
      {line("M-420 47H-170L-120 77H-80M80 77H120L170 47H420", rim, 3, "6 7")}
      {at(
        0,
        0,
        <>
          {shape("M-97 70L-64 37H64L97 70V105H-97Z", blue)}
          {at(-24, 46, <g transform="rotate(-13)">{page(0, 0, sea, 0.79)}</g>)}
          {page(21, 48, ink, 0.92)}
          {shape("M-97 69H-35L-25 82H25L35 69H97V105H-97Z", ink)}
          {line("M-17 93H17", paper, 3)}
        </>,
      )}
    </>
  ),
  exports: () => (
    <>
      {line("M-470 82H-183L-122 53H-55M55 53H122L183 82H470", rim, 2)}
      {page(-129, 53, blue, 0.66)}
      {page(129, 53, sea, 0.66)}
      {panel(-69, 8, 138, 103, ink)}
      {line("M-51 26H4", ink, 5)}
      {line("M-51 37H-17", rim, 4)}
      {[17, 31, 23, 43].map((h, i) => (
        <rect key={h} x={-51 + i * 15} y={91 - h} width="10" height={h} rx="2" fill={i === 3 ? sea : blue} />
      ))}
      {circle(32, 75, 18, paper, ink, 9)}
      {line("M32 57A18 18 0 0 1 50 75", warm, 9)}
    </>
  ),
  timetable: () => (
    <>
      {line("M-440 58H440", blue, 3)}
      {repeat(11, (i) => circle((i - 5) * 54, 58, 5, paper, blue, 2))}
      {panel(-53, 16, 106, 88, ink)}
      {line("M-53 40H53M-31 9V25M31 9V25", ink, 5)}
      {repeat(3, (j) => repeat(5, (i) => circle(-36 + i * 18, 53 + j * 18, 4, blue, blue, 0)))}
      {circle(50, 81, 26, paper, sea, 4)}
      {line("M50 68V81L61 86", glass, 4)}
    </>
  ),
  locator: () => (
    <>
      {line("M-510 45H-209L-132 90-32 31M32 25L188 91 276 35H510M-240 101L-123 33-25 85M107 94L169 44", rim, 4)}
      {circle(-15, 49, 39, ice, ink, 6)}
      {line("M14 78L47 109", ink, 10)}
      {pin(-15, 67, sea, 0.84)}
    </>
  ),
};
export type PanoramaKind = keyof typeof diagrams;
export function Panorama({ kind, compact = false }: { kind: PanoramaKind; compact?: boolean }) {
  return (
    <div className={compact ? s.strip : s.headerArt} aria-hidden="true" data-panorama={kind}>
      <svg
        className={s.panorama}
        viewBox="-160 0 320 120"
        data-scene={kind}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        focusable="false"
      >
        <title>Городская логистика</title>
        {diagrams[kind]()}
      </svg>
    </div>
  );
}
