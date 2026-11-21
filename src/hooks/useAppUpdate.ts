import { useState, useEffect, useCallback, useRef } from "react";
import {
  checkServerAppVersion,
  cleanUpdateQueryParam,
  forceAppUpdateReload,
} from "@/utils/appUpdate";

const VERSION_CHECK_INTERVAL_MS = 90_000; // Checagem periódica leve a cada 90s

export function useAppUpdate() {
  const [hasUpdate, setHasUpdate] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const checkingRef = useRef(false);

  const checkForUpdate = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setIsChecking(true);

    try {
      const result = await checkServerAppVersion();
      if (result?.hasUpdate) {
        setHasUpdate(true);
        setLatestVersion(result.serverVersion);
      }
    } finally {
      checkingRef.current = false;
      setIsChecking(false);
    }
  }, []);

  const applyUpdate = useCallback(async () => {
    if (isUpdating) return;
    setIsUpdating(true);
    await forceAppUpdateReload();
  }, [isUpdating]);

  const dismissBanner = useCallback(() => {
    setDismissed(true);
  }, []);

  useEffect(() => {
    // Limpa ?_atualizar=... da URL caso o usuário tenha acabado de atualizar o app
    cleanUpdateQueryParam();

    // Checagem inicial rápida logo após montar
    const initialTimer = window.setTimeout(() => {
      void checkForUpdate();
    }, 1200);

    // Checagem periódica leve
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkForUpdate();
      }
    }, VERSION_CHECK_INTERVAL_MS);

    // Checar ao retornar foco ou visibilidade (essencial para PWA minimizado e APK WebView)
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdate();
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [checkForUpdate]);

  return {
    hasUpdate: hasUpdate && !dismissed,
    updateDetected: hasUpdate,
    latestVersion,
    isChecking,
    isUpdating,
    checkForUpdate,
    applyUpdate,
    dismissBanner,
  };
}
