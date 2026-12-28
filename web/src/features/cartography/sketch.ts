import type { Feature, FeatureCollection, Position } from "geojson";
export const kinds = { Point: "Точка", LineString: "Линия", Polygon: "Полигон" };
export type Vertex = [number, number];
export type Sketch = { kind: keyof typeof kinds; name: string; vertices: Vertex[] };
export type Draft = Sketch & { move?: number; index?: number; undo?: Vertex[][] };
export const limit = 250;

export function editVertices(d: Draft, vertices: Vertex[]): Draft {
  return { ...d, move: undefined, vertices, undo: [...(d.undo ?? []).slice(-19), d.vertices] };
}

export function putVertex(d: Draft, p: Vertex): Draft {
  if (d.kind === "Point") return editVertices(d, [p]);
  if (d.move !== undefined)
    return editVertices(
      d,
      d.vertices.map((v, i) => (i === d.move ? p : v)),
    );
  if (d.vertices.length >= limit) return d;
  return editVertices(d, [...d.vertices, p]);
}

function side([a, b]: Vertex, [c, d]: Vertex, [x, y]: Vertex) {
  const value = (c - a) * (y - b) - (d - b) * (x - a);
  return Math.abs(value) < 1e-14 ? 0 : Math.sign(value);
}
function crosses(a: Vertex, b: Vertex, c: Vertex, d: Vertex) {
  if (
    Math.max(a[0], b[0]) < Math.min(c[0], d[0]) ||
    Math.max(c[0], d[0]) < Math.min(a[0], b[0]) ||
    Math.max(a[1], b[1]) < Math.min(c[1], d[1]) ||
    Math.max(c[1], d[1]) < Math.min(a[1], b[1])
  )
    return false;
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}
export function geometryProblem({ kind, vertices }: Sketch) {
  const min = { Point: 1, LineString: 2, Polygon: 3 }[kind];
  if (vertices.length < min) return kind === "Point" ? "Укажите точку на карте" : `Минимум вершин · ${min}`;
  if (vertices.length > limit) return "До 250 вершин на объект";
  if (vertices.some(([x, y]) => !(x >= 36.3 && x <= 39 && y >= 54.9 && y <= 56.55)))
    return "Вершины должны быть в пределах карты";
  if (vertices.some((v, i) => i > 0 && v[0] === vertices[i - 1]?.[0] && v[1] === vertices[i - 1]?.[1]))
    return "Соседние вершины совпадают";
  if (kind !== "Polygon") return "";
  if (new Set(vertices.map((v) => v.join(","))).size !== vertices.length)
    return "Удалите повторную вершину. Контур замкнётся автоматически";
  const path = [...vertices, ...vertices.slice(0, 1)];
  for (const [i, a] of vertices.entries()) {
    const b = path[i + 1];
    if (!b) continue;
    for (let j = i + 2; j < vertices.length; j++) {
      if (i === 0 && j === vertices.length - 1) continue;
      const c = path[j],
        d = path[j + 1];
      if (c && d && crosses(a, b, c, d)) return "Контур пересекает сам себя";
    }
  }
  const first = vertices[0],
    second = vertices[1];
  if (first && second && vertices.every((v) => !side(first, second, v))) return "Контур лежит на одной прямой";
  return "";
}

export function shapeFeature({ kind, name, vertices }: Sketch): Feature {
  const base = { type: "Feature" as const, properties: { name } };
  if (kind === "Point" && vertices[0]) return { ...base, geometry: { type: "Point", coordinates: vertices[0] } };
  if (kind === "Polygon" && vertices.length >= 3)
    return { ...base, geometry: { type: "Polygon", coordinates: [[...vertices, ...vertices.slice(0, 1)]] } };
  return { ...base, geometry: { type: "LineString", coordinates: vertices } };
}

export function draftFeatures(d?: Draft): FeatureCollection {
  const features: Feature[] = [];
  if (d) {
    if (d.vertices.length >= 2) features.push(shapeFeature(d));
    for (const [i, v] of d.vertices.entries()) {
      features.push({
        type: "Feature",
        properties: { name: `Вершина ${i + 1}`, selected: i === d.move },
        geometry: { type: "Point", coordinates: v },
      });
    }
  }
  return { type: "FeatureCollection", features };
}
export function fromFeature(f?: Feature): Sketch | undefined {
  if (!f) return;
  const g = f.geometry;
  if (g.type !== "Point" && g.type !== "LineString" && g.type !== "Polygon") return;
  if (g.type === "Polygon" && g.coordinates.length !== 1) return;
  const points: Position[] =
    g.type === "Point"
      ? [g.coordinates]
      : g.type === "LineString"
        ? g.coordinates
        : (g.coordinates[0]?.slice(0, -1) ?? []);
  if (points.length > limit || points.some((p) => p.length !== 2)) return;
  return { kind: g.type, name: String(f.properties?.name ?? ""), vertices: points.map((p) => [p[0] ?? 0, p[1] ?? 0]) };
}

export function downloadLayer(data: FeatureCollection) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/geo+json" }));
  link.download = "FreightFlow.geojson";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
