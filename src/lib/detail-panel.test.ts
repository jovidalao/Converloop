import { beforeEach, describe, expect, it } from "vitest";
import {
  backDetail,
  closeDetail,
  dropDetail,
  getDetailState,
  openDetail,
} from "./detail-panel";

describe("detail panel stack", () => {
  beforeEach(closeDetail);

  it("replaces from the page, stacks from inside, and goes back one step", () => {
    openDetail("turn:1:correction");
    openDetail("reply:1");
    expect(getDetailState().stack).toEqual(["reply:1"]);
    openDetail("lookup", { nested: true });
    openDetail("lookup", { nested: true });
    expect(getDetailState().stack).toEqual(["reply:1", "lookup"]);
    backDetail();
    expect(getDetailState().stack).toEqual(["reply:1"]);
    backDetail();
    expect(getDetailState().stack).toEqual([]);
  });

  it("closes when the source message goes away, keeping an unrelated lookup", () => {
    openDetail("reply:1");
    openDetail("lookup", { nested: true });
    dropDetail("reply:1");
    expect(getDetailState().stack).toEqual(["lookup"]);
    dropDetail("reply:1");
    dropDetail("lookup");
    expect(getDetailState().stack).toEqual([]);
  });

  it("only a keyboard open asks for focus", () => {
    openDetail("reply:1");
    expect(getDetailState().focus).toBe(false);
    openDetail("reply:1", { focus: true });
    expect(getDetailState().focus).toBe(true);
  });
});
