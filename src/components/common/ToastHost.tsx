import { Info, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { ToastMessage } from '../../hooks/useToast';

interface ToastHostProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastHost({ toast, onDismiss }: ToastHostProps) {
  const { t } = useI18n();

  if (!toast) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 max-w-md w-[calc(100%-2rem)] sm:w-auto"
    >
      <div className="flex items-start gap-3 rounded-2xl bg-[#131830] dark:bg-white text-white dark:text-[#131830] px-4 py-3.5 shadow-[0_18px_42px_-16px_rgba(19,24,48,0.45)]">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[#8195FF] dark:text-[#4F6BFF]" />
        <p className="text-sm leading-relaxed flex-1">{toast.text}</p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t.common.close}
          className="p-1 -m-1 rounded-lg text-white/70 hover:text-white dark:text-[#5D6687] dark:hover:text-[#131830] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
