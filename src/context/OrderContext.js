import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  clearActiveOrder,
  getActiveOrderData,
  getOrderBroadcastChannel,
  normalizeOrderStatus,
  saveActiveOrder,
  updateActiveOrderStatus,
} from "@/utils/orderStorage";

const STORAGE_KEY = "topfood_active_order_id";
const ALT_STORAGE_KEY = "active_order_id";
const DATA_STORAGE_KEY = "topfood_active_order_data";
const STATUS_STORAGE_KEY = "topfood_active_order_status";

function readInitialOrderSnapshot() {
  if (typeof window === "undefined") {
    return {
      orderId: null,
      orderData: null,
      status: "received",
    };
  }

  try {
    const active = getActiveOrderData();
    if (active && active.orderId) {
      return {
        orderId: String(active.orderId),
        orderData: active,
        status: normalizeOrderStatus(active.status),
      };
    }

    const fallbackId =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem(ALT_STORAGE_KEY);
    if (fallbackId) {
      const cleanId = String(fallbackId).trim();
      if (cleanId) {
        const storedStatus = normalizeOrderStatus(
          window.localStorage.getItem(STATUS_STORAGE_KEY)
        );
        return {
          orderId: cleanId,
          orderData: {
            orderId: cleanId,
            status: storedStatus,
            timestamp: Date.now(),
          },
          status: storedStatus,
        };
      }
    }
  } catch {
    // Silencioso caso localStorage esteja bloqueado
  }

  return {
    orderId: null,
    orderData: null,
    status: "received",
  };
}

export const OrderContext = createContext(null);

export function OrderProvider({ children }) {
  const initialRef = useRef(null);
  if (!initialRef.current) {
    initialRef.current = readInitialOrderSnapshot();
  }

  const [orderId, setOrderIdState] = useState(() => initialRef.current.orderId);
  const [activeOrderData, setActiveOrderData] = useState(
    () => initialRef.current.orderData
  );
  const [orderStatus, setOrderStatus] = useState(() => initialRef.current.status);
  const [activeOrder, setActiveOrder] = useState(null);
  const [isDismissed, setIsDismissed] = useState(false);

  // Salva o ID do pedido no localStorage a cada atualização do estado global
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (orderId) {
        const clean = String(orderId).trim();
        if (clean) {
          window.localStorage.setItem(STORAGE_KEY, clean);
          window.localStorage.setItem(ALT_STORAGE_KEY, clean);
        }
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.removeItem(ALT_STORAGE_KEY);
      }
    } catch {
      // Ignora erro de quota ou modo privado
    }
  }, [orderId]);

  // Recupera o estado completo a partir do localStorage (usado ao mudar de tela ou focar o app)
  const recoverOrderState = useCallback(() => {
    if (typeof window === "undefined") return null;

    const snapshot = readInitialOrderSnapshot();
    if (snapshot.orderId) {
      setOrderIdState((prev) =>
        prev === snapshot.orderId ? prev : snapshot.orderId
      );
      setActiveOrderData(snapshot.orderData);
      setOrderStatus(snapshot.status);
      return snapshot.orderId;
    }

    setOrderIdState(null);
    setActiveOrderData(null);
    setActiveOrder(null);
    setOrderStatus("received");
    return null;
  }, []);

  // Define/atualiza o ID do pedido e persiste imediatamente no localStorage
  const setOrderId = useCallback((nextId, extra) => {
    if (!nextId) {
      clearActiveOrder();
      setOrderIdState(null);
      setActiveOrderData(null);
      setActiveOrder(null);
      setOrderStatus("received");
      setIsDismissed(false);
      return;
    }

    const cleanId = String(nextId).trim();
    if (!cleanId) return;

    const existing = getActiveOrderData();
    const resolvedSlug =
      (extra && extra.tenantSlug) || (existing && existing.tenantSlug) || undefined;
    const resolvedStatus = normalizeOrderStatus(
      (extra && extra.status) || (existing && existing.status) || "received"
    );

    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, cleanId);
        window.localStorage.setItem(ALT_STORAGE_KEY, cleanId);
      } catch {
        // Ignora erro de storage
      }
    }

    saveActiveOrder(cleanId, resolvedSlug, {
      storeName:
        (extra && extra.storeName) || (existing && existing.storeName) || undefined,
      total:
        extra && extra.total !== undefined
          ? extra.total
          : existing
          ? existing.total
          : undefined,
      status: resolvedStatus,
      orderType:
        (extra && extra.orderType) ||
        (existing && existing.orderType) ||
        "delivery",
    });

    const refreshed = getActiveOrderData();
    setOrderIdState(cleanId);
    setActiveOrderData(
      refreshed || {
        orderId: cleanId,
        tenantSlug: resolvedSlug,
        status: resolvedStatus,
        timestamp: Date.now(),
      }
    );
    setOrderStatus(resolvedStatus);
    setIsDismissed(false);
  }, []);

  const syncOrderStatus = useCallback((rawStatus, updatedOrder) => {
    const norm = normalizeOrderStatus(rawStatus);
    setOrderStatus(norm);
    if (updatedOrder) {
      setActiveOrder(updatedOrder);
      if (updatedOrder.id) {
        const cleanId = String(updatedOrder.id).trim();
        setOrderIdState((prev) => (prev === cleanId ? prev : cleanId));
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(STORAGE_KEY, cleanId);
            window.localStorage.setItem(ALT_STORAGE_KEY, cleanId);
          } catch {
            // ignore
          }
        }
      }
    }
    updateActiveOrderStatus(norm);
    const refreshed = getActiveOrderData();
    if (refreshed) {
      setActiveOrderData(refreshed);
    }
  }, []);

  const clearOrder = useCallback(() => {
    clearActiveOrder();
    setOrderIdState(null);
    setActiveOrderData(null);
    setActiveOrder(null);
    setOrderStatus("received");
    setIsDismissed(false);
  }, []);

  // Listeners globais para recuperar/sincronizar o estado ao mudar de tela, aba ou foco
  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    recoverOrderState();

    const handleStorage = (e) => {
      if (
        !e ||
        !e.key ||
        e.key === STORAGE_KEY ||
        e.key === ALT_STORAGE_KEY ||
        e.key === DATA_STORAGE_KEY ||
        e.key === STATUS_STORAGE_KEY
      ) {
        recoverOrderState();
        setIsDismissed(false);
      }
    };

    const handleScreenOrRouteChange = () => {
      recoverOrderState();
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        recoverOrderState();
      }
    };

    const handleCustomUpdated = (e) => {
      const detail = e && e.detail ? e.detail : null;
      if (detail && detail.orderId) {
        const incomingId = String(detail.orderId).trim();
        setOrderIdState(incomingId);
        if (detail.orderData) {
          setActiveOrderData(detail.orderData);
        }
        if (detail.status) {
          setOrderStatus(normalizeOrderStatus(detail.status));
        }
        setIsDismissed(false);
      } else {
        recoverOrderState();
      }
    };

    const handleCustomCleared = () => {
      setOrderIdState(null);
      setActiveOrderData(null);
      setActiveOrder(null);
      setOrderStatus("received");
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("popstate", handleScreenOrRouteChange);
    window.addEventListener("hashchange", handleScreenOrRouteChange);
    window.addEventListener("topfood-screen-changed", handleScreenOrRouteChange);
    window.addEventListener("topfood-active-order-updated", handleCustomUpdated);
    window.addEventListener("topfood-active-order-cleared", handleCustomCleared);
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    const bc = getOrderBroadcastChannel();
    const handleBcMessage = (e) => {
      const data = e && e.data ? e.data : null;
      if (!data) return;
      if (data.type === "ACTIVE_ORDER_UPDATED" || data.type === "ORDER_STATUS_CHANGED") {
        recoverOrderState();
        setIsDismissed(false);
      } else if (data.type === "ACTIVE_ORDER_CLEARED") {
        handleCustomCleared();
      }
    };
    if (bc) {
      bc.addEventListener("message", handleBcMessage);
    }

    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("popstate", handleScreenOrRouteChange);
      window.removeEventListener("hashchange", handleScreenOrRouteChange);
      window.removeEventListener("topfood-screen-changed", handleScreenOrRouteChange);
      window.removeEventListener("topfood-active-order-updated", handleCustomUpdated);
      window.removeEventListener("topfood-active-order-cleared", handleCustomCleared);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      if (bc) {
        bc.removeEventListener("message", handleBcMessage);
      }
    };
  }, [recoverOrderState]);

  const value = useMemo(
    () => ({
      orderId,
      activeOrderData,
      orderStatus,
      activeOrder,
      tenantSlug: activeOrderData ? activeOrderData.tenantSlug || null : null,
      isDismissed,
      setOrderId,
      setActiveOrder,
      syncOrderStatus,
      clearOrder,
      recoverOrderState,
      setIsDismissed,
    }),
    [
      orderId,
      activeOrderData,
      orderStatus,
      activeOrder,
      isDismissed,
      setOrderId,
      syncOrderStatus,
      clearOrder,
      recoverOrderState,
    ]
  );

  return createElement(OrderContext.Provider, { value }, children);
}

export function useOrder() {
  const context = useContext(OrderContext);
  if (!context) {
    return {
      orderId: null,
      activeOrderData: null,
      orderStatus: "received",
      activeOrder: null,
      tenantSlug: null,
      isDismissed: false,
      setOrderId: () => {},
      setActiveOrder: () => {},
      syncOrderStatus: () => {},
      clearOrder: () => {},
      recoverOrderState: () => null,
      setIsDismissed: () => {},
    };
  }
  return context;
}

export default OrderContext;
