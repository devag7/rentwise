'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getClient, mayHaveSession } from '@/utils/supabase/lazy';
import type { User, Session } from '@supabase/supabase-js';

interface AppContextType {
    user: User | null;
    session: Session | null;
    role: 'tenant' | 'landlord' | null;
    isLoading: boolean;
}

const AppContext = createContext<AppContextType>({
    user: null,
    session: null,
    role: null,
    isLoading: true,
});

export function AppProvider({ children }: { children: React.ReactNode }) {
    const [session, setSession] = useState<Session | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const pathname = usePathname();
    const stop = useRef<(() => void) | null>(null);
    const starting = useRef(false);

    // Signed-out visitors never download the auth client. Signing in ends in a
    // move to another page, so looking again on each page is enough to notice it.
    useEffect(() => {
        if (starting.current) return;
        const start = async () => {
            if (mayHaveSession()) {
                starting.current = true;
                const { data } = (await getClient()).auth.onAuthStateChange((_event, next) => {
                    setSession(next);
                    setIsLoading(false);
                });
                stop.current = () => data.subscription.unsubscribe();
            } else setIsLoading(false);
        };
        start().catch(() => { starting.current = false; setIsLoading(false); });
    }, [pathname]);

    useEffect(() => () => {
        stop.current?.();
        stop.current = null;
        starting.current = false;
    }, []);

    const user = session?.user ?? null;
    return (
        <AppContext.Provider value={{ user, session, role: user?.user_metadata?.role ?? null, isLoading }}>
            {children}
        </AppContext.Provider>
    );
}

export const useAppContext = () => useContext(AppContext);
