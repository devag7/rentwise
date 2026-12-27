import type { MetadataRoute } from 'next';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://rentwise.devshipit.com';

export default function robots(): MetadataRoute.Robots {
    return {
        rules: {
            userAgent: '*',
            allow: '/',
            // Filtered and paged listing URLs are endless combinations that all
            // canonicalise to /properties; each one is rendered live against the
            // database, so crawlers are kept to the plain page.
            disallow: ['/dashboard', '/messages', '/review', '/api/', '/properties?'],
        },
        sitemap: `${BASE_URL}/sitemap.xml`,
    };
}
