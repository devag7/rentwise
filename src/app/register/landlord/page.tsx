'use client'

import React, { useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import CheckEmail from '@/components/CheckEmail';
import { signUp } from '@/utils/signUp';

export default function RegisterLandlord() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [username, setUsername] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [sent, setSent] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        try {
            await signUp({ email, password, name: username, role: 'landlord' });
            setSent(true);
            window.scrollTo({ top: 0 });
        } catch (err) {
            toast.error((err as Error).message);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-dvh bg-surface-2 pb-20 pt-22 sm:pt-26">
            <div className="mx-auto w-full max-w-sm px-5">
                <Link href="/register" className="link text-callout">‹ All accounts</Link>

                <div className="card mt-4 p-7 sm:p-8">
                    {sent ? <CheckEmail email={email}>Open it to confirm your account, and you are signed in.</CheckEmail> : <>
                        <h1 className="text-title-2">Create a landlord account</h1>
                        <p className="mt-2 text-callout text-label-2">List your flat and see how its rent compares to the market.</p>

                        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
                            <div>
                                <label htmlFor="username" className="field-label">Name</label>
                                <input
                                    id="username"
                                    type="text"
                                    autoComplete="name"
                                    value={username}
                                    onChange={(e) => setUsername(e.target.value)}
                                    className="field"
                                    required
                                    disabled={isLoading}
                                />
                            </div>
                            <div>
                                <label htmlFor="email" className="field-label">Email</label>
                                <input
                                    id="email"
                                    type="email"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="field"
                                    required
                                    disabled={isLoading}
                                    placeholder="you@example.com"
                                />
                            </div>
                            <div>
                                <label htmlFor="password" className="field-label">Password</label>
                                <input
                                    id="password"
                                    type="password"
                                    autoComplete="new-password"
                                    aria-describedby="password-hint"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="field"
                                    required
                                    disabled={isLoading}
                                    minLength={6}
                                />
                                <p id="password-hint" className="mt-1.5 text-footnote text-label-2">At least 6 characters.</p>
                            </div>

                            <button type="submit" className="btn btn-primary btn-lg w-full" disabled={isLoading}>
                                {isLoading ? 'Creating account…' : 'Create account'}
                            </button>
                        </form>
                    </>}
                </div>

                <div className="mt-6 space-y-2 text-center text-callout text-label-2">
                    <p>
                        Already have an account?{' '}
                        <Link href="/login/landlord" className="link">Sign in</Link>
                    </p>
                    <p>
                        Renting?{' '}
                        <Link href="/register/tenant" className="link">Sign up as a tenant</Link>
                    </p>
                </div>
            </div>
        </div>
    );
}
