/** Convert camelCase, snake_case, or kebab-case identifiers to title case. */
export const toTitleCase = (value: string): string => {
  if (!value) return '';
  return value
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]/g, ' ')
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

/** Strip a repeated edge character from both ends without a backtracking regex. */
export const trimEdgeChar = (value: string, char: string): string => {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === char) start += 1;
  while (end > start && value[end - 1] === char) end -= 1;
  return value.slice(start, end);
};
