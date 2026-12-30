import Link from 'next/link';

export default function SitePage() {
  return (
    <div className="grid gap-3">
      <h1 className="text-lg font-semibold">Example site</h1>
      <p>Its content is what one public endpoint of the API gives, and nothing more.</p>
      <Link className="underline" href="/site/list/1">
        Read the content
      </Link>
    </div>
  );
}
