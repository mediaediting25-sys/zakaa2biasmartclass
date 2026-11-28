import { describe, expect, it } from "vitest";
import { GOVERNORATES, centerKeyOf, filterTeachers, governorateLabel, groupCenters, listAreas, normalizeText } from "./teacher-directory";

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

  const ac = [
    { id: "1", teacher_id: "a", name: "الحياة", address: "ش 1", governorate: "giza", area: "حدائق أكتوبر" },
    { id: "2", teacher_id: "b", name: "الحياة ", address: "ش 1", governorate: "giza", area: "حدائق اكتوبر" },
    { id: "3", teacher_id: "c", name: "النور", address: "ش 2", governorate: "giza", area: "الهرم" },
    { id: "4", teacher_id: "c", name: "النور", address: "ش 3", governorate: "cairo", area: "مدينة نصر" },
    { id: "5", teacher_id: "d", name: "بدون", address: "ش 4", governorate: "cairo" },
  ];
  it("normalizes Arabic spelling variants", () => {
    expect(normalizeText(" حدائق  أكتوبر ")).toBe(normalizeText("حدائق اكتوبر"));
    expect(normalizeText("مدرسة")).toBe(normalizeText("مدرسه"));
  });
  it("lists distinct areas per governorate and ignores empty ones", () => {
    expect(listAreas(ac, "giza")).toEqual(["الهرم", "حدائق أكتوبر"]);
    expect(listAreas(ac, "cairo")).toEqual(["مدينة نصر"]);
    expect(listAreas(ac, null)).toHaveLength(3);
  });
  it("merges the same center typed by two teachers", () => {
    const g = groupCenters(ac, "giza", null);
    expect(g).toHaveLength(2);
    expect(g.find((x) => x.name === "الحياة")?.teacherIds).toEqual(["a", "b"]);
    expect(groupCenters(ac, "giza", "الهرم").map((x) => x.name)).toEqual(["النور"]);
  });
  it("filters teachers by area and by one specific center", () => {
    const ts = [t("a", true), t("b"), t("c"), t("d"), t("e")];
    expect(filterTeachers(ts, ac, null, "giza", "حدائق اكتوبر").map((x) => x.teacher_id)).toEqual(["a", "b"]);
    expect(filterTeachers(ts, ac, null, null, "الهرم").map((x) => x.teacher_id)).toEqual(["c"]);
    expect(filterTeachers(ts, ac, null, "cairo", "الهرم")).toEqual([]);
    const firstCenter = ac[0];
    if (!firstCenter) throw new Error("Missing test center");
    const key = centerKeyOf(firstCenter);
    expect(filterTeachers(ts, ac, null, "giza", null, key).map((x) => x.teacher_id)).toEqual(["a", "b"]);
    expect(filterTeachers(ts, ac, "online", "giza", null, key).map((x) => x.teacher_id)).toEqual(["a"]);
  });
});
