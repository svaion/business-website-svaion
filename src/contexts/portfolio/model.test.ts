import { describe, expect, it } from "vitest";
import { DomainError } from "../shared/invariant";
import { defineProjectContent } from "./model";

const photo = "/photos/00000000-0000-4000-8000-000000000000.webp";
const complete = { title: "Ordering system", summary: "Takes orders.", tags: ["Web"], link: "https://example.com", photo, status: "published" };

describe("Portfolio", () => {
  it("publishes only a project with a title, a description, and a photo", () => {
    expect(defineProjectContent(complete).status).toBe("published");
    for (const missing of ["title", "summary", "photo"]) {
      expect(() => defineProjectContent({ ...complete, [missing]: " " })).toThrow(DomainError);
    }
  });

  it("lets a draft be nothing but a title", () => {
    expect(defineProjectContent({ title: " Portal " })).toEqual({ title: "Portal", summary: "", tags: [], link: "", photo: "", status: "draft" });
    expect(() => defineProjectContent({})).toThrow("Give the project a title.");
  });

  it("links only to web addresses", () => {
    for (const link of ["javascript:alert(1)", "example.com", "https://", "data:text/html,hi"]) {
      expect(() => defineProjectContent({ ...complete, link })).toThrow(DomainError);
    }
  });

  it("shows only photos the service stored", () => {
    for (const bad of ["https://elsewhere.com/a.png", "/photos/../auth.json", "/photos/a.svg"]) {
      expect(() => defineProjectContent({ ...complete, photo: bad })).toThrow(DomainError);
    }
  });

  it("drops blank and repeated tags, and limits how many there are", () => {
    expect(defineProjectContent({ ...complete, tags: ["Web", " Web ", "", 7] }).tags).toEqual(["Web"]);
    expect(() => defineProjectContent({ ...complete, tags: ["1", "2", "3", "4", "5", "6"] })).toThrow(DomainError);
  });
});
