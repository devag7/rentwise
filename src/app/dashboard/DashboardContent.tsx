'use client'

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import PropertyCard, { Property } from '@/components/PropertyCard';
import LandlordApplications from '@/components/dashboard/LandlordApplications';
import TenantApplications from '@/components/dashboard/TenantApplications';
import Container from '@/components/ui/Container';
import toast from 'react-hot-toast';

export default function DashboardContent() {
    const router = useRouter();
    const supabase = createClient();
    const [userId, setUserId] = useState<string | null>(null);
    const [userRole, setUserRole] = useState<string | null>(null);
    const [myProperties, setMyProperties] = useState<Property[]>([]);
    const [savedProperties, setSavedProperties] = useState<Property[]>([]);
    const [isFetchingProperties, setIsFetchingProperties] = useState(false);

    // Analytics State
    const [totalFavorites, setTotalFavorites] = useState(0);
    const [totalLeads, setTotalLeads] = useState(0);

    const fetchMyProperties = useCallback(async (id: string) => {
        setIsFetchingProperties(true);
        const { data, error } = await supabase
            .from('properties')
            .select(`
                *,
                areas ( name )
            `)
            .eq('landlord_id', id)
            .order('created_at', { ascending: false });

        if (!error && data) {
            const formattedData: Property[] = data.map(item => ({
                ...item,
                area_name: item.areas?.name || 'Unknown Area'
            }));
            setMyProperties(formattedData);

            // Analytics Fetching logic
            if (formattedData.length > 0) {
                const propertyIds = formattedData.map(p => p.property_id);

                const { count: favCount } = await supabase.from('favorites')
                    .select('*', { count: 'exact', head: true })
                    .in('property_id', propertyIds);
                setTotalFavorites(favCount || 0);

                const { count: appsCount } = await supabase.from('applications')
                    .select('*', { count: 'exact', head: true })
                    .in('property_id', propertyIds);
                setTotalLeads(appsCount || 0);
            }
        }
        setIsFetchingProperties(false);
    }, [supabase]);

    const fetchSavedProperties = useCallback(async (id: string) => {
        setIsFetchingProperties(true);

        // Join Favorites -> Properties -> Areas
        const { data, error } = await supabase
            .from('favorites')
            .select(`
                property_id,
                properties (
                    *,
                    areas ( name )
                )
            `)
            .eq('user_id', id)
            .order('created_at', { ascending: false });

        if (!error && data) {
            type FavoriteRow = { properties: Property & { areas: { name: string } | null } };
            const formattedData: Property[] = (data as unknown as FavoriteRow[]).map((item) => ({
                ...item.properties,
                area_name: item.properties.areas?.name || 'Unknown Area'
            }));
            setSavedProperties(formattedData);
        } else {
            console.error(error);
        }
        setIsFetchingProperties(false);
    }, [supabase]);

    useEffect(() => {
        const fetchUser = async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) {
                router.push('/login');
            } else {
                setUserId(session.user.id);
                const role = session.user.user_metadata?.role || 'tenant';
                setUserRole(role);

                if (role === 'landlord') {
                    fetchMyProperties(session.user.id);
                } else if (role === 'tenant') {
                    fetchSavedProperties(session.user.id);
                    fetchMyProperties(session.user.id);
                }
            }
        };
        fetchUser();
    }, [router, supabase.auth, fetchMyProperties, fetchSavedProperties]);

    const handleDelete = async ({ property_id, image_url }: Property) => {
        if (!confirm('Delete this listing? This can’t be undone.')) return;

        try {
            const { error } = await supabase
                .from('properties')
                .delete()
                .eq('property_id', property_id);

            if (error) throw error;

            // Its photos go with it. Imported flats only link to theirs.
            const photos = (image_url ?? '').split(',').flatMap(u => u.split('/object/public/listing-images/')[1] ?? []);
            if (photos.length) await supabase.storage.from('listing-images').remove(photos);

            toast.success('Listing deleted.');
            if (userId) fetchMyProperties(userId);
        } catch (err: unknown) {
            toast.error(((err as Error).message || 'Something went wrong'));
        }
    };

    if (!userId || !userRole) return null;

    const isLandlord = userRole === 'landlord';
    const listed = isLandlord ? myProperties : savedProperties;

    return (
        <div className="min-h-dvh bg-surface-2 pb-24 pt-22 sm:pt-26">
            <Container>
                <header className="flex flex-wrap items-end justify-between gap-6">
                    <div>
                        <h1 className="text-title-1">{isLandlord ? 'Your listings' : 'Your flats'}</h1>
                        <p className="mt-2 text-lead text-label-2">
                            {isLandlord
                                ? 'See who’s interested and review applications.'
                                : 'Applications you’ve sent and flats you’ve saved.'}
                        </p>
                    </div>

                    {isLandlord && <Link href="/list-your-flat" className="btn btn-primary btn-sm">List a flat</Link>}
                </header>

                <div className="mt-10 space-y-14">
                    {isLandlord && (
                        <dl className="grid grid-cols-3 gap-3 sm:gap-5">
                            {[
                                { label: 'Listings', value: myProperties.length },
                                { label: 'Times saved', value: totalFavorites },
                                { label: 'Applications', value: totalLeads },
                            ].map(stat => (
                                <div key={stat.label} className="card p-4 sm:p-6">
                                    <dt className="text-footnote text-label-2">{stat.label}</dt>
                                    <dd className="mt-1 text-title-1 num">{stat.value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}

                    {isLandlord && userId && <LandlordApplications landlord_id={userId} />}
                    {!isLandlord && userId && <TenantApplications tenant_id={userId} />}

                    <section aria-labelledby="listed-heading">
                        <h2 id="listed-heading" className="text-title-3">
                            {isLandlord ? 'Listings' : 'Saved flats'}
                            {!isFetchingProperties && listed.length > 0 && <span className="ml-2 font-normal text-label-2 num">{listed.length}</span>}
                        </h2>

                        {isFetchingProperties ? (
                            <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading">
                                {[0, 1, 2].map(i => <div key={i} className="card aspect-[4/5] animate-pulse" />)}
                            </div>
                        ) : listed.length === 0 ? (
                            <div className="card mt-5 px-6 py-14 text-center">
                                <p className="text-title-3">{isLandlord ? 'No listings yet' : 'No saved flats yet'}</p>
                                <p className="mx-auto mt-2 max-w-md text-label-2">
                                    {isLandlord
                                        ? 'Add your flat and we’ll show how its rent compares to similar flats nearby.'
                                        : 'Tap the heart on any flat to keep it here.'}
                                </p>
                                {isLandlord ? (
                                    <Link href="/list-your-flat" className="btn btn-primary mt-6">List a flat</Link>
                                ) : (
                                    <Link href="/properties" className="btn btn-primary mt-6">Browse flats</Link>
                                )}
                            </div>
                        ) : (
                            <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                                {listed.map(property => (
                                    isLandlord
                                        ? <OwnFlat key={property.property_id} property={property} onDelete={handleDelete} />
                                        : <PropertyCard key={property.property_id} property={property} />
                                ))}
                            </div>
                        )}
                    </section>

                    {/* Signed up as a renter, and has a flat to let as well. */}
                    {!isLandlord && myProperties.length > 0 && (
                        <section aria-labelledby="own-heading">
                            <h2 id="own-heading" className="text-title-3">Flats you listed</h2>
                            <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                                {myProperties.map(property => <OwnFlat key={property.property_id} property={property} onDelete={handleDelete} />)}
                            </div>
                        </section>
                    )}
                </div>
            </Container>
        </div>
    );
}

function OwnFlat({ property, onDelete }: { property: Property; onDelete: (flat: Property) => void }) {
    return (
        <div className="flex flex-col gap-2">
            <PropertyCard property={property} />
            <button type="button" onClick={() => onDelete(property)} className="btn btn-secondary btn-sm self-start text-bad">
                Delete listing
            </button>
        </div>
    );
}
