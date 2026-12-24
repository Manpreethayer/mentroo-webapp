import { fitsText } from './text';

export const textLimit = (limit: number) =>
  [(value: string) => fitsText(value, limit), `Use at most ${limit} characters.`] as const;
