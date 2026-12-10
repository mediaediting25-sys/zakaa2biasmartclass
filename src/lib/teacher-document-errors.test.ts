import assert from "node:assert/strict";
import { describe, it } from "vitest";

import { attemptsLabel, errorText } from "./teacher-document-errors.server";

describe("teacher document failure messages", () => {
  it("shows Error messages and object message/error fields", () => {
    assert.equal(errorText(new Error("فشل التحليل")), "فشل التحليل");
    assert.equal(errorText({ message: "انتهت المهلة" }), "انتهت المهلة");
    assert.equal(errorText({ error: "تعذر تحميل الملف" }), "تعذر تحميل الملف");
  });

  it("serializes an error object when it has no message field", () => {
    assert.equal(errorText({ code: "PARSE_FAILED" }), '{"code":"PARSE_FAILED"}');
  });

  it("uses correct Arabic forms for attempt counts", () => {
    assert.equal(attemptsLabel(1), "مرة واحدة");
    assert.equal(attemptsLabel(2), "مرتين");
    assert.equal(attemptsLabel(3), "3 مرات");
    assert.equal(attemptsLabel(10), "10 مرات");
    assert.equal(attemptsLabel(11), "11 مرة");
  });
});