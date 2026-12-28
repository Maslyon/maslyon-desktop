/** Compares versions such as 1.10.0 and 1.9.2: above 0 when a is newer. */
export const compare = (a: string, b: string) => {
  const parts = (version: string) => version.split(/[.+~-]/).map((n) => parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
};
