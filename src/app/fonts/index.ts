import localFont from 'next/font/local';

/**
 * Anek, by Ek Type (Mumbai): one family drawn for Latin and every Indian script,
 * with a width axis, so prices and headings can be wide like a painted sign while text
 * stays normal. Self-hosted and subset; licence in OFL.txt.
 */
export const anek = localFont({
    src: './AnekLatin.woff2',
    weight: '400 800',
    variable: '--font-anek',
    display: 'swap',
    declarations: [{ prop: 'font-stretch', value: '100% 125%' }],
    fallback: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
});

/** The Latin file has no rupee sign, so it comes from Anek's Indian-script file. */
export const anekRupee = localFont({
    src: './AnekRupee.woff2',
    weight: '400 800',
    variable: '--font-anek-rupee',
    display: 'swap',
    adjustFontFallback: false,
    declarations: [{ prop: 'unicode-range', value: 'U+20B9' }],
});
