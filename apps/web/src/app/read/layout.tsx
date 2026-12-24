import { FEATURES } from '@mentroo/shared/constants';
import { notFound } from 'next/navigation';

export default function Layout({ children }: { children: React.ReactNode }) {
  if (!FEATURES.books) notFound();
  return children;
}
