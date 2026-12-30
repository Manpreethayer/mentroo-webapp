import { AGREEMENT_VERSION } from '@mentroo/shared/constants';
import settings from './legal-config.json';

export const LEGAL = { ...settings, version: AGREEMENT_VERSION };

export function contactEmail(subject: string) {
  return `mailto:${LEGAL.support}?subject=${encodeURIComponent(subject)}`;
}
