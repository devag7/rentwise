import type { Metadata } from 'next';
import UseLink from './UseLink';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false, follow: false } };

export default function LinkPage() {
    return (
        <div className="min-h-dvh bg-surface-2 pb-20 pt-22 sm:pt-26">
            <div className="mx-auto w-full max-w-sm px-5">
                <div className="card p-7 sm:p-8"><UseLink /></div>
            </div>
        </div>
    );
}
