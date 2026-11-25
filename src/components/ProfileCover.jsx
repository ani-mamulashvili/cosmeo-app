// The top of a profile card: the member's own cover photo, fading softly into
// the card below (no hard edge), or the plain pastel band when there is none.
export default function ProfileCover({ url, className = "h-36" }) {
  if (!url) return <div className={`${className} pastel-gradient`} data-testid="profile-cover-empty" />;
  return (
    <div className={`relative ${className} overflow-hidden`} data-testid="profile-cover">
      <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />
      {/* the fade into the card */}
      <div className="absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-b from-transparent via-card/50 to-card" />
    </div>
  );
}
