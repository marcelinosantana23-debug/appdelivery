import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  PackageCheck,
  ChefHat,
  Bike,
  ShoppingBag,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  X,
  Phone,
  MapPin,
  CreditCard,
  Sparkles,
  RefreshCw,
  UtensilsCrossed,
  Store,
} from "lucide-react";
import type { Order, OrderStatus } from "@/types";
import { fetchOrderDetailsApi } from "@/services/api";
import { useStore } from "@/context/StoreContext";
import { useOrder } from "@/context/OrderContext";
import { formatPrice, getOrderKind } from "@/utils/order";
import {
  normalizeCleanOrderId,
  normalizeOrderStatus,
  type StoredActiveOrder,
} from "@/utils/orderStorage";
import { isStoreAdminRoute, playOrderStatusUpdateChime } from "@/utils/audio";

const SOUND_RANK_KEY_PREFIX = "topfood_notified_stage_";
const notifiedStageByOrderMap = new Map<string, number>();

function getStageSoundRank(status: OrderStatus): number {
  switch (status) {
    case "received":
      return 0;
    case "preparing":
      return 1;
    case "delivering":
      return 2;
    case "done":
      return 3;
    case "cancelled":
    default:
      return -1;
  }
}

function readNotifiedStageRank(cleanId: string, fallbackStatus: OrderStatus): number {
  if (!cleanId) return getStageSoundRank(fallbackStatus);
  const memRank = notifiedStageByOrderMap.get(cleanId);
  if (typeof memRank === "number") {
    return memRank;
  }
  let sessionRank = -1;
  if (typeof window !== "undefined") {
    try {
      const raw = sessionStorage.getItem(`${SOUND_RANK_KEY_PREFIX}${cleanId}`);
      if (raw !== null) {
        const parsed = Number(raw);
        if (!Number.isNaN(parsed)) {
          sessionRank = parsed;
        }
      }
    } catch {
      // ignore
    }
  }
  const fallbackRank = getStageSoundRank(fallbackStatus);
  const baseline = Math.max(sessionRank, fallbackRank, 0);
  notifiedStageByOrderMap.set(cleanId, baseline);
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(`${SOUND_RANK_KEY_PREFIX}${cleanId}`, String(baseline));
    } catch {
      // ignore
    }
  }
  return baseline;
}

function saveNotifiedStageRank(cleanId: string, rank: number): void {
  if (!cleanId) return;
  notifiedStageByOrderMap.set(cleanId, rank);
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(`${SOUND_RANK_KEY_PREFIX}${cleanId}`, String(rank));
    } catch {
      // ignore
    }
  }
}

function maybePlayAdvancementChime(cleanId: string, nextStatus: OrderStatus): void {
  if (!cleanId || isStoreAdminRoute()) return;
  const nextRank = getStageSoundRank(nextStatus);
  if (nextRank < 1) return;
  const prevNotifiedRank = readNotifiedStageRank(cleanId, "received");
  if (nextRank > prevNotifiedRank) {
    saveNotifiedStageRank(cleanId, nextRank);
    playOrderStatusUpdateChime(nextStatus);
  }
}

const AUTO_HIDE_FINAL_STAGE_MS = 6000;
const AUTO_DISMISSED_KEY_PREFIX = "topfood_auto_dismissed_order_";
const FINAL_STAGE_TS_PREFIX = "topfood_final_stage_ts_";
const autoDismissedOrdersSet = new Set<string>();

function isOrderAutoDismissed(cleanId: string): boolean {
  if (!cleanId) return false;
  if (autoDismissedOrdersSet.has(cleanId)) return true;
  if (typeof window !== "undefined") {
    try {
      if (sessionStorage.getItem(`${AUTO_DISMISSED_KEY_PREFIX}${cleanId}`) === "1") {
        autoDismissedOrdersSet.add(cleanId);
        return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

function markOrderAutoDismissed(cleanId: string): void {
  if (!cleanId) return;
  autoDismissedOrdersSet.add(cleanId);
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(`${AUTO_DISMISSED_KEY_PREFIX}${cleanId}`, "1");
      sessionStorage.removeItem(`${FINAL_STAGE_TS_PREFIX}${cleanId}`);
    } catch {
      // ignore
    }
  }
}

function getOrSetFinalStageTimestamp(cleanId: string): number {
  const now = Date.now();
  if (!cleanId || typeof window === "undefined") return now;
  try {
    const raw = sessionStorage.getItem(`${FINAL_STAGE_TS_PREFIX}${cleanId}`);
    if (raw) {
      const parsed = Number(raw);
      if (!Number.isNaN(parsed) && parsed > 0) {
        return parsed;
      }
    }
    sessionStorage.setItem(`${FINAL_STAGE_TS_PREFIX}${cleanId}`, String(now));
  } catch {
    // ignore
  }
  return now;
}

interface FloatingOrderTrackerProps {
  currentTenantSlug?: string;
  hasFloatingCart?: boolean;
}

interface ActiveOrderFooterItemProps {
  item: StoredActiveOrder;
  cachedOrder?: Order | null;
  currentTenantSlug?: string;
  isExpanded: boolean;
  isRefreshing: boolean;
  refreshSuccess: boolean;
  refreshError?: string | null;
  lastCheckedAt?: string;
  onRefreshOrder: () => void;
  onToggleExpand: () => void;
  onSyncStatus: (rawStatus: OrderStatus | string, updatedOrder?: Order | null) => void;
  onRemoveOrder: () => void;
}

function ActiveOrderFooterItem({
  item,
  cachedOrder,
  currentTenantSlug,
  isExpanded,
  isRefreshing,
  refreshSuccess,
  refreshError,
  lastCheckedAt,
  onRefreshOrder,
  onToggleExpand,
  onSyncStatus,
  onRemoveOrder,
}: ActiveOrderFooterItemProps) {
  const { config, orders: storeOrders, tenants } = useStore();
  const orderId = item.orderId;
  const cleanId = normalizeCleanOrderId(orderId);
  const status = normalizeOrderStatus(item.status);

  const [localOrder, setLocalOrder] = useState<Order | null>(cachedOrder || null);
  const order = cachedOrder || localOrder;

  const [isPickup, setIsPickup] = useState(() => item.orderType === "pickup");
  const [isCompletedCelebration, setIsCompletedCelebration] = useState(
    () => status === "done"
  );
  const [localCheckTime, setLocalCheckTime] = useState<string>(() => {
    return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  });
  const lastCheckTime = lastCheckedAt || localCheckTime;
  const removalTimerRef = useRef<NodeJS.Timeout | null>(null);

  const statusRef = useRef<OrderStatus>(status);
  statusRef.current = status;

  const localOrderRef = useRef<Order | null>(order);
  localOrderRef.current = order;

  const isMountedRef = useRef(true);
  const onSyncStatusRef = useRef(onSyncStatus);
  onSyncStatusRef.current = onSyncStatus;
  const onRemoveOrderRef = useRef(onRemoveOrder);
  onRemoveOrderRef.current = onRemoveOrder;

  const effectiveTenantSlug = item.tenantSlug || currentTenantSlug || config.slug;

  const orderStoreConfig = useMemo(() => {
    if (effectiveTenantSlug && tenants && tenants.length > 0) {
      const found = tenants.find(
        (t) =>
          t.slug?.toLowerCase() === effectiveTenantSlug.toLowerCase() ||
          t.id?.toLowerCase() === effectiveTenantSlug.toLowerCase()
      );
      if (found) {
        return {
          ...config,
          name: found.name || item.storeName || config.name,
          slug: found.slug || config.slug,
          whatsapp: found.whatsapp || config.whatsapp,
        };
      }
    }
    if (item.storeName || (effectiveTenantSlug && config.slug && effectiveTenantSlug !== config.slug)) {
      return {
        ...config,
        name: item.storeName || effectiveTenantSlug || "Loja",
        slug: effectiveTenantSlug || config.slug,
        whatsapp: effectiveTenantSlug === config.slug ? config.whatsapp : "",
      };
    }
    return config;
  }, [effectiveTenantSlug, tenants, config, item.storeName]);

  const storeDisplayName =
    item.storeName || orderStoreConfig.name || effectiveTenantSlug || "Loja";

  const orderKind = useMemo(() => {
    if (!order && (isPickup || item.orderType === "pickup")) return "retirada" as const;
    if (!order && item.orderType === "dine_in") return "mesa" as const;
    return getOrderKind(order);
  }, [order, isPickup, item.orderType]);

  const isDineIn = orderKind === "mesa";
  const isPickupOrder = orderKind === "retirada";

  const currentStepNumber = useMemo(() => {
    const s = normalizeOrderStatus(status);
    switch (s) {
      case "received":
        return 1;
      case "preparing":
        return 2;
      case "delivering":
        return 3;
      case "done":
        return 4;
      default:
        return 1;
    }
  }, [status]);

  const step3Label = useMemo(() => {
    if (isDineIn) return "Pronto para Servir na Mesa";
    if (isPickupOrder) return "Pronto para Retirada no Balcão";
    return "Saiu para Entrega";
  }, [isDineIn, isPickupOrder]);

  const step3ShortLabel = useMemo(() => {
    if (isDineIn) return "Pronto na Mesa";
    if (isPickupOrder) return "Pronto no Balcão";
    return "Saiu p/ Entrega";
  }, [isDineIn, isPickupOrder]);

  const step3Icon = useMemo(() => {
    if (isDineIn) return UtensilsCrossed;
    if (isPickupOrder) return ShoppingBag;
    return Bike;
  }, [isDineIn, isPickupOrder]);

  const stepsConfig = useMemo(
    () => [
      {
        step: 1,
        key: "received",
        label: "Pedido Recebido",
        shortLabel: "Recebido",
        icon: PackageCheck,
      },
      {
        step: 2,
        key: "preparing",
        label: "Pedido Aceito",
        shortLabel: "Aceito",
        icon: ChefHat,
      },
      {
        step: 3,
        key: "delivering",
        label: step3Label,
        shortLabel: step3ShortLabel,
        icon: step3Icon,
      },
    ],
    [step3Label, step3ShortLabel, step3Icon]
  );

  const storeWhatsAppUrl = useMemo(() => {
    const phone = orderStoreConfig.whatsapp ? orderStoreConfig.whatsapp.replace(/\D/g, "") : "";
    if (!phone || !orderId) return null;
    const msg = encodeURIComponent(
      `Olá! Gostaria de acompanhar meu pedido #${orderId} na loja ${storeDisplayName}.`
    );
    return `https://wa.me/55${phone}?text=${msg}`;
  }, [orderStoreConfig.whatsapp, storeDisplayName, orderId]);

  const isFinalStage = status === "delivering" || status === "done";
  const isCancelled = status === "cancelled";

  // Garante que ao atingir a etapa final (pronto / concluído / entregue) ou cancelamento,
  // a barra permaneça visível por 6 segundos e suma automaticamente sem reabrir depois
  useEffect(() => {
    if (!cleanId) return undefined;

    if (!isFinalStage && !isCancelled) {
      if (removalTimerRef.current) {
        clearTimeout(removalTimerRef.current);
        removalTimerRef.current = null;
      }
      return undefined;
    }

    if (isOrderAutoDismissed(cleanId)) {
      onRemoveOrderRef.current();
      return undefined;
    }

    let delayMs = 3500;
    if (isFinalStage) {
      const reachedAt = getOrSetFinalStageTimestamp(cleanId);
      const elapsed = Date.now() - reachedAt;
      delayMs = Math.max(0, AUTO_HIDE_FINAL_STAGE_MS - elapsed);
    }

    if (removalTimerRef.current) {
      clearTimeout(removalTimerRef.current);
      removalTimerRef.current = null;
    }

    removalTimerRef.current = setTimeout(() => {
      removalTimerRef.current = null;
      markOrderAutoDismissed(cleanId);
      if (!isMountedRef.current) return;
      setIsCompletedCelebration(false);
      onRemoveOrderRef.current();
    }, delayMs);

    return () => {
      if (removalTimerRef.current) {
        clearTimeout(removalTimerRef.current);
        removalTimerRef.current = null;
      }
    };
  }, [cleanId, isFinalStage, isCancelled]);

  const applyStatusUpdate = useCallback(
    (rawStatus: OrderStatus | string, updatedOrder?: Order | null) => {
      if (!isMountedRef.current) return;
      const normStatus = normalizeOrderStatus(rawStatus);
      const prevStatus = statusRef.current;

      const nextRank = getStageSoundRank(normStatus);
      const prevRank = getStageSoundRank(prevStatus);
      // Ignora regressões tardias de cache antigo (exceto cancelamento)
      if (
        prevStatus !== "cancelled" &&
        normStatus !== "cancelled" &&
        nextRank >= 0 &&
        prevRank >= 0 &&
        nextRank < prevRank
      ) {
        return;
      }

      const prevOrder = localOrderRef.current;
      const hasStatusChanged = normStatus !== prevStatus;
      const needsOrderHydration = Boolean(
        updatedOrder &&
          (!prevOrder ||
            normalizeOrderStatus(prevOrder.status) !== normStatus ||
            (updatedOrder.items?.length || 0) !== (prevOrder.items?.length || 0))
      );

      if (updatedOrder && needsOrderHydration) {
        setLocalOrder(updatedOrder);
        setIsPickup(
          updatedOrder.orderType === "pickup" ||
            (updatedOrder as any).delivery_type === "pickup"
        );
      }

      statusRef.current = normStatus;
      const now = new Date();
      setLocalCheckTime(now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));

      if (hasStatusChanged || needsOrderHydration) {
        onSyncStatusRef.current(normStatus, updatedOrder);
      }

      if (hasStatusChanged) {
        maybePlayAdvancementChime(cleanId, normStatus);

        if (normStatus === "done") {
          setIsCompletedCelebration(true);
        }
      }
    },
    [cleanId]
  );

  // Registra estágio inicial já conhecido deste pedido sem tocar som ao montar/trocar de tela
  useEffect(() => {
    if (!cleanId) return;
    readNotifiedStageRank(cleanId, statusRef.current);
  }, [cleanId]);

  // Sincroniza caso o StoreContext carregue o mesmo pedido na memória (estritamente pelo cleanId)
  useEffect(() => {
    if (!cleanId || isStoreAdminRoute()) return;
    const matchingOrder = storeOrders.find(
      (o) =>
        o.id === orderId ||
        o.id === `#${cleanId}` ||
        normalizeCleanOrderId(o.id) === cleanId
    );
    if (!matchingOrder) return;
    const incomingNorm = normalizeOrderStatus(matchingOrder.status);
    const hasChanged = incomingNorm !== statusRef.current;
    const needsHydration = !localOrderRef.current;
    if (hasChanged || needsHydration) {
      applyStatusUpdate(matchingOrder.status, matchingOrder);
    }
  }, [storeOrders, orderId, cleanId, applyStatusUpdate]);

  // Carga pontual inicial no banco para este pedido específico (com AbortController no cleanup)
  useEffect(() => {
    if (!cleanId) return;
    let isActive = true;
    const controller = new AbortController();

    fetchOrderDetailsApi(cleanId, effectiveTenantSlug, {
      signal: controller.signal,
      timeoutMs: 10000,
    })
      .then((res) => {
        if (!isActive || !res.success || !res.order) return;
        const norm = normalizeOrderStatus(res.order.status);

        if (norm === "cancelled") {
          markOrderAutoDismissed(cleanId);
          onRemoveOrderRef.current();
          return;
        }

        applyStatusUpdate(norm, res.order);
        if (norm === "done") {
          setIsCompletedCelebration(true);
        }
      })
      .catch(() => {});

    return () => {
      isActive = false;
      controller.abort();
    };
  }, [cleanId, effectiveTenantSlug, applyStatusUpdate]);

  // Dispara refresh individualizado deste orderId gerenciado pelo estado refreshingOrders[cleanId]
  const handleRefreshStatus = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (!cleanId || isRefreshing) return;
      onRefreshOrder();
    },
    [cleanId, isRefreshing, onRefreshOrder]
  );

  // SSE em tempo real individualizado por ID do pedido + sincronização ao retornar foco
  useEffect(() => {
    if (!cleanId || isCompletedCelebration) return;

    let isActive = true;
    let eventSource: EventSource | null = null;
    let lastErrorFetchAt = 0;

    try {
      const sseUrl = `/api/orders/${encodeURIComponent(cleanId)}/stream`;
      eventSource = new EventSource(sseUrl);

      const handleEventMessage = (e: MessageEvent) => {
        if (!isActive) return;
        try {
          const payload = JSON.parse(e.data);
          if (payload && payload.status) {
            applyStatusUpdate(payload.status, payload.order);
          }
        } catch (err) {
          console.warn("Erro ao ler evento de status SSE:", err);
        }
      };

      eventSource.addEventListener("status_update", handleEventMessage);
      eventSource.onmessage = handleEventMessage;
      eventSource.onerror = () => {
        if (!isActive) return;
        const nowMs = Date.now();
        if (nowMs - lastErrorFetchAt < 10000) return;
        lastErrorFetchAt = nowMs;
        fetchOrderDetailsApi(cleanId, effectiveTenantSlug)
          .then((res) => {
            if (isActive && res.success && res.order?.status) {
              applyStatusUpdate(res.order.status, res.order);
            }
          })
          .catch(() => {});
      };
    } catch (err) {
      console.warn("EventSource SSE não suportado:", err);
    }

    const handleFocusSync = () => {
      if (!isActive) return;
      if (document.visibilityState === "visible") {
        fetchOrderDetailsApi(cleanId, effectiveTenantSlug)
          .then((res) => {
            if (isActive && res.success && res.order?.status) {
              applyStatusUpdate(res.order.status, res.order);
            }
          })
          .catch(() => {});
      }
    };

    window.addEventListener("focus", handleFocusSync);
    document.addEventListener("visibilitychange", handleFocusSync);

    return () => {
      isActive = false;
      if (eventSource) {
        eventSource.close();
      }
      window.removeEventListener("focus", handleFocusSync);
      document.removeEventListener("visibilitychange", handleFocusSync);
    };
  }, [cleanId, isCompletedCelebration, applyStatusUpdate, effectiveTenantSlug]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (removalTimerRef.current) clearTimeout(removalTimerRef.current);
    };
  }, []);

  const getStatusDetails = () => {
    const norm = normalizeOrderStatus(status);
    if (norm === "received") {
      return {
        badge: "Pedido Recebido",
        shortBadge: "Recebido",
        title: "Pedido Recebido!",
        description: "Seu pedido foi registrado e aguarda confirmação da cozinha.",
        accentColor: "text-amber-600 dark:text-amber-400",
        badgeBg:
          "bg-amber-100 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300",
        pulseColor: "bg-amber-500",
        icon: PackageCheck,
      };
    }
    if (norm === "preparing") {
      return {
        badge: "Pedido Aceito",
        shortBadge: "Aceito",
        title: "Pedido Aceito! 🍳",
        description: isDineIn
          ? "Seu pedido foi aceito e está sendo preparado pelo chef."
          : isPickupOrder
          ? "Seu pedido foi aceito e está em preparo para o balcão."
          : "A cozinha aceitou seu pedido e está preparando com todo cuidado.",
        accentColor: "text-orange-600 dark:text-orange-400",
        badgeBg:
          "bg-orange-100 dark:bg-orange-950/60 border-orange-200 dark:border-orange-800/60 text-orange-800 dark:text-orange-300",
        pulseColor: "bg-orange-500",
        icon: ChefHat,
      };
    }
    if (norm === "delivering") {
      if (isDineIn) {
        return {
          badge: "Pronto para Servir na Mesa",
          shortBadge: "Pronto na Mesa",
          title: "Pronto para Servir na Mesa! 🍽️",
          description: "Seus pratos já estão prontos e sendo levados até a sua mesa.",
          accentColor: "text-purple-600 dark:text-purple-400",
          badgeBg:
            "bg-purple-100 dark:bg-purple-950/60 border-purple-200 dark:border-purple-800/60 text-purple-800 dark:text-purple-300",
          pulseColor: "bg-purple-500",
          icon: UtensilsCrossed,
        };
      }
      if (isPickupOrder) {
        return {
          badge: "Pronto para Retirada no Balcão",
          shortBadge: "Pronto no Balcão",
          title: "Pronto para Retirada no Balcão! 🛍️",
          description: "Seu pedido já está pronto! Você já pode retirar no balcão da loja.",
          accentColor: "text-emerald-600 dark:text-emerald-400",
          badgeBg:
            "bg-emerald-100 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300",
          pulseColor: "bg-emerald-500",
          icon: ShoppingBag,
        };
      }
      return {
        badge: "Saiu para Entrega",
        shortBadge: "Saiu p/ Entrega",
        title: "Saiu para Entrega! 🛵",
        description: "O entregador já está a caminho com seu pedido.",
        accentColor: "text-blue-600 dark:text-blue-400",
        badgeBg:
          "bg-blue-100 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-300",
        pulseColor: "bg-blue-500",
        icon: Bike,
      };
    }
    if (norm === "done") {
      return {
        badge: isDineIn ? "Servido na Mesa" : isPickupOrder ? "Pedido Retirado" : "Pedido Entregue",
        shortBadge: isDineIn ? "Servido" : isPickupOrder ? "Retirado" : "Entregue",
        title: isDineIn
          ? "Servido na Mesa! 🎉"
          : isPickupOrder
          ? "Pedido Retirado! 🎉"
          : "Pedido Entregue! 🎉",
        description: "Seu pedido foi finalizado com sucesso. Bom apetite!",
        accentColor: "text-emerald-600 dark:text-emerald-400",
        badgeBg:
          "bg-emerald-100 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300",
        pulseColor: "bg-emerald-500",
        icon: CheckCircle2,
      };
    }
    return {
      badge: "Cancelado",
      shortBadge: "Cancelado",
      title: "Pedido Cancelado",
      description: "Este pedido foi cancelado pelo estabelecimento.",
      accentColor: "text-red-600 dark:text-red-400",
      badgeBg:
        "bg-red-100 dark:bg-red-950/60 border-red-200 dark:border-red-800/60 text-red-800 dark:text-red-300",
      pulseColor: "bg-red-500",
      icon: X,
    };
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    markOrderAutoDismissed(cleanId);
    onRemoveOrder();
  };

  if (status === "cancelled" && !order) {
    return null;
  }

  const details = getStatusDetails();
  const ActiveIcon = details.icon;
  const displayTotal = order?.total ?? item.total ?? 0;

  // MODO COMPACTO / MINIMIZADO (padrão no rodapé para exibir vários pedidos simultâneos)
  if (!isExpanded) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onToggleExpand}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggleExpand();
          }
        }}
        className={`relative overflow-hidden rounded-2xl border border-gray-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg transition-all duration-200 cursor-pointer hover:border-gray-300 dark:hover:border-slate-700 ${
          status === "done" || status === "delivering" ? "ring-2 ring-emerald-500/50" : "shadow-black/10"
        }`}
      >
        <div className="h-1 w-full bg-gray-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-700 ease-out ${
              status === "done" || status === "delivering"
                ? "bg-emerald-500 w-full"
                : status === "preparing"
                ? "bg-orange-500 w-1/2"
                : "bg-amber-500 w-1/4"
            }`}
          />
        </div>

        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div
              className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${details.badgeBg}`}
            >
              <ActiveIcon className={`h-4 w-4 ${details.accentColor}`} />
              {status !== "done" && status !== "cancelled" && (
                <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full ${details.pulseColor} opacity-75`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${details.pulseColor}`}
                  />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 text-xs font-bold text-gray-900 dark:text-white truncate max-w-[130px] sm:max-w-[180px]">
                  <Store className="h-3 w-3 text-gray-400 shrink-0" />
                  <span className="truncate">{storeDisplayName}</span>
                </span>
                <span className="font-mono text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                  #{orderId}
                </span>
              </div>

              <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none ${details.badgeBg}`}
                >
                  {details.shortBadge}
                </span>
                {displayTotal > 0 && (
                  <span className="text-[11px] font-bold text-gray-700 dark:text-gray-200">
                    {formatPrice(displayTotal, orderStoreConfig)}
                  </span>
                )}
                {refreshSuccess && (
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    • Atualizado
                  </span>
                )}
                {refreshError && (
                  <span className="text-[10px] text-red-600 dark:text-red-400 font-semibold">
                    • {refreshError}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleRefreshStatus}
              disabled={isRefreshing}
              aria-busy={isRefreshing}
              aria-label={`Atualizar status do pedido #${orderId} da loja ${storeDisplayName}`}
              data-refresh-order-id={cleanId}
              title={`Atualizar status do pedido #${orderId} (${storeDisplayName})`}
              className="flex h-7 w-7 sm:w-auto sm:px-2 items-center justify-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[11px] font-bold transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3 w-3 ${isRefreshing ? "animate-spin text-amber-600" : ""}`}
              />
              <span className="hidden sm:inline">{isRefreshing ? "..." : "Atualizar"}</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand();
              }}
              title="Expandir detalhes do pedido"
              className="flex h-7 items-center gap-1 px-2 rounded-lg bg-gray-100 dark:bg-slate-800 text-[11px] font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              <span className="hidden xs:inline sm:inline">Detalhes</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleRemove}
              title="Remover pedido da barra"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // MODO EXPANDIDO (detalhes do pedido específico selecionado, mantendo os demais na lista)
  return (
    <div
      className={`relative overflow-hidden rounded-2xl sm:rounded-3xl border border-gray-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-2xl transition-all duration-300 ${
        status === "done" || status === "delivering"
          ? "ring-2 ring-emerald-500/50 shadow-emerald-500/10"
          : "shadow-black/15 hover:shadow-black/20"
      }`}
    >
      {/* Barra de destaque superior de progresso animado */}
      <div className="h-1.5 w-full bg-gray-100 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full transition-all duration-700 ease-out ${
            status === "done" || status === "delivering"
              ? "bg-emerald-500 w-full"
              : status === "preparing"
              ? "bg-orange-500 w-1/2"
              : "bg-amber-500 w-1/4"
          }`}
        />
      </div>

      <div className="p-3.5 sm:p-4">
        {/* Cabeçalho do Card Expandido */}
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div
              className={`relative flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl border ${details.badgeBg} shadow-sm`}
            >
              <ActiveIcon className={`h-5 w-5 sm:h-6 sm:w-6 ${details.accentColor}`} />
              {status !== "done" && status !== "cancelled" && (
                <span className="absolute -top-1 -right-1 flex h-3 w-3">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full ${details.pulseColor} opacity-75`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-3 w-3 ${details.pulseColor}`}
                  />
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-gray-900 dark:text-white truncate max-w-[160px]">
                  {storeDisplayName}
                </span>
                <span className="font-mono text-xs font-bold text-gray-500 dark:text-gray-400">
                  #{orderId}
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-bold ${details.badgeBg}`}
                >
                  {details.badge}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300 font-medium truncate">
                {details.description}
              </p>
              <p className="mt-0.5 text-[10px] sm:text-[11px] text-gray-500 dark:text-gray-400 font-medium flex items-center gap-1 flex-wrap">
                <span>
                  Última atualização às{" "}
                  <strong className="text-gray-700 dark:text-gray-200 font-semibold">
                    {lastCheckTime}
                  </strong>
                </span>
                {refreshSuccess && (
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    • Atualizado!
                  </span>
                )}
                {refreshError && (
                  <span className="text-red-600 dark:text-red-400 font-semibold">
                    • {refreshError}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRefreshStatus}
              disabled={isRefreshing}
              aria-busy={isRefreshing}
              aria-label={`Atualizar status do pedido #${orderId} da loja ${storeDisplayName}`}
              data-refresh-order-id={cleanId}
              className="flex h-8 items-center gap-1.5 px-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-xs font-bold transition cursor-pointer shadow-2xs disabled:opacity-60 shrink-0"
              title={`Buscar status atualizado do pedido #${orderId} (${storeDisplayName})`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-amber-600" : ""}`}
              />
              <span className="hidden sm:inline">
                {isRefreshing ? "Atualizando..." : "Atualizar Status"}
              </span>
              <span className="sm:hidden">{isRefreshing ? "..." : "Atualizar"}</span>
            </button>

            {displayTotal > 0 ? (
              <span className="hidden sm:inline-block text-xs font-bold text-gray-800 dark:text-gray-100 bg-gray-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                {formatPrice(displayTotal, orderStoreConfig)}
              </span>
            ) : null}

            <button
              type="button"
              onClick={onToggleExpand}
              className="flex h-8 items-center gap-1 px-2 rounded-xl bg-gray-100 dark:bg-slate-800 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-slate-700 transition cursor-pointer"
              title="Minimizar pedido"
            >
              <span className="hidden sm:inline">Minimizar</span>
              <ChevronDown className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleRemove}
              title="Remover pedido da barra"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-gray-400 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Linha do tempo com as 3 etapas dinâmicas */}
        <div className="mt-3.5 pt-2 border-t border-gray-100 dark:border-slate-800/80">
          <div className="relative flex items-center justify-between">
            <div className="absolute left-4 right-4 top-4 -translate-y-1/2 h-1 bg-gray-200 dark:bg-slate-800 -z-0 rounded-full" />

            <div
              className="absolute left-4 top-4 -translate-y-1/2 h-1 bg-emerald-500 -z-0 rounded-full transition-all duration-700 ease-out"
              style={{
                width:
                  currentStepNumber === 1
                    ? "0%"
                    : currentStepNumber === 2
                    ? "50%"
                    : "calc(100% - 2rem)",
              }}
            />

            {stepsConfig.map((s) => {
              const isPast = s.step < currentStepNumber;
              const isCurrent = s.step === currentStepNumber;
              const StepIcon = s.icon;

              let nodeStyles =
                "bg-gray-100 dark:bg-slate-800 text-gray-400 dark:text-gray-500 border border-gray-200 dark:border-slate-700";
              let labelStyles = "text-gray-400 dark:text-gray-500 font-medium";

              if (isPast) {
                nodeStyles = "bg-emerald-500 text-white shadow-sm";
                labelStyles = "text-emerald-700 dark:text-emerald-400 font-semibold";
              } else if (isCurrent) {
                if (s.key === "received") {
                  nodeStyles = "bg-amber-500 text-white shadow-md ring-4 ring-amber-500/20";
                  labelStyles = "text-amber-800 dark:text-amber-300 font-bold";
                } else if (s.key === "preparing") {
                  nodeStyles = "bg-orange-500 text-white shadow-md ring-4 ring-orange-500/20";
                  labelStyles = "text-orange-800 dark:text-orange-300 font-bold";
                } else if (s.key === "delivering") {
                  nodeStyles = "bg-blue-500 text-white shadow-md ring-4 ring-blue-500/20";
                  labelStyles = "text-blue-800 dark:text-blue-300 font-bold";
                } else {
                  nodeStyles = "bg-emerald-500 text-white shadow-md ring-4 ring-emerald-500/20";
                  labelStyles = "text-emerald-800 dark:text-emerald-300 font-bold";
                }
              }

              return (
                <div
                  key={s.step}
                  className="relative z-10 flex flex-col items-center flex-1 text-center"
                >
                  <div
                    className={`relative flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full transition-all duration-300 ${nodeStyles}`}
                  >
                    {isPast ? (
                      <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 stroke-[2.5]" />
                    ) : (
                      <StepIcon className={`h-4 w-4 sm:h-4.5 sm:w-4.5 ${isCurrent ? "scale-110" : ""}`} />
                    )}

                    {isCurrent && status !== "done" && status !== "cancelled" && (
                      <span className="absolute inset-0 -z-10 animate-ping rounded-full bg-current opacity-30" />
                    )}
                  </div>

                  <span
                    className={`mt-1.5 text-[10px] sm:text-[11px] leading-tight transition-colors ${labelStyles}`}
                  >
                    <span className="hidden sm:inline">{s.label}</span>
                    <span className="sm:hidden">{s.shortLabel}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Aviso de conclusão comemorativo automático */}
        {isCompletedCelebration && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-2.5 text-xs text-emerald-800 dark:text-emerald-200 animate-fade-in">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="font-semibold">Pedido concluído! O aviso sumirá em instantes.</span>
            </div>
            <span className="text-[10px] text-emerald-600 font-mono">Concluído</span>
          </div>
        )}

        {/* Resumo detalhado do pedido expandido */}
        <div className="mt-3.5 pt-3 border-t border-gray-100 dark:border-slate-800 text-xs space-y-2.5 animate-slide-down">
          {order?.items && order.items.length > 0 ? (
            <div className="rounded-xl bg-gray-50 dark:bg-slate-800/60 p-2.5 space-y-1.5">
              <p className="font-bold text-gray-700 dark:text-gray-300 text-[11px] uppercase tracking-wider">
                Itens do Pedido:
              </p>
              <div className="max-h-36 overflow-y-auto space-y-1 divide-y divide-gray-100 dark:divide-slate-700/50">
                {(order?.items || []).map((orderItem, idx) => {
                  const productPrice = orderItem?.product?.price ?? (orderItem as any)?.price ?? 0;
                  const productName =
                    orderItem?.product?.name || (orderItem as any)?.name || "Item";
                  const selectedOptions = Array.isArray(orderItem?.selectedOptions)
                    ? orderItem.selectedOptions
                    : [];
                  const itemTotal =
                    orderItem?.totalPrice ??
                    (productPrice +
                      selectedOptions.reduce((acc, opt) => acc + (opt?.price || 0), 0)) *
                      (orderItem?.quantity || 1);
                  return (
                    <div key={idx} className="flex justify-between items-start pt-1 first:pt-0">
                      <span className="text-gray-800 dark:text-gray-200 font-medium">
                        {orderItem?.quantity || 1}x {productName}
                      </span>
                      <span className="text-gray-500 dark:text-gray-400 font-mono">
                        {formatPrice(itemTotal, orderStoreConfig)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex items-center gap-2 rounded-xl bg-gray-50 dark:bg-slate-800/60 p-2 text-gray-700 dark:text-gray-300">
              <MapPin className="h-4 w-4 text-gray-400 shrink-0" />
              <span className="truncate">
                {isDineIn
                  ? "Consumo no Local (Mesa)"
                  : isPickupOrder
                  ? "Retirada no Balcão da Loja"
                  : order?.address
                  ? `${order.address.street}, ${order.address.number}`
                  : "Entrega em Domicílio"}
              </span>
            </div>

            <div className="flex items-center gap-2 rounded-xl bg-gray-50 dark:bg-slate-800/60 p-2 text-gray-700 dark:text-gray-300">
              <CreditCard className="h-4 w-4 text-gray-400 shrink-0" />
              <span className="capitalize truncate">
                Pagamento: {order?.paymentMethod || "Não informado"}
              </span>
            </div>
          </div>

          {storeWhatsAppUrl && (
            <a
              href={storeWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 px-3 transition text-xs shadow-sm"
            >
              <Phone className="h-3.5 w-3.5" />
              Falar com {storeDisplayName} no WhatsApp
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export function FloatingOrderTracker({
  currentTenantSlug,
  hasFloatingCart = false,
}: FloatingOrderTrackerProps) {
  const {
    orders,
    orderDetailsById,
    expandedOrderId,
    isDismissed,
    syncOrderStatus,
    removeOrder,
    toggleExpandOrder,
  } = useOrder();

  // Estado individualizado estritamente por orderId (nunca compartilhado entre lojas/pedidos)
  const [refreshingOrders, setRefreshingOrders] = useState<Record<string, boolean>>({});
  const [refreshSuccessOrders, setRefreshSuccessOrders] = useState<Record<string, boolean>>({});
  const [refreshErrorOrders, setRefreshErrorOrders] = useState<Record<string, string | null>>({});
  const [lastCheckByOrder, setLastCheckByOrder] = useState<Record<string, string>>({});

  const refreshingOrdersRef = useRef<Record<string, boolean>>({});
  refreshingOrdersRef.current = refreshingOrders;

  const abortControllersRef = useRef<Record<string, AbortController>>({});
  const successTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const errorTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const trackerMountedRef = useRef(true);

  useEffect(() => {
    trackerMountedRef.current = true;
    const controllersMap = abortControllersRef.current;
    const successMap = successTimersRef.current;
    const errorMap = errorTimersRef.current;
    return () => {
      trackerMountedRef.current = false;
      Object.values(controllersMap).forEach((ctrl) => {
        try {
          ctrl.abort();
        } catch {
          // ignore
        }
      });
      Object.values(successMap).forEach((t) => clearTimeout(t));
      Object.values(errorMap).forEach((t) => clearTimeout(t));
    };
  }, []);

  const handleRefreshOrder = useCallback(
    async (targetOrderId: string, orderTenantSlug?: string) => {
      const cleanId = normalizeCleanOrderId(targetOrderId);
      if (!cleanId || refreshingOrdersRef.current[cleanId]) return;

      // Cancela apenas eventual requisição anterior pendente deste mesmo orderId
      if (abortControllersRef.current[cleanId]) {
        try {
          abortControllersRef.current[cleanId].abort();
        } catch {
          // ignore
        }
      }

      const controller = new AbortController();
      abortControllersRef.current[cleanId] = controller;

      setRefreshingOrders((prev) => ({ ...prev, [cleanId]: true }));
      setRefreshSuccessOrders((prev) => ({ ...prev, [cleanId]: false }));
      setRefreshErrorOrders((prev) => ({ ...prev, [cleanId]: null }));

      try {
        const res = await fetchOrderDetailsApi(cleanId, orderTenantSlug, {
          signal: controller.signal,
          timeoutMs: 10000,
        });

        if (!trackerMountedRef.current) return;

        const checkedAt = new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        });
        setLastCheckByOrder((prev) => ({ ...prev, [cleanId]: checkedAt }));

        if (res.success && res.order) {
          const returnedCleanId = normalizeCleanOrderId(res.order.id || cleanId);
          if (returnedCleanId === cleanId) {
            const normStatus = normalizeOrderStatus(res.order.status);
            maybePlayAdvancementChime(cleanId, normStatus);

            if (normStatus === "cancelled") {
              markOrderAutoDismissed(cleanId);
              removeOrder(targetOrderId);
            } else {
              syncOrderStatus(normStatus, res.order, targetOrderId);
              setRefreshSuccessOrders((prev) => ({ ...prev, [cleanId]: true }));
              if (successTimersRef.current[cleanId]) {
                clearTimeout(successTimersRef.current[cleanId]);
              }
              successTimersRef.current[cleanId] = setTimeout(() => {
                if (trackerMountedRef.current) {
                  setRefreshSuccessOrders((prev) => ({ ...prev, [cleanId]: false }));
                }
              }, 2500);
            }
          }
        } else {
          const errorMsg = res.error || "Falha ao atualizar";
          setRefreshErrorOrders((prev) => ({ ...prev, [cleanId]: errorMsg }));
          if (errorTimersRef.current[cleanId]) {
            clearTimeout(errorTimersRef.current[cleanId]);
          }
          errorTimersRef.current[cleanId] = setTimeout(() => {
            if (trackerMountedRef.current) {
              setRefreshErrorOrders((prev) => ({ ...prev, [cleanId]: null }));
            }
          }, 3000);
        }
      } catch (err) {
        console.warn(`Erro ao atualizar pedido #${cleanId}:`, err);
        if (trackerMountedRef.current) {
          setRefreshErrorOrders((prev) => ({ ...prev, [cleanId]: "Erro de rede" }));
          if (errorTimersRef.current[cleanId]) {
            clearTimeout(errorTimersRef.current[cleanId]);
          }
          errorTimersRef.current[cleanId] = setTimeout(() => {
            if (trackerMountedRef.current) {
              setRefreshErrorOrders((prev) => ({ ...prev, [cleanId]: null }));
            }
          }, 3000);
        }
      } finally {
        if (abortControllersRef.current[cleanId] === controller) {
          delete abortControllersRef.current[cleanId];
        }
        if (trackerMountedRef.current) {
          setRefreshingOrders((prev) => ({ ...prev, [cleanId]: false }));
        }
      }
    },
    [removeOrder, syncOrderStatus]
  );

  const visibleOrders = useMemo(
    () =>
      (orders || []).filter(
        (activeItem) => !isOrderAutoDismissed(normalizeCleanOrderId(activeItem.orderId))
      ),
    [orders]
  );

  if (visibleOrders.length === 0 || isDismissed) {
    return null;
  }

  return (
    <div
      id="floating-order-tracker"
      className={`fixed left-0 right-0 z-40 px-3 sm:px-4 pointer-events-none transition-all duration-300 ${
        hasFloatingCart ? "bottom-24 sm:bottom-28" : "bottom-3 sm:bottom-4"
      }`}
    >
      <div className="mx-auto max-w-xl pointer-events-auto max-h-[60vh] overflow-y-auto space-y-2 pr-0.5">
        {visibleOrders.map((activeItem) => {
          const cleanId = normalizeCleanOrderId(activeItem.orderId);
          const isExpanded = Boolean(
            expandedOrderId && normalizeCleanOrderId(expandedOrderId) === cleanId
          );
          const itemTenantSlug = activeItem.tenantSlug || currentTenantSlug;
          return (
            <ActiveOrderFooterItem
              key={cleanId || activeItem.orderId}
              item={activeItem}
              cachedOrder={orderDetailsById[cleanId] || null}
              currentTenantSlug={currentTenantSlug}
              isExpanded={isExpanded}
              isRefreshing={Boolean(refreshingOrders[cleanId])}
              refreshSuccess={Boolean(refreshSuccessOrders[cleanId])}
              refreshError={refreshErrorOrders[cleanId] || null}
              lastCheckedAt={lastCheckByOrder[cleanId]}
              onRefreshOrder={() => handleRefreshOrder(activeItem.orderId, itemTenantSlug)}
              onToggleExpand={() => toggleExpandOrder(cleanId)}
              onSyncStatus={(rawStatus, updatedOrder) =>
                syncOrderStatus(rawStatus, updatedOrder, activeItem.orderId)
              }
              onRemoveOrder={() => {
                markOrderAutoDismissed(cleanId);
                removeOrder(activeItem.orderId);
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export const FloatingOrderStatus = FloatingOrderTracker;
export const OrderTracker = FloatingOrderTracker;
