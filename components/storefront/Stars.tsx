import { money } from '@/lib/storefront';

export function Stars({ rating, count, size = 12, showNumber = false }: { rating: number | null; count: number | null; size?: number; showNumber?: boolean }) {
  if (rating === null) return null;
  const filled = Math.round(rating);
  return (
    <span className="flex items-center gap-1" aria-label={`التقييم ${rating} من 5`}>
      <span className="flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((index) => (
          <svg key={index} width={size} height={size} viewBox="0 0 20 20" fill={index <= filled ? '#fa9200' : '#e3e3e3'} className="shrink-0">
            <path d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z" />
          </svg>
        ))}
      </span>
      {showNumber ? <span className="num text-[11px] text-black/45">{rating.toFixed(1)}{count ? ` (${count})` : ''}</span> : null}
    </span>
  );
}

export function Price({ price, compareAt, size = 'sm', stacked = false }: { price: number; compareAt: number | null; size?: 'sm' | 'lg'; stacked?: boolean }) {
  const struck = compareAt !== null && compareAt > price;
  // Stacked puts the old price on its own line above the current one. Used inside cards,
  // where the price shares a row with the round add-to-cart button: the struck price can
  // then never sit beside or under the button, whatever the card width is.
  if (stacked) {
    return (
      <span className="block min-w-0">
        {struck ? <span className="num block truncate text-[11px] font-normal leading-4 text-black/35 line-through">{money(compareAt)}</span> : null}
        <span className={`num block whitespace-nowrap font-bold ${size === 'lg' ? 'text-[26px]' : 'text-[13.5px]'}`}>{money(price)}</span>
      </span>
    );
  }
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0">
      <span className={`num font-bold ${size === 'lg' ? 'text-[26px]' : 'text-[13.5px]'}`}>{money(price)}</span>
      {struck ? <span className="num text-[11.5px] font-normal text-black/35 line-through">{money(compareAt)}</span> : null}
    </span>
  );
}
