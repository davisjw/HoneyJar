/** Bank ids are capped so one wild id cannot blow past the indexed column. */
export const EXTERNAL_ID_MAX = 255;

/**
 * Cap a bank id at `max` UTF-16 units without splitting a surrogate pair.
 * `String.slice` can leave a lone high surrogate when the cut lands inside
 * an emoji or other non-BMP character.
 */
export function clipExternalId(value: string, max = EXTERNAL_ID_MAX): string {
  if (value.length <= max) return value;
  let end = max;
  const last = value.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return value.slice(0, end);
}
