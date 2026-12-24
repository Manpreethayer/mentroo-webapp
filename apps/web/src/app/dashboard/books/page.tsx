import { FEATURES } from '@mentroo/shared/constants';
import { notFound } from 'next/navigation';
import { BookLibrary } from '@/components/books/book-library';

export default function BooksPage() {
  if (!FEATURES.books) notFound();
  return <BookLibrary />;
}
