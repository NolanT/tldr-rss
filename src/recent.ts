type DatedItem = { isoDate?: string };

/** Items since `cutoff`, or the newest issue if none are recent (TLDR pauses over holidays). */
export const selectRecentItems = <T extends DatedItem>(
  items: T[],
  cutoff: Date,
): T[] => {
  const dated = items.filter(
    (item) => item.isoDate && !isNaN(Date.parse(item.isoDate)),
  );
  const time = (item: T) => Date.parse(item.isoDate as string);
  const recent = dated.filter((item) => time(item) >= cutoff.getTime());
  if (recent.length > 0 || dated.length === 0) return recent;
  return [...dated].sort((a, b) => time(b) - time(a)).slice(0, 1);
};
