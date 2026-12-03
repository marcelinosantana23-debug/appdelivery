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
  ACTIVE_ORDERS_LIST_KEY,
  clearActiveOrder,
  getActiveOrdersList,
  getOrderBroadcastChannel,
  normalizeCleanOrderId,
  normalizeOrderStatus,
  saveActiveOrder,
  saveActiveOrdersList,
  updateActiveOrderStatus,
} from "@/utils/orderStorage";

const STORAGE_KEY = "topfood_active_order_id";
const ALT_STORAGE_KEY = "active_order_id";
const DATA_STORAGE_KEY = "topfood_active_order_data";
const STATUS_STORAGE_KEY = "topfood_active_order_status";

function readInitialOrdersSnapshot() {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    return getActiveOrdersList();
  } catch {
    return [];
  }
}

function areOrderListsEqual(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const itemA = a[i];
    const itemB = b[i];
    if (
      itemA.orderId !== itemB.orderId ||
      itemA.status !== itemB.status ||
      itemA.tenantSlug !== itemB.tenantSlug ||
      itemA.storeName !== itemB.storeName ||
      itemA.total !== itemB.total ||
      itemA.orderType !== itemB.orderType ||
      itemA.completedAt !== itemB.completedAt
    ) {
      return false;
    }
  }
  return true;
}

export const OrderContext = createContext(null);

export function OrderProvider({ children }) {
  const initialOrdersRef = useRef(null);
  if (!initialOrdersRef.current) {
    initialOrdersRef.current = readInitialOrdersSnapshot();
  }

  const [orders, setOrders] = useState(() => initialOrdersRef.current);
  const [orderDetailsById, setOrderDetailsById] = useState({});
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [isDismissed, setIsDismissed] = useState(false);

  // Mantém a lista e os IDs sincronizados no localStorage a cada atualização do estado global
  useEffect(() => {
    if (typeof window === "undefined") return;
    saveActiveOrdersList(orders);
  }, [orders]);

  // Recupera a lista de pedidos ativos a partir do localStorage (ao mudar de tela, aba ou foco)
  const recoverOrderState = useCallback(() => {
    if (typeof window === "undefined") return null;

    const latestList = readInitialOrdersSnapshot();
    setOrders((prev) => (areOrderListsEqual(prev, latestList) ? prev : latestList));

    setExpandedOrderId((prevExpanded) => {
      if (!prevExpanded) return null;
      const cleanExp = normalizeCleanOrderId(prevExpanded);
      const stillExists = latestList.some(
        (item) => normalizeCleanOrderId(item.orderId) === cleanExp
      );
      return stillExists ? prevExpanded : null;
    });

    return latestList[0] ? latestList[0].orderId : null;
  }, []);

  // Adiciona ou atualiza um pedido na lista global sem sobrescrever pedidos de outras lojas
  const setOrderId = useCallback((nextId, extra) => {
    if (!nextId) {
      clearActiveOrder();
      setOrders([]);
      setOrderDetailsById({});
      setExpandedOrderId(null);
      setIsDismissed(false);
      return;
    }

    const cleanId = String(nextId).trim();
    const normCleanId = normalizeCleanOrderId(cleanId);
    if (!normCleanId) return;

    const currentList = getActiveOrdersList();
    const existing = currentList.find(
      (item) => normalizeCleanOrderId(item.orderId) === normCleanId
    );
    const resolvedSlug =
      (extra && extra.tenantSlug) || (existing && existing.tenantSlug) || undefined;
    const resolvedStatus = normalizeOrderStatus(
      (extra && extra.status) || (existing && existing.status) || "received"
    );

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

    const refreshedList = getActiveOrdersList();
    setOrders(refreshedList);
    setIsDismissed(false);
  }, []);

  const syncOrderStatus = useCallback((rawStatus, updatedOrder, targetOrderId) => {
    const norm = normalizeOrderStatus(rawStatus);
    const resolvedId =
      targetOrderId || (updatedOrder && updatedOrder.id ? updatedOrder.id : null);

    if (updatedOrder && updatedOrder.id) {
      const cleanKey = normalizeCleanOrderId(updatedOrder.id);
      if (cleanKey) {
        setOrderDetailsById((prev) => {
          const existing = prev[cleanKey];
          if (
            existing &&
            normalizeOrderStatus(existing.status) === normalizeOrderStatus(updatedOrder.status) &&
            existing.total === updatedOrder.total &&
            (existing.items ? existing.items.length : 0) ===
              (updatedOrder.items ? updatedOrder.items.length : 0) &&
            existing.orderType === updatedOrder.orderType
          ) {
            return prev;
          }
          return {
            ...prev,
            [cleanKey]: updatedOrder,
          };
        });
      }
    }

    if (resolvedId) {
      updateActiveOrderStatus(norm, resolvedId);
    } else {
      updateActiveOrderStatus(norm);
    }

    const refreshedList = getActiveOrdersList();
    setOrders((prev) => (areOrderListsEqual(prev, refreshedList) ? prev : refreshedList));
  }, []);

  const setActiveOrder = useCallback(
    (orderOrUpdater) => {
      if (typeof orderOrUpdater === "function") {
        setOrderDetailsById((prev) => {
          const primaryId = orders[0] ? normalizeCleanOrderId(orders[0].orderId) : "";
          const prevOrder = primaryId ? prev[primaryId] || null : null;
          const nextOrder = orderOrUpdater(prevOrder);
          if (!nextOrder || !nextOrder.id) return prev;
          const cleanKey = normalizeCleanOrderId(nextOrder.id);
          return { ...prev, [cleanKey]: nextOrder };
        });
        return;
      }

      if (orderOrUpdater && orderOrUpdater.id) {
        const cleanKey = normalizeCleanOrderId(orderOrUpdater.id);
        setOrderDetailsById((prev) => ({
          ...prev,
          [cleanKey]: orderOrUpdater,
        }));
      }
    },
    [orders]
  );

  const removeOrder = useCallback((targetOrderId) => {
    if (!targetOrderId) return;
    const cleanTarget = normalizeCleanOrderId(targetOrderId);
    clearActiveOrder(targetOrderId);

    const remainingList = getActiveOrdersList();
    setOrders(remainingList);

    setOrderDetailsById((prev) => {
      if (!prev[cleanTarget]) return prev;
      const copy = { ...prev };
      delete copy[cleanTarget];
      return copy;
    });

    setExpandedOrderId((prevExpanded) =>
      prevExpanded && normalizeCleanOrderId(prevExpanded) === cleanTarget
        ? null
        : prevExpanded
    );
  }, []);

  const clearOrder = useCallback(
    (targetOrderId) => {
      if (targetOrderId) {
        removeOrder(targetOrderId);
        return;
      }
      clearActiveOrder();
      setOrders([]);
      setOrderDetailsById({});
      setExpandedOrderId(null);
      setIsDismissed(false);
    },
    [removeOrder]
  );

  const toggleExpandOrder = useCallback((targetOrderId) => {
    if (!targetOrderId) {
      setExpandedOrderId(null);
      return;
    }
    const cleanTarget = normalizeCleanOrderId(targetOrderId);
    setExpandedOrderId((prev) =>
      prev && normalizeCleanOrderId(prev) === cleanTarget ? null : cleanTarget
    );
  }, []);

  // Listeners globais para recuperar/sincronizar a lista ao mudar de tela, aba ou foco
  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    recoverOrderState();

    const handleStorage = (e) => {
      if (
        !e ||
        !e.key ||
        e.key === ACTIVE_ORDERS_LIST_KEY ||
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
      if (detail && Array.isArray(detail.orders)) {
        setOrders((prev) => (areOrderListsEqual(prev, detail.orders) ? prev : detail.orders));
      } else {
        recoverOrderState();
      }
      if (detail && detail.order && detail.order.id) {
        const cleanKey = normalizeCleanOrderId(detail.order.id);
        setOrderDetailsById((prev) => ({
          ...prev,
          [cleanKey]: detail.order,
        }));
      }
      setIsDismissed(false);
    };

    const handleCustomCleared = (e) => {
      const detail = e && e.detail ? e.detail : null;
      if (detail && detail.orderId) {
        const cleanRemoved = normalizeCleanOrderId(detail.orderId);
        setOrderDetailsById((prev) => {
          if (!prev[cleanRemoved]) return prev;
          const copy = { ...prev };
          delete copy[cleanRemoved];
          return copy;
        });
        setExpandedOrderId((prevExp) =>
          prevExp && normalizeCleanOrderId(prevExp) === cleanRemoved ? null : prevExp
        );
        recoverOrderState();
      } else {
        setOrders([]);
        setOrderDetailsById({});
        setExpandedOrderId(null);
      }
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
        handleCustomCleared({ detail: data.orderId ? { orderId: data.orderId } : null });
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

  const primaryOrderData = orders[0] || null;
  const primaryOrderId = primaryOrderData ? primaryOrderData.orderId : null;
  const primaryOrderStatus = primaryOrderData
    ? normalizeOrderStatus(primaryOrderData.status)
    : "received";
  const primaryActiveOrder = primaryOrderId
    ? orderDetailsById[normalizeCleanOrderId(primaryOrderId)] || null
    : null;

  const value = useMemo(
    () => ({
      orders,
      orderDetailsById,
      expandedOrderId,
      orderId: primaryOrderId,
      activeOrderData: primaryOrderData,
      orderStatus: primaryOrderStatus,
      activeOrder: primaryActiveOrder,
      tenantSlug: primaryOrderData ? primaryOrderData.tenantSlug || null : null,
      isDismissed,
      setOrderId,
      addOrderToTracker: setOrderId,
      setActiveOrder,
      syncOrderStatus,
      removeOrder,
      clearOrder,
      recoverOrderState,
      setExpandedOrderId,
      toggleExpandOrder,
      setIsDismissed,
    }),
    [
      orders,
      orderDetailsById,
      expandedOrderId,
      primaryOrderId,
      primaryOrderData,
      primaryOrderStatus,
      primaryActiveOrder,
      isDismissed,
      setOrderId,
      setActiveOrder,
      syncOrderStatus,
      removeOrder,
      clearOrder,
      recoverOrderState,
      toggleExpandOrder,
    ]
  );

  return createElement(OrderContext.Provider, { value }, children);
}

export function useOrder() {
  const context = useContext(OrderContext);
  if (!context) {
    return {
      orders: [],
      orderDetailsById: {},
      expandedOrderId: null,
      orderId: null,
      activeOrderData: null,
      orderStatus: "received",
      activeOrder: null,
      tenantSlug: null,
      isDismissed: false,
      setOrderId: () => {},
      addOrderToTracker: () => {},
      setActiveOrder: () => {},
      syncOrderStatus: () => {},
      removeOrder: () => {},
      clearOrder: () => {},
      recoverOrderState: () => null,
      setExpandedOrderId: () => {},
      toggleExpandOrder: () => {},
      setIsDismissed: () => {},
    };
  }
  return context;
}

export default OrderContext;
