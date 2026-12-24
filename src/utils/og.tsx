import { ImageResponse } from 'next/og';
import { OG_FONTS } from '@/utils/ogFont';

/**
 * Link-preview cards (WhatsApp, X, Slack). One layout for every page so
 * shared links look the same. Every number passed in must be real data:
 * callers show "not enough comps" text rather than a guessed figure.
 */

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = 'image/png';

// The To-Let board: ink on signboard yellow (docs/DESIGN.md).
const BOARD = '#ffc814';
const INK = '#151815';

export interface OgCardProps {
    /** Small label above the title, e.g. "BANGALORE RENT INDEX". */
    eyebrow: string;
    title: string;
    /** Headline figure, e.g. "₹42,000". */
    big?: string;
    /** Line under the figure, e.g. "median asking rent · 18 live listings". */
    sub?: string;
    /** Side-by-side figures, e.g. one column per BHK. */
    columns?: Array<{ label: string; value: string }>;
}

export function ogCard({ eyebrow, title, big, sub, columns }: OgCardProps): ImageResponse {
    return new ImageResponse(
        (
            <div style={{ width: '100%', height: '100%', display: 'flex', background: BOARD, color: INK, padding: 22, fontFamily: 'Anek, Anek Rupee', fontWeight: 700 }}>
                <div
                    style={{
                        width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                        border: `5px solid ${INK}`, borderRadius: 24, padding: '40px 52px 36px',
                    }}
                >
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <div style={{ display: 'flex', fontSize: 30 }}>{eyebrow}</div>
                        <div style={{ display: 'flex', fontSize: title.length > 40 ? 62 : 70, marginTop: 12, lineHeight: 1.08, letterSpacing: -1 }}>{title}</div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                        {big && <div style={{ display: 'flex', fontSize: big.length > 30 ? 56 : big.length > 14 ? 84 : 128, letterSpacing: -2, lineHeight: 1 }}>{big}</div>}
                        {columns && columns.length > 0 && (
                            <div style={{ display: 'flex', gap: columns.length > 3 ? 36 : 56 }}>
                                {columns.map((c) => (
                                    <div key={c.label} style={{ display: 'flex', flexDirection: 'column' }}>
                                        <div style={{ display: 'flex', fontSize: 30 }}>{c.label}</div>
                                        <div style={{ display: 'flex', fontSize: columns.length > 3 ? 54 : 70, letterSpacing: -1, lineHeight: 1.1 }}>{c.value}</div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {sub && <div style={{ display: 'flex', fontSize: 32, marginTop: 14 }}>{sub}</div>}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 20, borderTop: `4px solid ${INK}`, paddingTop: 22, fontSize: 28 }}>
                        <div style={{ display: 'flex', background: INK, color: BOARD, padding: '4px 16px', borderRadius: 10 }}>RentWise</div>
                        <div style={{ display: 'flex' }}>rentwise.devshipit.com</div>
                    </div>
                </div>
            </div>
        ),
        { ...OG_SIZE, fonts: OG_FONTS() },
    );
}
