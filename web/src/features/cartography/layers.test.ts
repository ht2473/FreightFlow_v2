import { expect, it } from "vitest";
import { bounds, readLayer } from "./layers";

it("учитывает кавычки, разделитель и десятичную запятую", () => {
  const data = readLayer("a.csv", 'name;lon;lat\n"Центр; А";37,4;55,5');
  expect(bounds(data)).toEqual([
    [37.4, 55.5],
    [37.4, 55.5],
  ]);
  expect(data.features[0]?.properties?.name).toBe("Центр; А");
});
it("читает геометрию KML без разметки и сетевых ссылок", () => {
  expect(
    bounds(
      readLayer(
        "a.kml",
        "<kml><Placemark><LineString><coordinates>37,55,0 38,56,0</coordinates></LineString></Placemark></kml>",
      ),
    ),
  ).toEqual([
    [37, 55],
    [38, 56],
  ]);
});
it("отклоняет отсутствующую координату и незамкнутый контур", () => {
  expect(() => readLayer("a.csv", "lon,lat\n37,")).toThrow();
  expect(() =>
    readLayer(
      "a.geojson",
      JSON.stringify({
        features: [
          {
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [1, 2],
                  [3, 4],
                  [5, 6],
                  [1, 1],
                ],
              ],
            },
          },
        ],
      }),
    ),
  ).toThrow();
});
