import { BadRequestException } from "@nestjs/common";
import {
  UNASSIGNED_OWNER_ID,
  ownerFilterCacheKey,
  parseOwnerIdsParam,
} from "./owner-filter.util";

describe("owner-filter.util", () => {
  const alice = "11111111-1111-4111-8111-111111111111";
  const bob = "22222222-2222-4222-8222-222222222222";

  it("returns undefined for absent or blank input", () => {
    expect(parseOwnerIdsParam(undefined)).toBeUndefined();
    expect(parseOwnerIdsParam("")).toBeUndefined();
    expect(parseOwnerIdsParam("   ")).toBeUndefined();
  });

  it("parses UUIDs and unassigned sentinel, deduplicating case-insensitively", () => {
    expect(
      parseOwnerIdsParam(`${alice.toUpperCase()}, ${bob}, ${alice}, unassigned`),
    ).toEqual({
      ownerIds: [alice, bob],
      includeUnassigned: true,
    });
  });

  it("parses unassigned alone", () => {
    expect(parseOwnerIdsParam(UNASSIGNED_OWNER_ID)).toEqual({
      ownerIds: [],
      includeUnassigned: true,
    });
  });

  it("rejects malformed UUIDs", () => {
    expect(() => parseOwnerIdsParam("not-a-uuid")).toThrow(BadRequestException);
    expect(() => parseOwnerIdsParam(`${alice},bad`)).toThrow(
      BadRequestException,
    );
  });

  it("builds stable cache keys independent of input order", () => {
    const a = parseOwnerIdsParam(`${bob},${alice},unassigned`);
    const b = parseOwnerIdsParam(`unassigned,${alice},${bob}`);
    expect(ownerFilterCacheKey(a)).toBe(ownerFilterCacheKey(b));
    expect(ownerFilterCacheKey(undefined)).toBe("");
  });
});
