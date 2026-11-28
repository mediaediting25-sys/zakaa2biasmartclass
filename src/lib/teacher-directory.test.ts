import { describe, expect, it } from "vitest";
import { GOVERNORATES, filterTeachers, governorateLabel } from "./teacher-directory";

const t = (id: string, o = false, p = false, c = false) => ({ teacher_id: id, teaches_online: o, teaches_in_person: p, teaches_at_center: c });
const teachers = [t("a", true), t("b", false, true), t("c", true, false, true), t("d")];
const centers = [
  { id: "1", teacher_id: "c", name: "X", address: "addr", governorate: "giza" },
  { id: "2", teacher_id: "b", name: "Y", address: "addr", governorate: "cairo" },
];

describe("teacher directory", () => {
  it("has 27 unique governorates", () => {
    expect(GOVERNORATES).toHaveLength(27);
    expect(new Set(GOVERNORATES.map((g) => g.key)).size).toBe(27);
    expect(governorateLabel("giza", "ar")).toBe("الجيزة");
    expect(governorateLabel("giza", "en")).toBe("Giza");
  });
  it("filters by mode", () => {
    expect(filterTeachers(teachers, centers, "online", null).map((x) => x.teacher_id)).toEqual(["a", "c"]);
    expect(filterTeachers(teachers, centers, "in_person", null).map((x) => x.teacher_id)).toEqual(["b"]);
    expect(filterTeachers(teachers, centers, "center", null).map((x) => x.teacher_id)).toEqual(["c"]);
  });
  it("filters by governorate through the teacher's centers", () => {
    expect(filterTeachers(teachers, centers, null, "cairo").map((x) => x.teacher_id)).toEqual(["b"]);
    expect(filterTeachers(teachers, centers, "online", "cairo")).toEqual([]);
    expect(filterTeachers(teachers, centers, null, null)).toHaveLength(4);
  });
});
