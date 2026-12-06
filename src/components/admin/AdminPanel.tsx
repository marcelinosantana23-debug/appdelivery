import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ArrowLeft,
  Bell,
  BellOff,
  LogOut,
  Package,
  UtensilsCrossed,
  Layers,
  Settings,
  CornerUpLeft,
  Copy,
  CheckCircle2,
  Share2,
  Users,
  TrendingUp,
  QrCode,
  Store,
  Calendar,
  AlertTriangle,
  Send,
  Volume2,
} from "lucide-react";
import { useStore } from "@/context/StoreContext";
import { StoreLogo } from "@/components/common/StoreLogo";
import { getSafeDisplayName, getSafeSlug } from "@/utils/storeFormat";
import { getOfficialStoreUrl, copyTextToClipboard } from "@/utils/url";
import { getSubscriptionInfo, generateProofWhatsAppUrl } from "@/utils/billing";
import {
  playPendingOrderAlarm,
  unlockAudioContext,
  isAudioUnlocked,
  subscribeAudioUnlock,
  subscribeAudioPlaybackBlocked,
  isAudioPlaybackBlocked,
  playAudioActivatedConfirmation,
  hasSavedAlarmConsent,
  saveAlarmConsent,
  prepareAlarmAudioElement,
} from "@/utils/audio";
import { registerMerchantPushToken, unregisterMerchantPushToken } from "@/utils/pushNotifications";
import { AdminLogin } from "./AdminLogin";
import { AdminOrders } from "./AdminOrders";
import { AdminCustomers } from "./AdminCustomers";
import { AdminMenu } from "./AdminMenu";
import { AdminAddons } from "./AdminAddons";
import { AdminSettings } from "./AdminSettings";
import { AdminFinancialReport } from "./AdminFinancialReport";
import { SuperAdminPanel } from "./SuperAdminPanel";
import { StoreQrCodePlate } from "./StoreQrCodePlate";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { GlobalReloadButton } from "@/components/common/GlobalReloadButton";
import { ForceAppUpdateButton } from "@/components/common/AppUpdateBanner";
import { toStandardStatus, isOrderConcluded } from "@/utils/orderStorage";
import type { Tenant } from "@/types";

interface AdminPanelProps {
  onExit: () => void;
  onGoToSuperAdmin?: () => void;
  onViewStoreFront?: (slug: string) => void;
  initialTab?: AdminTab;
}

type AdminTab = "orders" | "financial" | "customers" | "menu" | "addons" | "qrcode" | "settings";

export function AdminPanel({ onExit, onGoToSuperAdmin, onViewStoreFront, initialTab }: AdminPanelProps) {
  const {
    isAdminAuthed,
    isSuperAdmin,
    currentUser,
    logout,
    isStoreOpen,
    toggleStore,
    orders,
    newOrderIds,
    viewedOrderIds,
    config,
    currentTenant,
    selectTenant,
    tenants,
    soundEnabled,
    toggleSound,
    platformSettings,
    refreshOrders,
    refreshCurrentStore,
    showToast,
    refreshCategories,
    refreshAddonGroups,
    addonGroups,
    updateOrderStatus,
  } = useStore();

  const [tab, setTab] = useState<AdminTab>(() => {
    if (initialTab) return initialTab;
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      const t = p.get("tab")?.toLowerCase();
      if (t === "financial" || t === "financeiro" || t === "faturamento") return "financial";
      if (t === "customers" || t === "clientes") return "customers";
      if (t === "menu" || t === "cardapio") return "menu";
      if (t === "addons" || t === "adicionais" || t === "complementos") return "addons";
      if (t === "qrcode" || t === "qr" || t === "placa") return "qrcode";
      if (t === "settings" || t === "config") return "settings";
    }
    return "orders";
  });

  const [financialKey, setFinancialKey] = useState<number>(1);
  const [superAdminViewingStore, setSuperAdminViewingStore] = useState<Tenant | null>(() => currentTenant || null);
  const [copiedStoreLink, setCopiedStoreLink] = useState(false);
  const [copiedPix, setCopiedPix] = useState(false);
  const [isRefreshingData, setIsRefreshingData] = useState(false);

  // Sincroniza o tenant visualizado com o currentTenant do contexto
  useEffect(() => {
    if (currentTenant) {
      setSuperAdminViewingStore(currentTenant);
    }
  }, [currentTenant]);

  // Garante que o navegador exibe estritamente a URL /painel enquanto o lojista está no painel
  useEffect(() => {
    if (typeof window !== "undefined") {
      const p = window.location.pathname.toLowerCase();
      if (!p.startsWith("/painel") && !p.startsWith("/admin")) {
        window.history.replaceState({ view: "admin", tab }, "", "/painel");
      }
    }
  }, [tab]);

  // Função disparada ao clicar no botão "Atualizar" no painel do lojista:
  // Reexecuta as funções de busca na API (pedidos, dados da loja) sem alterar a rota nem recarregar a página
  const handleRefreshPanelData = async () => {
    if (isRefreshingData) return;
    setIsRefreshingData(true);
    try {
      // 1. Assegura que o navegador mantém a URL do painel
      if (typeof window !== "undefined") {
        const p = window.location.pathname.toLowerCase();
        if (!p.startsWith("/painel") && !p.startsWith("/admin")) {
          window.history.replaceState({ view: "admin", tab }, "", "/painel");
        }
      }

      // 2. Busca dados frescos da API em paralelo sem qualquer redirecionamento
      await Promise.all([
        refreshOrders(),
        refreshCurrentStore ? refreshCurrentStore() : Promise.resolve(),
      ]);

      if (tab === "financial") {
        setFinancialKey((k) => k + 1);
      } else if (tab === "menu") {
        await refreshCategories();
      } else if (tab === "addons") {
        await refreshAddonGroups();
      }

      showToast("Pedidos e dados atualizados com sucesso!", "success");
    } catch (err) {
      console.warn("Erro ao atualizar dados do painel:", err);
      showToast("Erro ao sincronizar dados. Tente novamente.", "error");
    } finally {
      setTimeout(() => setIsRefreshingData(false), 300);
    }
  };

  // Informações de Mensalidade e Vencimento Recorrente
  const merchantTenant = superAdminViewingStore || currentTenant;
  const subInfo = merchantTenant ? getSubscriptionInfo(merchantTenant) : null;
  const adminPixKey = platformSettings?.adminPixKey || "topfood.financeiro@pix.com";
  const adminWhatsApp = platformSettings?.adminWhatsapp || "5511999999999";

  const handleCopyPix = async () => {
    const success = await copyTextToClipboard(adminPixKey);
    if (success) {
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 2500);
    }
  };

  const proofWhatsAppUrl = merchantTenant
    ? generateProofWhatsAppUrl({
        adminWhatsapp: adminWhatsApp,
        adminPixKey: adminPixKey,
        tenantName: merchantTenant.name,
        tenantSlug: merchantTenant.slug,
        billingDay: subInfo?.billingDay || 10,
        monthlyFee: subInfo?.monthlyFee || 49.9,
      })
    : "#";

  const handleTabChange = (newTab: AdminTab) => {
    setTab(newTab);
    if (newTab === "financial") {
      setFinancialKey((k) => k + 1);
    }
  };

  // Enforce that a store admin only manages their own store
  useEffect(() => {
    if (currentUser?.role === "tenant_admin" && currentUser.tenantId) {
      if (!currentTenant || currentTenant.id !== currentUser.tenantId) {
        const myTenant = tenants.find((t) => t.id === currentUser.tenantId);
        if (myTenant) {
          selectTenant(myTenant.slug);
        }
      }
    }
  }, [currentUser, currentTenant, tenants, selectTenant]);

  const viewedOrderIdSet = useMemo(() => {
    const set = new Set<string>();
    viewedOrderIds.forEach((id) => {
      const clean = String(id || "").trim().replace(/^#/, "");
      if (clean) set.add(clean);
    });
    return set;
  }, [viewedOrderIds]);

  const newOrderIdSet = useMemo(() => {
    const set = new Set<string>();
    newOrderIds.forEach((id) => {
      const clean = String(id || "").trim().replace(/^#/, "");
      if (clean) set.add(clean);
    });
    return set;
  }, [newOrderIds]);

  // Contador apenas de pedidos novos/não visualizados ou pendentes ainda não abertos/liberados
  const unreadOrdersCount = useMemo(() => {
    return orders.filter((o) => {
      const cleanId = String(o.id || "").trim().replace(/^#/, "");
      if (!cleanId) return false;
      if (isOrderConcluded(o.status)) return false;
      const std = toStandardStatus(o.status);
      const isViewed = viewedOrderIdSet.has(cleanId);
      const isNew = newOrderIdSet.has(cleanId);
      if (std === "PENDENTE") {
        return !isViewed;
      }
      return isNew && !isViewed;
    }).length;
  }, [orders, viewedOrderIdSet, newOrderIdSet]);

  // Identifica pedidos pendentes aguardando aceite do lojista
  const pendingOrders = useMemo(
    () => orders.filter((o) => toStandardStatus(o.status) === "PENDENTE"),
    [orders]
  );
  const hasPendingOrders = pendingOrders.length > 0;
  const pendingOrdersKey = useMemo(
    () => pendingOrders.map((o) => o.id).join(","),
    [pendingOrders]
  );

  // Estado persistido de aceite do som (topfood_alarm_unlocked = '1') + estado da sessão/bloqueio
  const [alarmConsentSaved, setAlarmConsentSaved] = useState<boolean>(() => hasSavedAlarmConsent());
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => isAudioUnlocked());
  const [audioBlocked, setAudioBlocked] = useState<boolean>(() => isAudioPlaybackBlocked());

  const hasPendingOrdersRef = useRef(hasPendingOrders);
  hasPendingOrdersRef.current = hasPendingOrders;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const alarmConsentSavedRef = useRef(alarmConsentSaved);
  alarmConsentSavedRef.current = alarmConsentSaved;
  const notifiedBrowserOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (alarmConsentSaved) {
      prepareAlarmAudioElement();
    }
  }, [alarmConsentSaved]);

  useEffect(() => {
    const unsubUnlock = subscribeAudioUnlock((unlocked) => {
      setAudioUnlocked(unlocked);
    });
    const unsubBlocked = subscribeAudioPlaybackBlocked((blocked) => {
      setAudioBlocked(blocked);
    });

    // Destrava automaticamente no primeiro pointerdown / click / toque quando já há aceite salvo
    // (ou caso o navegador tenha suspendido o áudio ao ir para segundo plano)
    const handleUserGesture = () => {
      const blockedNow = isAudioPlaybackBlocked();
      if (isAudioUnlocked() && !blockedNow) {
        return;
      }

      if (!alarmConsentSavedRef.current && !blockedNow) {
        // Ainda permite pré-aquecer o AudioContext silenciosamente no navegador
        void unlockAudioContext();
        return;
      }

      void unlockAudioContext().then((ok) => {
        if (ok) {
          setAudioUnlocked(true);
          setAudioBlocked(false);
          if (blockedNow && hasPendingOrdersRef.current && soundEnabledRef.current) {
            void playPendingOrderAlarm({ force: true });
          }
        }
      });
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState !== "visible") return;
      if (alarmConsentSavedRef.current && soundEnabledRef.current && hasPendingOrdersRef.current) {
        void playPendingOrderAlarm();
      }
    };

    window.addEventListener("pointerdown", handleUserGesture, { capture: true, passive: true });
    window.addEventListener("click", handleUserGesture, { capture: true, passive: true });
    window.addEventListener("touchstart", handleUserGesture, { capture: true, passive: true });
    window.addEventListener("touchend", handleUserGesture, { capture: true, passive: true });
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    return () => {
      unsubUnlock();
      unsubBlocked();
      window.removeEventListener("pointerdown", handleUserGesture, true);
      window.removeEventListener("click", handleUserGesture, true);
      window.removeEventListener("touchstart", handleUserGesture, true);
      window.removeEventListener("touchend", handleUserGesture, true);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, []);

  const handleActivateAudio = useCallback(async () => {
    saveAlarmConsent();
    setAlarmConsentSaved(true);

    const ok = await unlockAudioContext();
    setAudioUnlocked(ok);
    setAudioBlocked(false);

    if (hasPendingOrdersRef.current) {
      await playPendingOrderAlarm({ force: true });
    } else {
      playAudioActivatedConfirmation();
    }
    showToast("Som do alarme ativado com sucesso!", "success");
  }, [showToast]);

  const handleRetryBlockedAudio = useCallback(async () => {
    saveAlarmConsent();
    setAlarmConsentSaved(true);

    await unlockAudioContext();
    setAudioUnlocked(true);
    setAudioBlocked(false);

    if (hasPendingOrdersRef.current) {
      await playPendingOrderAlarm({ force: true });
    } else {
      playAudioActivatedConfirmation();
    }
  }, []);

  // Registra automaticamente o token de notificação Push da sessão do Lojista logado
  useEffect(() => {
    if (isAdminAuthed && config?.slug) {
      registerMerchantPushToken(config.slug, currentUser?.id).catch((err) => {
        console.warn("[Push] Registro inicial de push ignorado:", err);
      });
    }
  }, [isAdminAuthed, config?.slug, currentUser?.id]);

  // Helper de notificação visual do navegador quando a aba está em segundo plano ou som bloqueado
  const triggerBrowserVisualNotification = useCallback(
    (orderId: string, customerName?: string) => {
      if (typeof window === "undefined" || !("Notification" in window)) return;
      if (Notification.permission !== "granted") return;
      const cleanId = String(orderId || "").replace(/^#/, "");
      if (!cleanId || notifiedBrowserOrderIdsRef.current.has(cleanId)) return;
      notifiedBrowserOrderIdsRef.current.add(cleanId);

      const storeLabel = getSafeDisplayName(config?.name, "Top Food");
      const title = `🚨 Novo Pedido #${cleanId} - ${storeLabel}`;
      const body = customerName
        ? `Cliente: ${customerName}. Clique para aceitar o pedido.`
        : "Novo pedido aguardando aceite no painel.";

      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification(title, {
              body,
              tag: `topfood-order-${cleanId}`,
              requireInteraction: true,
            })
          )
          .catch(() => {
            try {
              new Notification(title, { body, tag: `topfood-order-${cleanId}` });
            } catch {
              // ignore
            }
          });
      } else {
        try {
          new Notification(title, { body, tag: `topfood-order-${cleanId}` });
        } catch {
          // ignore
        }
      }
    },
    [config?.name]
  );

  // Dispara alarme imediato ao receber evento em tempo real + notificação visual se em segundo plano
  useEffect(() => {
    if (!isAdminAuthed) return;

    const handleRealtimeNewOrder = (ev: Event) => {
      const customEv = ev as CustomEvent<{ order?: { id?: string; customerName?: string } }>;
      const incoming = customEv?.detail?.order;

      if (soundEnabledRef.current) {
        void playPendingOrderAlarm({ force: true }).then((played) => {
          if ((!played || document.hidden) && incoming?.id) {
            triggerBrowserVisualNotification(incoming.id, incoming.customerName);
          }
        });
      } else if (document.hidden && incoming?.id) {
        triggerBrowserVisualNotification(incoming.id, incoming.customerName);
      }
    };

    window.addEventListener("new-delivery-order-received", handleRealtimeNewOrder);
    return () => {
      window.removeEventListener("new-delivery-order-received", handleRealtimeNewOrder);
    };
  }, [isAdminAuthed, triggerBrowserVisualNotification]);

  // Atualiza título da aba enquanto houver pedidos pendentes aguardando aceite
  useEffect(() => {
    if (typeof document === "undefined") return;
    const baseTitle = document.title.replace(/^\(\d+\)\s*🚨\s*Novo Pedido!\s*-\s*/i, "");
    if (isAdminAuthed && hasPendingOrders) {
      document.title = `(${pendingOrders.length}) 🚨 Novo Pedido! - ${baseTitle || "Top Food"}`;
      return () => {
        document.title = baseTitle || "Top Food";
      };
    }
    return undefined;
  }, [isAdminAuthed, hasPendingOrders, pendingOrders.length]);

  const pendingOrdersRef = useRef(pendingOrders);
  pendingOrdersRef.current = pendingOrders;

  // =========================================================================
  // ALARME SONORO REPETITIVO (A CADA 5 SEGUNDOS) PARA PEDIDOS PENDENTES
  // =========================================================================
  useEffect(() => {
    if (!isAdminAuthed || !soundEnabled || !hasPendingOrders) {
      return;
    }

    // Toca imediatamente na detecção do pedido pendente
    void playPendingOrderAlarm().then((played) => {
      if (!played || document.hidden) {
        const firstPending = pendingOrdersRef.current[0];
        if (firstPending) {
          triggerBrowserVisualNotification(firstPending.id, firstPending.customerName);
        }
      }
    });

    // Repete a cada 5 segundos enquanto houver pedido pendente
    const alarmInterval = setInterval(() => {
      void playPendingOrderAlarm();
    }, 5000);

    return () => {
      clearInterval(alarmInterval);
    };
  }, [isAdminAuthed, soundEnabled, hasPendingOrders, pendingOrdersKey, triggerBrowserVisualNotification]);

  // INTERVALO DE 5 SEGUNDOS (5000ms):
  // Busca pedidos frescos da API em background no painel do lojista
  useEffect(() => {
    if (!isAdminAuthed) return;

    let isMounted = true;

    const pollInterval = setInterval(async () => {
      if (!isMounted) return;
      try {
        await refreshOrders();
      } catch {
        // Falha temporária de conexão ignorada silenciosamente
      }
    }, 5000);

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
    };
  }, [isAdminAuthed, refreshOrders]);

  if (!isAdminAuthed) {
    return <AdminLogin onBack={onExit} />;
  }

  // If user is Super Admin and has not selected any store at all, fallback to Super Admin Dashboard
  if (isSuperAdmin && !merchantTenant) {
    return (
      <SuperAdminPanel
        onManageStore={async (tenant) => {
          await selectTenant(tenant.slug, tenant);
          setSuperAdminViewingStore(tenant);
        }}
        onExit={onExit}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col w-full max-w-full overflow-x-hidden bg-slate-900 text-slate-100">
      {/* Aviso inicial exibido apenas se o dispositivo ainda não tiver aceite salvo no localStorage */}
      {!alarmConsentSaved && !audioUnlocked && soundEnabled && (
        <div
          id="mobile-audio-activation-banner"
          onClick={handleActivateAudio}
          className="bg-emerald-600/95 hover:bg-emerald-600 text-white px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm font-medium shadow-md transition z-40 shrink-0 border-b border-emerald-400/40 cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Volume2 className="h-4 w-4 shrink-0 text-emerald-200 animate-pulse" />
            <span className="truncate">
              <strong>Alarme de Pedidos:</strong> Toque na tela ou clique para ativar o som no celular
            </span>
          </div>
          <button
            type="button"
            id="btn-activate-mobile-audio"
            onClick={(e) => {
              e.stopPropagation();
              handleActivateAudio();
            }}
            className="bg-white hover:bg-emerald-50 text-emerald-950 font-black px-3 py-1 rounded-xl text-xs transition shadow-xs shrink-0 cursor-pointer flex items-center gap-1.5 active:scale-95"
          >
            <Volume2 className="h-3.5 w-3.5 text-emerald-800" />
            <span>Ativar Som do Alarme</span>
          </button>
        </div>
      )}

      {/* Aviso discreto exibido SOMENTE se o navegador bloquear a reprodução automática ao chegar um pedido */}
      {alarmConsentSaved && soundEnabled && audioBlocked && (
        <div
          id="mobile-audio-blocked-banner"
          onClick={handleRetryBlockedAudio}
          className="bg-amber-500/95 hover:bg-amber-500 text-slate-950 px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold shadow-sm transition z-40 shrink-0 border-b border-amber-300/60 cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Volume2 className="h-4 w-4 shrink-0 text-slate-900 animate-pulse" />
            <span className="truncate">
              Som bloqueado pelo navegador por falta de toque recente.
            </span>
          </div>
          <button
            type="button"
            id="btn-retry-blocked-audio"
            onClick={(e) => {
              e.stopPropagation();
              handleRetryBlockedAudio();
            }}
            className="bg-slate-950 hover:bg-slate-900 text-white font-bold px-3 py-1 rounded-lg text-xs transition shadow-xs shrink-0 cursor-pointer flex items-center gap-1.5 active:scale-95"
          >
            <Volume2 className="h-3.5 w-3.5 text-amber-400" />
            <span>Tocar e Reativar Som</span>
          </button>
        </div>
      )}

      {/* Alerta de Pedido Pendente com botão para aceitar imediatamente e parar o alarme */}
      {hasPendingOrders && (
        <div className="bg-gradient-to-r from-red-600 via-amber-600 to-red-600 px-3 sm:px-4 py-2 text-white shadow-lg flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm animate-pulse z-30 shrink-0 border-b border-amber-400/40">
          <div className="flex items-center gap-2 font-bold min-w-0">
            <Bell className="h-4 w-4 shrink-0 animate-bounce text-yellow-300" />
            <span className="truncate">
              🚨 {pendingOrders.length === 1 ? "1 novo pedido pendente!" : `${pendingOrders.length} novos pedidos pendentes!`} Alarme sonoro ativo (tocando a cada 5s).
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {tab !== "orders" && (
              <button
                type="button"
                onClick={() => handleTabChange("orders")}
                className="bg-slate-900/80 hover:bg-slate-900 text-white font-bold px-2.5 py-1 rounded-xl text-xs transition cursor-pointer"
              >
                Ver Pedidos
              </button>
            )}
            <button
              type="button"
              id="admin-btn-quick-accept-order"
              onClick={async () => {
                const firstPending = pendingOrders[0];
                if (firstPending) {
                  await updateOrderStatus(firstPending.id, "preparing");
                }
              }}
              className="bg-white hover:bg-slate-100 text-slate-950 font-black px-3.5 py-1 rounded-xl text-xs transition shadow-sm cursor-pointer"
              title="Aceitar pedido imediatamente e parar o alarme"
            >
              Aceitar Pedido
            </button>
          </div>
        </div>
      )}

      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between border-b border-slate-800 bg-slate-900 px-3 sm:px-4 py-2 sm:py-3 gap-2.5 sm:gap-3 w-full shrink-0">
        {/* Left: Voltar + Botão Ver Vitrine + Logo + Nome da Loja + Link */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 sm:flex-initial">
          {/* Seta Voltar (navegação para o portal / tela anterior) */}
          <button
            onClick={onExit}
            className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300 transition hover:bg-slate-700 hover:text-white"
            title="Voltar para o portal"
          >
            <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>

          {/* Botão Ver Vitrine da Loja (navegação interna na mesma aba) */}
          <button
            type="button"
            onClick={() => {
              const cleanSlug = getSafeSlug(config.slug, "loja");
              selectTenant(cleanSlug);
              if (onViewStoreFront) {
                onViewStoreFront(cleanSlug);
              } else if (typeof window !== "undefined") {
                // Atualiza o histórico HTML5 e carrega na mesma aba
                window.history.pushState({ view: "menu", slug: cleanSlug }, "", `/loja/${cleanSlug}`);
                window.dispatchEvent(new PopStateEvent("popstate"));
              }
            }}
            className="inline-flex h-8 sm:h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-emerald-500/15 border border-amber-500/30 hover:border-amber-400 hover:bg-slate-800 text-amber-300 hover:text-amber-200 px-2 sm:px-2.5 text-xs font-semibold shadow-xs transition active:scale-95 shrink-0 cursor-pointer"
            title="Ver a vitrine pública da loja"
          >
            <Store className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-400 shrink-0" />
            <span className="hidden xs:inline">Ver Vitrine</span>
          </button>

          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-800 border border-slate-700 text-base sm:text-xl shadow-inner">
              <StoreLogo logo={config.logo} name={config.name} className="h-full w-full object-cover" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-xs sm:text-sm md:text-base font-bold text-white leading-tight break-words">
                  {getSafeDisplayName(config.name, "Minha Lanchonete")}
                </h1>
                <span className="hidden sm:inline-block rounded-full bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-slate-400 border border-slate-700 shrink-0">
                  {isSuperAdmin ? "Super Admin" : "Lojista"}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <button
                  type="button"
                  onClick={async () => {
                    const storeUrl = getOfficialStoreUrl(config.slug);
                    const success = await copyTextToClipboard(storeUrl);
                    if (success) {
                      setCopiedStoreLink(true);
                      setTimeout(() => setCopiedStoreLink(false), 2500);
                    }
                  }}
                  className="flex items-center gap-1 font-mono text-[10px] sm:text-[11px] text-amber-400 hover:text-amber-300 transition shrink-0"
                  title="Clique para copiar o link oficial do cardápio"
                >
                  {copiedStoreLink ? (
                    <>
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                      <span className="text-emerald-400 font-semibold">Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3 w-3" />
                      <span className="truncate max-w-[120px] sm:max-w-[200px]">/loja/{getSafeSlug(config.slug, "loja")}</span>
                      <Copy className="h-3 w-3 text-slate-400 ml-0.5 hidden sm:inline" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Status "Loja Aberta" + Ponto Verde + Sininho + Recarga Redonda + Sair */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 ml-auto sm:ml-0">
          {/* Botão Atualizar compacto (apenas ícone redondo sem texto) */}
          <GlobalReloadButton
            variant="dark"
            showLabel={false}
            title="Atualizar pedidos e dados (permanece no painel)"
            onReload={handleRefreshPanelData}
            className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
          />

          {/* Status "Loja Aberta" com ponto verde */}
          <button
            id="admin-header-store-status-btn"
            type="button"
            onClick={toggleStore}
            className={`flex items-center gap-1.5 rounded-full px-2.5 sm:px-3 py-1 text-xs font-bold transition shrink-0 border ${
              isStoreOpen
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
                : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
            }`}
            title={isStoreOpen ? "Loja aberta para pedidos (clique para fechar)" : "Loja fechada (clique para abrir)"}
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                isStoreOpen ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
              }`}
            />
            <span className="whitespace-nowrap">{isStoreOpen ? "Loja Aberta" : "Loja Fechada"}</span>
          </button>

          {/* Sininho (Som) */}
          <button
            id="admin-header-sound-btn"
            type="button"
            onClick={() => {
              toggleSound();
              if (!soundEnabled) {
                saveAlarmConsent();
                setAlarmConsentSaved(true);
                void unlockAudioContext().then((ok) => {
                  setAudioUnlocked(ok);
                  setAudioBlocked(false);
                  if (ok) playAudioActivatedConfirmation();
                });
              }
            }}
            className={`flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl transition shrink-0 ${
              soundEnabled
                ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
                : "bg-slate-800 text-slate-500 hover:bg-slate-700 hover:text-slate-300"
            }`}
            title={soundEnabled ? "Som de novos pedidos ativado (clique para silenciar)" : "Som desativado (clique para ativar)"}
          >
            {soundEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
          </button>

          {/* Voltar ao Super Admin (exibido ESTRITAMENTE para o Super Admin gerenciando a loja) */}
          {isSuperAdmin && (
            <button
              id="admin-header-back-to-superadmin-btn"
              type="button"
              onClick={() => {
                setSuperAdminViewingStore(null);
                if (onGoToSuperAdmin) {
                  onGoToSuperAdmin();
                } else {
                  onExit();
                }
              }}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 px-2 sm:px-2.5 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25 transition shrink-0"
              title="Voltar ao Painel Geral do Super Admin"
            >
              <CornerUpLeft className="h-3.5 w-3.5" />
              <span className="hidden xs:inline sm:inline">Super Admin</span>
            </button>
          )}

          {/* Sair */}
          <button
            id="admin-header-logout-btn"
            type="button"
            onClick={async () => {
              await unregisterMerchantPushToken(config?.slug);
              logout();
              setSuperAdminViewingStore(null);
            }}
            className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-slate-800 text-slate-400 transition hover:bg-red-500/20 hover:text-red-400 shrink-0"
            title="Sair da conta"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Barra de navegação horizontal no topo (logo abaixo do cabeçalho) */}
      <nav
        id="store-admin-tabs-nav"
        aria-label="Navegação da loja"
        className="shrink-0 border-b border-slate-800 bg-slate-900 w-full z-20"
      >
        <div className="flex flex-row items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 w-full overflow-x-auto scrollbar-none whitespace-nowrap">
          <TabButton
            id="tab-btn-orders"
            active={tab === "orders"}
            onClick={() => handleTabChange("orders")}
            icon={<Package className="h-4 w-4" />}
          >
            Pedidos
            {unreadOrdersCount > 0 ? (
              hasPendingOrders ? (
                <span className="ml-1.5 flex items-center gap-1 rounded-full bg-red-500 px-2 py-0.5 text-xs font-black text-white animate-pulse">
                  <Bell className="h-3 w-3 animate-bounce" />
                  {unreadOrdersCount} novo{unreadOrdersCount > 1 ? "s" : ""}
                </span>
              ) : (
                <span className="ml-1.5 rounded-full bg-red-600 px-1.5 py-0.5 text-xs font-bold text-white">
                  {unreadOrdersCount}
                </span>
              )
            ) : null}
          </TabButton>
          <TabButton
            id="tab-btn-financial"
            active={tab === "financial"}
            onClick={() => handleTabChange("financial")}
            icon={<TrendingUp className={`h-4 w-4 ${tab === "financial" ? "text-amber-400" : "text-emerald-400"}`} />}
          >
            Financeiro
          </TabButton>
          <TabButton
            id="tab-btn-customers"
            active={tab === "customers"}
            onClick={() => handleTabChange("customers")}
            icon={<Users className="h-4 w-4" />}
          >
            Clientes
          </TabButton>
          <TabButton
            id="tab-btn-menu"
            active={tab === "menu"}
            onClick={() => handleTabChange("menu")}
            icon={<UtensilsCrossed className="h-4 w-4" />}
          >
            Cardápio
          </TabButton>
          <TabButton
            id="tab-btn-addons"
            active={tab === "addons"}
            onClick={() => handleTabChange("addons")}
            icon={<Layers className="h-4 w-4 text-amber-400" />}
          >
            Adicionais
            {addonGroups.length > 0 && (
              <span className="ml-1.5 rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300 border border-slate-700">
                {addonGroups.length}
              </span>
            )}
          </TabButton>
          <TabButton
            id="tab-btn-qrcode"
            active={tab === "qrcode"}
            onClick={() => handleTabChange("qrcode")}
            icon={<QrCode className="h-4 w-4 text-amber-400" />}
          >
            QR Code & Placa
          </TabButton>
          <TabButton
            id="tab-btn-settings"
            active={tab === "settings"}
            onClick={() => handleTabChange("settings")}
            icon={<Settings className="h-4 w-4" />}
          >
            Configurações
          </TabButton>

          <ForceAppUpdateButton
            variant="admin-dark"
            label="Atualizar Aplicativo"
            className="ml-auto"
          />
        </div>
      </nav>

      {/* Content */}
      <div className="flex-1 overflow-y-auto bg-gray-50 text-slate-900 w-full max-w-full overflow-x-hidden flex flex-col">
        {/* Topo do Painel do Lojista: Mensagem Dinâmica de Mensalidade */}
        {subInfo && (
          <div>
            {subInfo.status === "demo" || subInfo.status === "cancelled" ? (
              <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-950">
                <div className="flex items-center gap-2">
                  <span className="flex h-2.5 w-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
                  <span className="font-bold">
                    {subInfo.status === "cancelled"
                      ? "Assinatura Cancelada / Modo Demonstração"
                      : "Modo Demonstração / Aguardando Ativação"}
                  </span>
                  <span className="hidden sm:inline text-amber-800">
                    • Seu cardápio e pedidos continuam funcionando em modo demonstração.
                  </span>
                </div>
                <span className="text-[11px] font-semibold bg-amber-200/80 border border-amber-300 text-amber-950 px-2.5 py-0.5 rounded-full shrink-0">
                  {subInfo.status === "cancelled" ? "Assinatura Cancelada" : "Aguardando Ativação"}
                </span>
              </div>
            ) : (
              <div
                className={`border-b px-4 py-2 flex items-center justify-between gap-3 text-xs ${
                  subInfo.isOverdue
                    ? "bg-red-50 border-red-200 text-red-900"
                    : subInfo.isDueSoon
                    ? "bg-amber-50 border-amber-200 text-amber-900"
                    : "bg-emerald-50/80 border-emerald-200 text-emerald-900"
                }`}
              >
                <div className="flex items-center gap-2">
                  <Calendar
                    className={`h-3.5 w-3.5 shrink-0 ${
                      subInfo.isOverdue
                        ? "text-red-600"
                        : subInfo.isDueSoon
                        ? "text-amber-600"
                        : "text-emerald-600"
                    }`}
                  />
                  <span className="font-medium">
                    {subInfo.isOverdue || subInfo.isDueSoon ? (
                      <>
                        Sua mensalidade vence todo dia{" "}
                        <strong className="font-black text-slate-900">{subInfo.billingDay}</strong> •{" "}
                        <strong
                          className={
                            subInfo.isOverdue
                              ? "text-red-700 font-bold"
                              : subInfo.isDueToday
                              ? "text-amber-700 font-bold"
                              : "text-amber-800 font-bold"
                          }
                        >
                          {subInfo.isOverdue
                            ? `Vencida há ${Math.abs(subInfo.daysRemaining || 0)} dias`
                            : subInfo.isDueToday
                            ? "Vence hoje!"
                            : `Faltam ${subInfo.daysRemaining} dias`}
                        </strong>
                      </>
                    ) : (
                      <>
                        Plano Ativo • Vence todo dia{" "}
                        <strong className="font-black text-slate-900">{subInfo.billingDay}</strong> •{" "}
                        Próximo vencimento:{" "}
                        <strong className="text-slate-900 font-bold">{subInfo.dueDateFormatted}</strong>{" "}
                        (Faltam {subInfo.daysRemaining} dias)
                      </>
                    )}
                  </span>
                </div>

                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                    subInfo.isOverdue
                      ? "bg-red-100 border-red-300 text-red-800"
                      : subInfo.isDueToday
                      ? "bg-amber-100 border-amber-300 text-amber-800 animate-pulse"
                      : subInfo.isDueSoon
                      ? "bg-amber-100 border-amber-300 text-amber-800"
                      : "bg-emerald-100 border-emerald-300 text-emerald-800"
                  }`}
                >
                  {subInfo.isOverdue
                    ? "Vencida"
                    : subInfo.isDueToday
                    ? "Vence Hoje"
                    : subInfo.isDueSoon
                    ? `Faltam ${subInfo.daysRemaining}d`
                    : "Plano Ativo"}
                </span>
              </div>
            )}

            {/* Card com Chave PIX e WhatsApp se faltar <= 5 dias ou estiver vencido */}
            {subInfo.status !== "demo" && subInfo.status !== "cancelled" && (subInfo.isDueSoon || subInfo.isOverdue) && (
              <div
                className={`mx-3 sm:mx-6 mt-3 sm:mt-4 p-4 rounded-2xl border shadow-sm ${
                  subInfo.isOverdue
                    ? "bg-red-50 border-red-200 text-red-950"
                    : "bg-gradient-to-r from-amber-50 to-orange-50 border-amber-200 text-amber-950"
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        subInfo.isOverdue ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-sm sm:text-base">
                          {subInfo.isOverdue
                            ? `Atenção: Sua mensalidade venceu no dia ${subInfo.billingDay}`
                            : subInfo.isDueToday
                            ? `Lembrete: Sua mensalidade vence hoje (dia ${subInfo.billingDay})`
                            : `Lembrete: Sua mensalidade vence em ${subInfo.daysRemaining} dias (todo dia ${subInfo.billingDay})`}
                        </h4>
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${
                            subInfo.isOverdue
                              ? "bg-red-200 border-red-300 text-red-950 font-mono"
                              : "bg-amber-200 border-amber-300 text-amber-950 font-mono"
                          }`}
                        >
                          Valor da Mensalidade: R$ {(subInfo.monthlyFee || 49.9).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                        {subInfo.isOverdue
                          ? "Para manter sua loja online e ativa na rede sem interrupções, realize o pagamento via PIX e envie o comprovante para o nosso WhatsApp."
                          : "Garanta a continuidade das suas vendas online sem interrupção. Copie a chave PIX abaixo e envie o comprovante pelo WhatsApp."}
                      </p>
                    </div>
                  </div>

                  {/* Chave PIX e Botão WhatsApp */}
                  <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-2 shrink-0 self-start md:self-center">
                    <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs shadow-inner min-w-0">
                      <span className="text-slate-400 font-bold uppercase text-[10px] tracking-wider">
                        PIX:
                      </span>
                      <span
                        className="font-mono text-slate-800 font-semibold truncate select-all"
                        title={adminPixKey}
                      >
                        {adminPixKey}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyPix}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-slate-100 text-slate-700 text-xs font-semibold transition shrink-0 border border-slate-200"
                        title="Copiar Chave Pix"
                      >
                        {copiedPix ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-emerald-700 font-bold">Chave Pix Copiada!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-slate-500" />
                            <span>Copiar Chave Pix</span>
                          </>
                        )}
                      </button>
                    </div>

                    <a
                      href={proofWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-sm whitespace-nowrap active:scale-[0.98]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Enviar Comprovante no WhatsApp</span>
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <ErrorBoundary fallbackTitle="Erro ao carregar conteúdo da aba">
          {tab === "orders" && <AdminOrders newOrderIds={newOrderIds} />}
          {tab === "financial" && <AdminFinancialReport key={financialKey} />}
          {tab === "customers" && <AdminCustomers />}
          {tab === "menu" && <AdminMenu />}
          {tab === "addons" && <AdminAddons />}
          {tab === "qrcode" && <StoreQrCodePlate />}
          {tab === "settings" && <AdminSettings />}
        </ErrorBoundary>
      </div>
    </div>
  );
}

function TabButton({
  id,
  active,
  onClick,
  icon,
  children,
}: {
  id?: string;
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      className={`flex flex-row items-center justify-center gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 border ${
        active
          ? "border-amber-500/50 bg-amber-500/15 text-amber-400 shadow-sm"
          : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="whitespace-nowrap flex items-center gap-1.5">{children}</span>
    </button>
  );
}
