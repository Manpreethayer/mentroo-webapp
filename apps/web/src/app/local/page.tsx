import type { Metadata } from 'next';
import { LocalHome } from '@/components/local/local-home';

export const metadata: Metadata = { title: 'On this device' };

export default function LocalPage() {
  return <LocalHome />;
}
