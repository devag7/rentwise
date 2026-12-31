import { getClient } from '@/utils/supabase/lazy';
import { track } from '@/utils/analytics';

/** Where the emailed link takes them once they are signed in. */
export type Then = 'post' | 'sheet' | 'leaving' | undefined;

/**
 * Asks for an account. The answer never says whether the address has one already;
 * the email does. Throws a message to show when nothing was sent.
 */
export async function signUp(account: { email: string; password: string; name?: string; role: 'landlord' | 'tenant'; then?: Then }): Promise<void> {
    const { error } = await (await getClient()).functions.invoke('sign-up', { body: account }).catch((error) => ({ error }));
    if (error) {
        const status = (error as { context?: { status?: number } }).context?.status;
        throw new Error(
            status === 429 ? 'Too many new accounts right now. Try again in an hour.'
                : status === 400 ? 'That account could not be made. Check the email and password.'
                    : 'That did not go through. Try again.');
    }
    track('signup', { role: account.role });
}
