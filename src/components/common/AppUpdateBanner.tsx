import { useState } from "react";
import { RefreshCw, Sparkles, X } from "lucide-react";
import { forceAppUpdateReload } from "@/utils/appUpdate";

interface AppUpdateBannerProps {
  visible: boolean;
  isUpdating: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

/**
 * Aviso global exibido tanto na área do cliente (Portal/Vitrine) quanto no painel do lojista
 * quando uma nova versão/build é detectada no servidor.
 */
export function AppUpdateBanner({
  visible,
  isUpdating,
  onUpdate,
  onDismiss,
}: AppUpdateBannerProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-1.5rem)] max-w-md animate-in fade-in slide-in-from-top-3 duration-200"
    >
      <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-emerald-500/40 bg-slate-900/95 backdrop-blur-md px-3.5 py-2.5 text-white shadow-2xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white leading-tight truncate">
              Nova versão disponível
            </p>
            <p className="text-[11px] text-slate-300 leading-tight truncate">
              Atualize para carregar as novidades
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            id="global-app-update-banner-btn"
            type="button"
            disabled={isUpdating}
            onClick={onUpdate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 disabled:opacity-70 px-3 py-1.5 text-xs font-bold text-slate-950 transition shadow-sm cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isUpdating ? "animate-spin" : ""}`} />
            <span>{isUpdating ? "Atualizando..." : "Atualizar Aplicativo"}</span>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Fechar aviso de atualização"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface ForceAppUpdateButtonProps {
  variant?: "footer-light" | "admin-dark";
  label?: string;
  className?: string;
}

/**
 * Botão discreto para forçar a limpeza de cache/Service Worker e recarregar a versão mais recente.
 */
export function ForceAppUpdateButton({
  variant = "footer-light",
  label = "Atualizar Aplicativo",
  className = "",
}: ForceAppUpdateButtonProps) {
  const [updating, setUpdating] = useState(false);

  const handleClick = async () => {
    if (updating) return;
    setUpdating(true);
    await forceAppUpdateReload();
  };

  if (variant === "admin-dark") {
    return (
      <button
        type="button"
        disabled={updating}
        onClick={handleClick}
        title="Limpar cache antigo e atualizar o aplicativo para a versão mais recente"
        className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-2.5 rounded-xl text-xs font-semibold border border-slate-700/80 bg-slate-800/70 text-slate-300 hover:text-white hover:bg-slate-800 hover:border-slate-600 transition-all whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer ${className}`}
      >
        <RefreshCw className={`h-3.5 w-3.5 text-emerald-400 ${updating ? "animate-spin" : ""}`} />
        <span>{updating ? "Atualizando..." : label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={updating}
      onClick={handleClick}
      title="Limpar cache antigo e atualizar para a versão mais recente"
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:text-primary dark:hover:text-white transition disabled:opacity-60 cursor-pointer ${className}`}
    >
      <RefreshCw className={`h-3 w-3 ${updating ? "animate-spin" : ""}`} />
      <span>{updating ? "Atualizando..." : label}</span>
    </button>
  );
}
