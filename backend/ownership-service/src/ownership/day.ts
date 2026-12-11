/** Today, "2024-03-18", in UTC: the server's day. */
export const today = (): string => new Date().toISOString().slice(0, 10);

/** Later than tomorrow, UTC: the user's today may be a day ahead of it. */
export const isFuture = (day: string): boolean => {
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return day > tomorrow.toISOString().slice(0, 10);
};
