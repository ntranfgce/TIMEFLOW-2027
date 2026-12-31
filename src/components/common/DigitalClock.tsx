import { formatVietnamTimeParts } from '../../utils/vietnamTime';

interface DigitalClockProps {
  now: Date;
  size?: 'md' | 'lg';
  label?: string;
}

export function DigitalClock({ now, size = 'lg', label }: DigitalClockProps) {
  const { hours, minutes, seconds } = formatVietnamTimeParts(now);

  const digitClass =
    size === 'lg'
      ? 'text-5xl sm:text-6xl lg:text-7xl tracking-tight font-bold'
      : 'text-3xl sm:text-4xl tracking-tight font-bold';

  const secondsClass =
    size === 'lg'
      ? 'text-2xl sm:text-3xl lg:text-4xl font-semibold'
      : 'text-lg sm:text-xl font-semibold';

  return (
    <div className="flex flex-col">
      {label ? (
        <span className="text-xs font-medium text-[#5D6687] dark:text-slate-400 mb-1.5">
          {label}
        </span>
      ) : null}
      <div
        className="inline-flex items-baseline gap-1 font-mono tabular-nums select-none"
        aria-live="off"
        aria-label={`${hours}:${minutes}:${seconds}`}
      >
        <span className={`${digitClass} text-[#172033] dark:text-white`}>
          {hours}
        </span>
        <span className={`${digitClass} tf-gradient-text px-0.5`}>:</span>
        <span className={`${digitClass} text-[#172033] dark:text-white`}>
          {minutes}
        </span>
        <span
          className={`${secondsClass} text-[#4F6BFF] dark:text-[#8195FF] ml-1.5`}
        >
          {seconds}
        </span>
      </div>
    </div>
  );
}
