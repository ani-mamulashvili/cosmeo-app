// Loading placeholder with the same shape as ListingCard (square photo, then
// price, a two-line title and the city line), so nothing jumps when the real
// cards arrive. Used by every listing grid while it loads.
export default function ListingCardSkeleton() {
  return (
    <div className="rounded-3xl overflow-hidden bg-card card-shadow" aria-hidden="true">
      <div className="aspect-square bg-muted animate-pulse" />
      <div className="px-3 pt-2.5 pb-3">
        <div className="h-4 w-2/5 rounded-full bg-muted animate-pulse" />
        <div className="mt-2 h-3 w-4/5 rounded-full bg-muted animate-pulse" />
        <div className="mt-1.5 h-3 w-3/5 rounded-full bg-muted animate-pulse" />
        <div className="mt-3 h-2.5 w-1/3 ml-auto rounded-full bg-muted animate-pulse" />
      </div>
    </div>
  );
}
