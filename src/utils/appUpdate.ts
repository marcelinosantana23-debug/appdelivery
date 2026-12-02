import { APP_VERSION } from "@/config/appVersion";

export interface ServerVersionPayload {
  success?: boolean;
  version: string;
  appVersion?: string;
  entryScript?: string | null;
  timestamp?: number;
}

export interface VersionCheckResult {
  hasUpdate: boolean;
  serverVersion: string;
  currentVersion: string;
  entryScript: string | null;
}

let initialBaselineVersion: string | null = null;
let initialBaselineEntryScript: string | null | undefined = undefined;

/**
 * Captura o script principal (/assets/index-*.js) carregado atualmente no DOM.
 * Em builds de produção do Vite (PWA / APK WebView), esse hash muda a cada deploy.
 */
export function getCurrentLoadedEntryScript(): string | null {
  if (typeof document === "undefined") return null;
  if (initialBaselineEntryScript !== undefined) return initialBaselineEntryScript;

  try {
    const scripts = Array.from(
      document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')
    );
    for (const script of scripts) {
      const srcAttr = script.getAttribute("src") || script.src || "";
      if (!srcAttr) continue;
      const pathname = srcAttr.startsWith("http")
        ? new URL(srcAttr).pathname
        : srcAttr.split("?")[0];
      if (pathname.includes("/assets/") && pathname.endsWith(".js")) {
        initialBaselineEntryScript = pathname;
        return pathname;
      }
    }
  } catch {
    // Ignora caso URL seja inválida
  }

  initialBaselineEntryScript = null;
  return null;
}

/**
 * Remove apenas o parâmetro técnico `_atualizar` da URL após uma recarga forçada,
 * mantendo a rota atual e demais parâmetros intactos.
 */
export function cleanUpdateQueryParam(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("_atualizar")) {
      url.searchParams.delete("_atualizar");
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  } catch {
    // Silencioso em ambientes restritos
  }
}

/**
 * Consulta /api/version no servidor com no-store e verifica se existe uma nova versão/build.
 * Detecta tanto:
 * 1) Cache antigo na abertura do PWA/APK (compara entryScript em memória com o do servidor).
 * 2) Novo deploy publicado enquanto a aba/app já estava aberto (compara version inicial com atual).
 */
export async function checkServerAppVersion(): Promise<VersionCheckResult | null> {
  if (typeof window === "undefined" || typeof fetch === "undefined") return null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;

  try {
    const response = await fetch(`/api/version?_t=${Date.now()}`, {
      method: "GET",
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
      },
    });

    if (!response.ok) return null;
    const data = (await response.json()) as ServerVersionPayload;
    if (!data || !data.version) return null;

    const loadedEntry = getCurrentLoadedEntryScript();
    const serverEntry = data.entryScript || null;

    // 1. Comparação direta de bundle Vite em produção (detecta cache antigo já na abertura!)
    const entryMismatch = Boolean(
      loadedEntry && serverEntry && loadedEntry !== serverEntry
    );

    // 2. Comparação com a versão base capturada na sessão (detecta deploy em andamento)
    if (initialBaselineVersion === null) {
      initialBaselineVersion = data.version;
    }
    const sessionVersionMismatch =
      initialBaselineVersion !== null && data.version !== initialBaselineVersion;

    // 3. Fallback caso APP_VERSION estático do bundle JS difira quando servidor usa só appVersion
    const staticAppVersionMismatch =
      Boolean(data.appVersion) && data.appVersion !== APP_VERSION;

    return {
      hasUpdate: entryMismatch || sessionVersionMismatch || staticAppVersionMismatch,
      serverVersion: data.version,
      currentVersion: loadedEntry || initialBaselineVersion || APP_VERSION,
      entryScript: serverEntry,
    };
  } catch {
    return null;
  }
}

/**
 * Limpa caches antigos do aplicativo/Service Worker, solicita atualização do SW
 * e força o recarregamento completo da URL atual (compatível com navegador, PWA e APK).
 * NUNCA altera 'rota_instalacao_pwa', carrinho, autenticação ou pedidos salvos.
 */
export async function forceAppUpdateReload(): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    // 1. Limpar Cache Storage (caches do PWA / assets antigos)
    if ("caches" in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(
        cacheNames.map((name) => window.caches.delete(name).catch(() => false))
      );
    }
  } catch {
    // Continua mesmo se Cache API estiver bloqueada no WebView
  }

  try {
    // 2. Atualizar Service Workers registrados e ativar worker em espera
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          try {
            await reg.update();
            if (reg.waiting) {
              reg.waiting.postMessage({ type: "SKIP_WAITING" });
            }
          } catch {
            // Ignora falha individual de update do SW
          }
        })
      );
    }
  } catch {
    // Continua mesmo se SW não estiver disponível
  }

  // 3. Forçar recarregamento limpo preservando a rota atual (funciona em APK fullscreen e PWA)
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("_atualizar", String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}
