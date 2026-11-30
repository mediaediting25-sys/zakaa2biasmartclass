import { expect, it } from "vitest";
import { audienceRoles, isMessageImageInOwnFolder, messageAudiences, messageImagePath, messageKinds } from "./admin-messages";

it("maps each audience to the roles that should see it", () => {
  expect(audienceRoles("teachers")).toEqual(["teacher"]);
  expect(audienceRoles("students")).toEqual(["student"]);
  expect(audienceRoles("parents")).toEqual(["parent"]);
  expect(audienceRoles("all")).toContain("teacher");
  expect(audienceRoles("all")).toContain("student");
  expect(audienceRoles("all")).toContain("parent");
});

it("keeps the known audiences and kinds stable for the database check constraints", () => {
  expect(messageAudiences).toEqual(["teachers", "students", "parents", "all"]);
  expect(messageKinds).toEqual(["news", "update", "warning", "reward"]);
});

it("stores message images inside the message's own folder", () => {
  const id = "0f3b2f4c-1234-4cde-8f90-abcdef123456";
  const path = messageImagePath(id, "صورة أولى!.png");
  expect(path.startsWith(`${id}/`)).toBe(true);
  expect(isMessageImageInOwnFolder(id, path)).toBe(true);
  expect(isMessageImageInOwnFolder(id, `other-folder/${path}`)).toBe(false);
  expect(isMessageImageInOwnFolder(id, null)).toBe(true);
});
