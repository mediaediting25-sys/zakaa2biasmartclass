import { expect, it } from "vitest";
import { audienceRoles, isMessageImageInOwnFolder, messageAudiences, messageImagePath, messageKinds, recipientCanSeeMessages, recipientLabel } from "./admin-messages";

it("maps each audience to the roles that should see it", () => {
  expect(audienceRoles("teachers")).toEqual(["teacher"]);
  expect(audienceRoles("students")).toEqual(["student"]);
  expect(audienceRoles("parents")).toEqual(["parent"]);
  expect(audienceRoles("all")).toContain("teacher");
  expect(audienceRoles("all")).toContain("student");
  expect(audienceRoles("all")).toContain("parent");
  expect(audienceRoles("user")).toEqual([]);
});

it("keeps the known audiences and kinds stable for the database check constraints", () => {
  expect(messageAudiences).toEqual(["teachers", "students", "parents", "all", "user"]);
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

it("only offers private messages to accounts that have a dashboard showing them", () => {
  expect(recipientCanSeeMessages(["student"])).toBe(true);
  expect(recipientCanSeeMessages(["parent", "student"])).toBe(true);
  expect(recipientCanSeeMessages(["admin"])).toBe(false);
  expect(recipientCanSeeMessages([])).toBe(false);
});

it("labels a recipient by name and email", () => {
  expect(recipientLabel({ full_name: " Sara ", email: "s@x.com" })).toBe("Sara <s@x.com>");
  expect(recipientLabel({ full_name: null, email: "s@x.com" })).toBe("<s@x.com>");
});
