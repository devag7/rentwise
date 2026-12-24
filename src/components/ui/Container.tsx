/** Page-width wrapper: one content width everywhere, 16px gutters on phones. */
export default function Container({
    children,
    className = '',
    narrow = false,
}: {
    children: React.ReactNode;
    className?: string;
    /** Reading width for text-heavy pages (forms, articles). */
    narrow?: boolean;
}) {
    return (
        <div className={`mx-auto w-full px-4 sm:px-6 ${narrow ? 'max-w-3xl' : 'max-w-7xl'} ${className}`}>
            {children}
        </div>
    );
}
