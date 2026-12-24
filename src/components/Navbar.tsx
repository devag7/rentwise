'use client'

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import { Heart, List, X } from '@phosphor-icons/react';
import { getClient } from '@/utils/supabase/lazy';
import { savedHref, useSavedFlats } from '@/utils/savedFlats';
import { useAppContext } from '@/components/providers/AppContext';

const LINKS = [
    { href: '/properties', label: 'Flats' },
    { href: '/bangalore/rent', label: 'Areas' },
    { href: '/insights', label: 'Rent index' },
    { href: '/list-your-flat', label: 'List your flat' },
];

export default function Navbar() {
    const router = useRouter();
    const pathname = usePathname();
    const { user, role, isLoading } = useAppContext();
    const [isOpen, setIsOpen] = useState(false);
    const saved = useSavedFlats();

    // Close the menu on navigation and on Escape.
    const [lastPath, setLastPath] = useState(pathname);
    if (pathname !== lastPath) {
        setLastPath(pathname);
        setIsOpen(false);
    }
    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen]);

    const handleLogout = async () => {
        await (await getClient()).auth.signOut();
        router.push('/');
    };

    const isActive = (href: string) => pathname === href || pathname?.startsWith(`${href}/`);
    const linkCls = (href: string) =>
        `px-2.5 py-1.5 text-callout underline-offset-[0.4em] decoration-accent decoration-[3px] ${isActive(href) ? 'font-semibold underline' : 'hover:underline'}`;
    const mobileCls = (href: string) => `flex min-h-12 items-center text-title-3 decoration-accent decoration-4 underline-offset-4 ${isActive(href) ? 'underline' : ''}`;

    // Shown once there is something to come back to.
    const savedLink = saved.length > 0 && !(user && role === 'tenant') && (
        <Link href={savedHref(saved)} prefetch={false} aria-label={`Saved flats: ${saved.length}`} className="flex h-11 min-w-11 items-center justify-center gap-1 rounded-[var(--radius-control)] px-1.5 text-callout font-semibold num hover:bg-fill">
            <Heart size={22} weight="fill" aria-hidden />{saved.length}
        </Link>
    );

    const accountLinks = (mobile: boolean) => {
        const cls = mobile ? mobileCls : linkCls;
        if (isLoading) return null;
        if (!user) return <Link href="/login" className={cls('/login')}>Sign in</Link>;
        return (
            <>
                {role && <Link href="/dashboard" className={cls('/dashboard')} aria-current={isActive('/dashboard') ? 'page' : undefined}>Dashboard</Link>}
                <Link href="/messages" className={cls('/messages')} aria-current={isActive('/messages') ? 'page' : undefined}>Messages</Link>
                <button onClick={handleLogout} className={`text-left ${cls('/__signout')}`}>Sign out</button>
            </>
        );
    };

    return (
        <header className="material fixed inset-x-0 top-0 z-50 border-b border-separator">
            <nav aria-label="Main" className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
                <Link href="/" aria-label="RentWise home" className="rounded-[8px] bg-accent px-2.5 pb-1 pt-1.5 text-[1.1875rem] font-extrabold leading-none tracking-[-0.01em] text-on-accent [font-stretch:115%]">
                    RentWise
                </Link>

                <div className="hidden items-center gap-1 md:flex">
                    {LINKS.map(l => (
                        <Link key={l.href} href={l.href} className={linkCls(l.href)} aria-current={isActive(l.href) ? 'page' : undefined}>{l.label}</Link>
                    ))}
                    {accountLinks(false)}
                    {savedLink}
                    <Link href="/check" className="btn btn-secondary btn-sm ml-2">Check a rent</Link>
                </div>

                <div className="flex items-center gap-1 md:hidden">
                    {savedLink}
                    <Link href="/check" className={`btn btn-secondary btn-sm ${savedLink ? 'max-[359px]:hidden' : ''}`}>Check a rent</Link>
                    <button
                        onClick={() => setIsOpen(o => !o)}
                        className="-mr-2 flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)]"
                        aria-label={isOpen ? 'Close menu' : 'Open menu'}
                        aria-expanded={isOpen}
                        aria-controls="mobile-menu"
                    >
                        {isOpen ? <X size={24} aria-hidden /> : <List size={24} aria-hidden />}
                    </button>
                </div>
            </nav>

            {isOpen && (
                <div id="mobile-menu" className="pop-in border-t border-separator bg-surface md:hidden">
                    <div className="mx-auto flex max-w-7xl flex-col px-4 pb-6 pt-3">
                        {LINKS.map(l => (
                            <Link key={l.href} href={l.href} className={mobileCls(l.href)} aria-current={isActive(l.href) ? 'page' : undefined}>{l.label}</Link>
                        ))}
                        <Link href="/check" className={mobileCls('/check')}>Check a rent</Link>
                        {accountLinks(true)}
                    </div>
                </div>
            )}
        </header>
    );
}
