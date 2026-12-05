import { Logo } from '@/components/logo';

/** A page with one thing to say: not found, or something broke. */
export function MessagePage({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="px-6 py-4">
        <Logo />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-24 text-center">
        <h1 className="font-heading font-medium text-3xl tracking-tight">{title}</h1>
        <p className="max-w-md text-muted-foreground">{message}</p>
        <div className="mt-4 flex gap-2">{children}</div>
      </main>
    </div>
  );
}
