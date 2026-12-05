import Link from 'next/link';
import { MessagePage } from '@/components/message-page';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <MessagePage title="Page not found" message="Check the link, or start from the home page.">
      <Button asChild>
        <Link href="/">Home</Link>
      </Button>
    </MessagePage>
  );
}
