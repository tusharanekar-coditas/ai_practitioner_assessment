import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-muted-foreground">
        That page does not exist.{' '}
        <Link className="underline" to="/">
          Go to the home page
        </Link>
        .
      </p>
    </section>
  );
}
