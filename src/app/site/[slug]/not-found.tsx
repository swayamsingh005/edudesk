import Link from 'next/link';

export default function SiteNotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-5">
      <div className="max-w-md text-center">
        <h1 className="text-[22px] font-semibold text-navy-900">This website is not available</h1>
        <p className="mt-2 text-[14.5px] text-muted">
          The address may be wrong, or the institute has not published its site yet.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-[8px] bg-navy-900 px-4 py-2.5 text-[14px] font-medium text-white hover:bg-navy-800"
        >
          Go to EduDesk
        </Link>
      </div>
    </div>
  );
}
