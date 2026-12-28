import { describe, expect, it } from "vitest";
import { scaleBar } from "../map/exportImage";
import { type Draft, draftFeatures, fromFeature, geometryProblem, putVertex, shapeFeature } from "./sketch";

const shape: Draft = {
  kind: "Polygon",
  name: "Терминал",
  vertices: [
    [37.1, 55.7],
    [37.2, 55.7],
    [37.3, 55.8],
  ],
};
describe("Редактор картографии", () => {
  it("замыкает контур и повторно открывает его без лишней вершины", () => {
    expect(geometryProblem(shape)).toBe("");
    const feature = shapeFeature(shape);
    expect(fromFeature(feature)).toEqual(shape);
    expect(draftFeatures(shape).features).toHaveLength(4);
  });
  it("не изменяет исходные координаты при правке вершины", () => {
    const edited = putVertex({ ...shape, move: 1 }, [37.2, 55.6]);
    expect(edited.vertices[1]).toEqual([37.2, 55.6]);
    expect(shape.vertices[1]).toEqual([37.2, 55.7]);
    expect(edited.undo?.[0]).toEqual(shape.vertices);
    expect(edited.move).toBeUndefined();
  });
  it("проверяет самопересечение, вырожденный полигон и выход за рамку", () => {
    expect(
      geometryProblem({
        ...shape,
        vertices: [
          [37, 55],
          [38, 56],
          [37, 56],
          [38, 55],
        ],
      }),
    ).toContain("пересекает");
    expect(
      geometryProblem({
        ...shape,
        vertices: [
          [37, 55],
          [38, 55],
          [38.5, 55],
        ],
      }),
    ).toContain("прямой");
    expect(geometryProblem(putVertex(shape, [37, 57]))).toContain("пределах");
  });
  it("не теряет отверстия и высоту при импорте, оставляя такие объекты только для просмотра", () => {
    expect(
      fromFeature({ type: "Feature", geometry: { type: "Point", coordinates: [37, 55, 120] }, properties: {} }),
    ).toBeUndefined();
    expect(
      fromFeature({ type: "Feature", geometry: { type: "Polygon", coordinates: [[], []] }, properties: {} }),
    ).toBeUndefined();
  });
  it("подбирает длину масштабной линейки для узкой карты", () => {
    expect(scaleBar(4, 110)).toEqual({ width: 50, text: "200 м" });
    expect(scaleBar(30, 120)?.text).toBe("2 км");
    expect(scaleBar(0, 100)).toBeNull();
  });
});
