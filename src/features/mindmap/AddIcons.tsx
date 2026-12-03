/** Icons that say what an add button creates: a subtopic (indented under the topic) or a sibling (same level). */
interface P { size?: number; className?: string }

/** The topic (outline) with a new box indented below it, joined by an elbow. */
export function ChildIcon({ size = 18, className }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="2" y="2.5" width="11" height="5" rx="1.6" />
      <path d="M5.5 7.5v6.75H9" />
      <rect x="9" y="11.75" width="9" height="5.5" rx="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Two boxes at the same level on one branch: the topic (outline) and the new one (filled). */
export function SiblingIcon({ size = 18, className }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M2.5 3v11.75M2.5 5.25H6M2.5 14.75H6" />
      <rect x="6" y="2.75" width="11.5" height="5" rx="1.6" />
      <rect x="6" y="12" width="11.5" height="5.5" rx="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}
