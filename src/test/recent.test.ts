import { selectRecentItems } from "../recent";

describe("selectRecentItems", () => {
  const cutoff = new Date("2026-12-20T00:00:00Z");

  it("keeps only recent items", () => {
    const items = [
      { id: "new", isoDate: "2026-12-22T10:00:00.000Z" },
      { id: "old", isoDate: "2026-12-19T10:00:00.000Z" },
      { id: "at-cutoff", isoDate: "2026-12-20T00:00:00.000Z" },
      { id: "undated" },
    ];

    expect(selectRecentItems(items, cutoff).map(({ id }) => id)).toEqual([
      "new",
      "at-cutoff",
    ]);
  });

  it("falls back to the newest item when none are recent", () => {
    const items = [
      { id: "older", isoDate: "2026-12-10T10:00:00.000Z" },
      { id: "newest", isoDate: "2026-12-18T10:00:00.000Z" },
      { id: "invalid", isoDate: "not a date" },
      { id: "undated" },
    ];

    expect(selectRecentItems(items, cutoff).map(({ id }) => id)).toEqual([
      "newest",
    ]);
  });

  it("returns nothing when no item has a date", () => {
    expect(selectRecentItems([{}, { isoDate: undefined }], cutoff)).toEqual([]);
  });
});
