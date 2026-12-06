import type { Metadata } from 'next';
import PropertyDetail from '@/components/PropertyDetail';

// metadata cannot be exported from a Client Component, so this page stays a
// Server Component and the interactive detail lives in its child.
export const metadata: Metadata = {
  title: 'Property',
};

/**
 * Everything about one unit, in one place.
 *
 * Its performance, and every fact the app needs to be told about it — what it
 * cost, what it is financed at, what it spends every month, what it has done
 * in the years before this one, and what it is being held to this year. Those
 * were scattered across four pages, two of which did not obviously have
 * anything to do with the property in question.
 */
export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PropertyDetail propertyId={id} />;
}
