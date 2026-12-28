import Link from 'next/link';

/** Shown after signing up, in place of the form. */
export default function CheckEmail({ email, children }: { email: string; children: React.ReactNode }) {
    return (
        <div role="status">
            <h2 className="text-title-2">Check your email</h2>
            <p className="mt-2 break-words text-label-2">We sent a link to {email}. {children}</p>
            <p className="mt-3 text-callout text-label-2">Nothing after a few minutes? Look in spam, or ask for a new link on the <Link href="/login" className="link">sign-in page</Link>.</p>
        </div>
    );
}
