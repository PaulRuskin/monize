import { BadRequestException } from "@nestjs/common";
import { tr } from "../i18n/translate";

/**
 * Reserved sentinel in `ownerIds` query parameters representing accounts with
 * zero ownership rows.
 */
export const UNASSIGNED_OWNER_ID = "unassigned";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ParsedOwnerFilter {
  ownerIds: string[];
  includeUnassigned: boolean;
}

/**
 * Parse a comma-separated `ownerIds` query string (UUIDs and/or `"unassigned"`).
 * Returns `undefined` when absent or empty so unfiltered paths stay inert.
 */
export function parseOwnerIdsParam(
  raw: string | undefined,
): ParsedOwnerFilter | undefined {
  if (!raw || raw.trim() === "") return undefined;
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return undefined;

  const ownerIds: string[] = [];
  const seen = new Set<string>();
  let includeUnassigned = false;

  for (const part of parts) {
    if (part.toLowerCase() === UNASSIGNED_OWNER_ID) {
      includeUnassigned = true;
      continue;
    }
    if (!UUID_REGEX.test(part)) {
      throw new BadRequestException(
        tr(
          "errors.params.mustBeCsvUuids",
          'The value of "ownerIds" must be a comma-separated list of UUIDs',
          { param: "ownerIds" },
        ),
      );
    }
    const lower = part.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      ownerIds.push(lower);
    }
  }

  return { ownerIds, includeUnassigned };
}

/**
 * Canonical cache-key suffix for a parsed owner filter (empty string when
 * unfiltered).
 */
export function ownerFilterCacheKey(
  filter: ParsedOwnerFilter | undefined,
): string {
  if (!filter) return "";
  const sorted = [...filter.ownerIds].sort();
  if (filter.includeUnassigned) sorted.push(UNASSIGNED_OWNER_ID);
  return sorted.join(",");
}
