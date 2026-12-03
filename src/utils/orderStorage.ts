import type { OrderStatus, OrderType } from "@/types";

export interface StoredActiveOrder {
  orderId: string;
  tenantSlug?: string;
  storeName?: string;
  total?: number;
  status?: OrderStatus;
  orderType?: OrderType;
  timestamp: number;
  completedAt?: number;
}

const STORAGE_KEY = "topfood_active_order_id";
const ALT_STORAGE_KEY = "active_order_id";
const DATA_STORAGE_KEY = "topfood_active_order_data";
const STATUS_STORAGE_KEY = "topfood_active_order_status";

export function toStandardStatus(raw: string | undefined | null): string {
  if (!raw) return "PENDENTE";
  const s = String(raw).toUpperCase().trim().replace(/[\s-]+/g, "_");
  if (
    s === "PENDENTE" ||
    s === "RECEIVED" ||
    s === "PENDING" ||
    s === "RECEBIDO" ||
    s === "NOVO"
  ) {
    return "PENDENTE";
  }
  if (
    s === "EM_PREPARO" ||
    s === "PREPARING" ||
    s === "EM_PRODUCAO" ||
    s === "PRODUCAO" ||
    s === "PREPARANDO" ||
    s === "CONFIRMED" ||
    s === "ACEITO" ||
    s === "PEDIDO_ACEITO"
  ) {
    return "EM_PREPARO";
  }
  if (
    s === "PRONTO" ||
    s === "READY" ||
    s === "PRONTO_BALCAO" ||
    s === "PRONTO_NO_BALCAO" ||
    s === "PRONTO_COZINHA" ||
    s === "PRONTO_MESA" ||
    s === "PRONTO_PARA_RETIRADA" ||
    s === "PRONTO_PARA_SERVIR"
  ) {
    return "PRONTO";
  }
  if (
    s === "SAIU_PARA_ENTREGA" ||
    s === "DELIVERING" ||
    s === "A_CAMINHO" ||
    s === "DISPATCHED" ||
    s === "OUT_FOR_DELIVERY" ||
    s === "EM_ENTREGA"
  ) {
    return "SAIU_PARA_ENTREGA";
  }
  if (
    s === "ENTREGUE" ||
    s === "DONE" ||
    s === "COMPLETED" ||
    s === "DELIVERED" ||
    s === "CONCLUIDO" ||
    s === "CONCLUÍDO" ||
    s === "FINALIZADO" ||
    s === "SERVIDO"
  ) {
    return "ENTREGUE";
  }
  if (s === "CANCELADO" || s === "CANCELLED" || s === "CANCELED") {
    return "CANCELADO";
  }
  return s;
}

export function toLegacyStatus(raw: string | undefined | null): OrderStatus {
  const std = toStandardStatus(raw);
  switch (std) {
    case "PENDENTE":
      return "received";
    case "EM_PREPARO":
      return "preparing";
    case "PRONTO":
    case "SAIU_PARA_ENTREGA":
      return "delivering";
    case "ENTREGUE":
      return "done";
    case "CANCELADO":
      return "cancelled";
    default:
      return "received";
  }
}

export function getStatusRank(raw: string | undefined | null): number {
  const std = toStandardStatus(raw);
  switch (std) {
    case "PENDENTE":
      return 0;
    case "EM_PREPARO":
      return 1;
    case "PRONTO":
      return 2;
    case "SAIU_PARA_ENTREGA":
      return 3;
    case "ENTREGUE":
      return 4;
    case "CANCELADO":
      return 99;
    default:
      return 0;
  }
}

export function getNextOrderStatus(
  currentStatus: string | undefined | null,
  isPickupOrDineIn: boolean = false
): string {
  const std = toStandardStatus(currentStatus);
  switch (std) {
    case "PENDENTE":
      // Botão 1 do lojista: "Aceitar Pedido" -> em preparo
      return "EM_PREPARO";
    case "EM_PREPARO":
      // Botão 2 (final e único): "Pronto / Concluir"
      //   delivery -> "Saiu para Entrega" | retirada -> "Pronto para Retirada" | mesa -> "Pronto para Servir"
      return isPickupOrDineIn ? "PRONTO" : "SAIU_PARA_ENTREGA";
    default:
      // Pedido já concluído pelo lojista (PRONTO / SAIU_PARA_ENTREGA / ENTREGUE): não há terceira ação
      return std;
  }
}

/** Pedido já passou pela etapa final do lojista (Pronto/Concluir) ou foi cancelado. */
export function isOrderConcluded(status: string | undefined | null): boolean {
  const rank = getStatusRank(status);
  return rank >= 2;
}

export function getStatusStepIndex(status: string | undefined | null): number {
  if (!status) return 0;
  const s = toStandardStatus(status);
  switch (s) {
    case "PENDENTE":
      return 0; // 1. Pedido Recebido
    case "EM_PREPARO":
      return 1; // 2. Pedido Aceito
    case "PRONTO":
    case "SAIU_PARA_ENTREGA":
      return 2; // 3. Saiu para Entrega / Pronto para Retirada no Balcão / Pronto para Servir na Mesa
    case "ENTREGUE":
      return 3; // 4. Finalizado / Entregue
    default:
      return 0;
  }
}

/**
 * Normaliza qualquer variante de status de pedido (ex: português, inglês, banco D1)
 * para o enum estrito OrderStatus ("received" | "preparing" | "delivering" | "done" | "cancelled")
 */
export function normalizeOrderStatus(raw: string | undefined | null): OrderStatus {
  if (!raw) return "received";
  const s = String(raw).toLowerCase().trim().replace(/[\s-]+/g, "_");
  if (
    s === "pending" ||
    s === "recebido" ||
    s === "received" ||
    s === "pendente" ||
    s === "novo"
  ) {
    return "received";
  }
  if (
    s === "preparing" ||
    s === "em_preparo" ||
    s === "preparo" ||
    s === "producao" ||
    s === "em_producao" ||
    s === "aceito"
  ) {
    return "preparing";
  }
  if (
    s === "delivering" ||
    s === "saiu_para_entrega" ||
    s === "a_caminho" ||
    s === "entrega" ||
    s === "pronto" ||
    s === "pronto_balcao"
  ) {
    return "delivering";
  }
  if (
    s === "completed" ||
    s === "done" ||
    s === "entregue" ||
    s === "concluido" ||
    s === "concluído" ||
    s === "finalizado"
  ) {
    return "done";
  }
  if (s === "cancelled" || s === "cancelado") {
    return "cancelled";
  }
  return (raw as OrderStatus) || "received";
}

let orderBroadcastChannel: BroadcastChannel | null = null;
export function getOrderBroadcastChannel(): BroadcastChannel | null {
  if (typeof window !== "undefined" && "BroadcastChannel" in window) {
    if (!orderBroadcastChannel) {
      orderBroadcastChannel = new BroadcastChannel("topfood_order_events");
    }
    return orderBroadcastChannel;
  }
  return null;
}

export const ACTIVE_ORDERS_LIST_KEY = "topfood_active_orders_list";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FINISHED_GRACE_MS = 8000;

export function normalizeCleanOrderId(id?: string | null): string {
  return String(id || "").trim().replace(/^#/, "");
}

function isStoredOrderExpired(item: StoredActiveOrder | null | undefined): boolean {
  if (!item || !item.orderId) return true;
  const status = normalizeOrderStatus(item.status);
  if (status === "done" || status === "cancelled") {
    const completionTime = item.completedAt || item.timestamp || 0;
    if (Date.now() - completionTime > FINISHED_GRACE_MS) {
      return true;
    }
  }
  if (Date.now() - (item.timestamp || 0) > ONE_DAY_MS) {
    return true;
  }
  return false;
}

function syncLegacyKeysWithList(list: StoredActiveOrder[]): void {
  try {
    const primary = list[0];
    if (primary && primary.orderId) {
      localStorage.setItem(STORAGE_KEY, primary.orderId);
      localStorage.setItem(ALT_STORAGE_KEY, primary.orderId);
      localStorage.setItem(STATUS_STORAGE_KEY, normalizeOrderStatus(primary.status));
      localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(primary));
    } else {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(ALT_STORAGE_KEY);
      localStorage.removeItem(DATA_STORAGE_KEY);
      localStorage.removeItem(STATUS_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function saveActiveOrdersList(list: StoredActiveOrder[]): StoredActiveOrder[] {
  try {
    const seen = new Set<string>();
    const cleanList: StoredActiveOrder[] = [];

    for (const item of list) {
      if (!item || !item.orderId) continue;
      const cleanId = normalizeCleanOrderId(item.orderId);
      if (!cleanId || seen.has(cleanId)) continue;
      const normalized: StoredActiveOrder = {
        ...item,
        orderId: String(item.orderId).trim(),
        status: normalizeOrderStatus(item.status),
        timestamp: item.timestamp || Date.now(),
      };
      if (isStoredOrderExpired(normalized)) continue;
      seen.add(cleanId);
      cleanList.push(normalized);
    }

    cleanList.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (cleanList.length > 0) {
      localStorage.setItem(ACTIVE_ORDERS_LIST_KEY, JSON.stringify(cleanList));
    } else {
      localStorage.removeItem(ACTIVE_ORDERS_LIST_KEY);
    }
    syncLegacyKeysWithList(cleanList);
    return cleanList;
  } catch (err) {
    console.warn("Failed to save active orders list to localStorage:", err);
    return [];
  }
}

export function getActiveOrdersList(currentTenantSlug?: string): StoredActiveOrder[] {
  try {
    const rawList = localStorage.getItem(ACTIVE_ORDERS_LIST_KEY);
    let list: StoredActiveOrder[] = [];
    let needsPersist = false;

    if (rawList) {
      try {
        const parsed = JSON.parse(rawList);
        if (Array.isArray(parsed)) {
          list = parsed;
        }
      } catch {
        list = [];
        needsPersist = true;
      }
    }

    // Inclui eventual pedido salvo apenas nas chaves legadas (compatibilidade retroativa)
    const legacyId = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(ALT_STORAGE_KEY);
    if (legacyId) {
      const cleanLegacyId = normalizeCleanOrderId(legacyId);
      const alreadyInList = list.some(
        (item) => normalizeCleanOrderId(item?.orderId) === cleanLegacyId
      );
      if (cleanLegacyId && !alreadyInList) {
        const rawLegacyData = localStorage.getItem(DATA_STORAGE_KEY);
        let legacyItem: StoredActiveOrder | null = null;
        if (rawLegacyData) {
          try {
            legacyItem = JSON.parse(rawLegacyData) as StoredActiveOrder;
          } catch {
            legacyItem = null;
          }
        }
        if (!legacyItem || !legacyItem.orderId) {
          legacyItem = {
            orderId: String(legacyId).trim(),
            status: normalizeOrderStatus(localStorage.getItem(STATUS_STORAGE_KEY)),
            timestamp: Date.now(),
          };
        }
        list.push(legacyItem);
        needsPersist = true;
      }
    }

    const seen = new Set<string>();
    const validList: StoredActiveOrder[] = [];
    for (const rawItem of list) {
      if (!rawItem || !rawItem.orderId) {
        needsPersist = true;
        continue;
      }
      const cleanId = normalizeCleanOrderId(rawItem.orderId);
      if (!cleanId || seen.has(cleanId)) {
        needsPersist = true;
        continue;
      }
      const item: StoredActiveOrder = {
        ...rawItem,
        orderId: String(rawItem.orderId).trim(),
        status: normalizeOrderStatus(rawItem.status),
        timestamp: rawItem.timestamp || Date.now(),
      };
      if (isStoredOrderExpired(item)) {
        needsPersist = true;
        continue;
      }
      seen.add(cleanId);
      validList.push(item);
    }

    validList.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (needsPersist) {
      if (validList.length > 0) {
        localStorage.setItem(ACTIVE_ORDERS_LIST_KEY, JSON.stringify(validList));
      } else {
        localStorage.removeItem(ACTIVE_ORDERS_LIST_KEY);
      }
      syncLegacyKeysWithList(validList);
    }

    if (currentTenantSlug) {
      const cleanCurrent = currentTenantSlug.trim().toLowerCase();
      return validList.filter(
        (item) => !item.tenantSlug || item.tenantSlug.trim().toLowerCase() === cleanCurrent
      );
    }

    return validList;
  } catch {
    return [];
  }
}

export function saveActiveOrder(
  orderId: string,
  tenantSlug?: string,
  extra?: { storeName?: string; total?: number; status?: OrderStatus | string; orderType?: OrderType }
): void {
  try {
    if (!orderId) return;

    const cleanTargetId = normalizeCleanOrderId(orderId);
    if (!cleanTargetId) return;

    const normStatus = normalizeOrderStatus(extra?.status || "received");

    // Se o pedido já for finalizado ou cancelado, remove apenas este pedido da lista
    if (normStatus === "done" || normStatus === "cancelled") {
      clearActiveOrder(orderId);
      return;
    }

    const currentList = getActiveOrdersList();
    const existingIndex = currentList.findIndex(
      (item) => normalizeCleanOrderId(item.orderId) === cleanTargetId
    );
    const existing = existingIndex >= 0 ? currentList[existingIndex] : undefined;

    const data: StoredActiveOrder = {
      orderId: String(orderId).trim(),
      tenantSlug: tenantSlug || existing?.tenantSlug,
      storeName: extra?.storeName || existing?.storeName,
      total: extra?.total !== undefined ? extra.total : existing?.total,
      status: normStatus,
      orderType: extra?.orderType || existing?.orderType || "delivery",
      timestamp: existing?.timestamp || Date.now(),
    };

    const nextList =
      existingIndex >= 0
        ? currentList.map((item, idx) => (idx === existingIndex ? data : item))
        : [data, ...currentList];

    const savedList = saveActiveOrdersList(nextList);

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("topfood-active-order-updated", {
          detail: { orderId: data.orderId, status: normStatus, orderData: data, orders: savedList },
        })
      );
    }

    const bc = getOrderBroadcastChannel();
    if (bc) {
      bc.postMessage({
        type: "ACTIVE_ORDER_UPDATED",
        orderId: data.orderId,
        status: normStatus,
        orderData: data,
      });
    }
  } catch (err) {
    console.warn("Failed to save active order to localStorage:", err);
  }
}

export function getActiveOrderId(currentTenantSlug?: string): string | null {
  try {
    const data = getActiveOrderData(currentTenantSlug);
    return data ? data.orderId : null;
  } catch {
    return null;
  }
}

export function getActiveOrderData(currentTenantSlug?: string): StoredActiveOrder | null {
  try {
    const list = getActiveOrdersList(currentTenantSlug);
    return list[0] || null;
  } catch {
    return null;
  }
}

export function updateActiveOrderStatus(
  status: OrderStatus | string,
  targetOrderId?: string
): void {
  try {
    const norm = normalizeOrderStatus(status);
    const currentList = getActiveOrdersList();
    const fallbackId =
      targetOrderId ||
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem(ALT_STORAGE_KEY) ||
      currentList[0]?.orderId ||
      "";
    const cleanTargetId = normalizeCleanOrderId(fallbackId);
    if (!cleanTargetId) return;

    const existingIndex = currentList.findIndex(
      (item) => normalizeCleanOrderId(item.orderId) === cleanTargetId
    );
    if (existingIndex < 0) {
      return;
    }

    const existing = currentList[existingIndex];
    const updated: StoredActiveOrder = {
      ...existing,
      status: norm,
      completedAt:
        norm === "done" || norm === "cancelled"
          ? existing.completedAt || Date.now()
          : existing.completedAt,
    };

    const nextList = currentList.map((item, idx) => (idx === existingIndex ? updated : item));
    const savedList = saveActiveOrdersList(nextList);

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("topfood-active-order-updated", {
          detail: {
            orderId: updated.orderId,
            status: norm,
            orderData: updated,
            orders: savedList,
          },
        })
      );
    }

    const bc = getOrderBroadcastChannel();
    if (bc) {
      bc.postMessage({
        type: "ACTIVE_ORDER_UPDATED",
        orderId: updated.orderId,
        status: norm,
        orderData: updated,
      });
    }
  } catch {
    // ignore
  }
}

export function clearActiveOrder(targetOrderId?: string): void {
  try {
    if (targetOrderId) {
      const cleanTargetId = normalizeCleanOrderId(targetOrderId);
      const currentList = getActiveOrdersList();
      const remaining = currentList.filter(
        (item) => normalizeCleanOrderId(item.orderId) !== cleanTargetId
      );
      const savedList = saveActiveOrdersList(remaining);

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("topfood-active-order-cleared", {
            detail: { orderId: targetOrderId, orders: savedList },
          })
        );
      }
      const bc = getOrderBroadcastChannel();
      if (bc) {
        bc.postMessage({ type: "ACTIVE_ORDER_CLEARED", orderId: targetOrderId });
      }
      return;
    }

    localStorage.removeItem(ACTIVE_ORDERS_LIST_KEY);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(ALT_STORAGE_KEY);
    localStorage.removeItem(DATA_STORAGE_KEY);
    localStorage.removeItem(STATUS_STORAGE_KEY);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("topfood-active-order-cleared"));
    }
    const bc = getOrderBroadcastChannel();
    if (bc) {
      bc.postMessage({ type: "ACTIVE_ORDER_CLEARED" });
    }
  } catch (err) {
    console.warn("Failed to clear active order from localStorage:", err);
  }
}

// ==========================================
// PERSISTÊNCIA DO CLIENTE (CHECKOUT RÁPIDO)
// ==========================================
export interface StoredCustomerProfile {
  name: string;
  phone: string;
  street: string;
  number: string;
  district: string;
  complement?: string;
  reference?: string;
  lastUpdated?: number;
}

const CUSTOMER_PROFILE_KEY = "topfood_customer_profile";

/**
 * Salva imediatamente no localStorage os dados essenciais do cliente:
 * Nome, Telefone, Endereço (Rua, Número, Bairro) e Ponto de Referência (+ complemento)
 */
export function saveCustomerProfile(profile: {
  name: string;
  phone: string;
  street?: string;
  number?: string;
  district?: string;
  complement?: string;
  reference?: string;
}): void {
  try {
    if (!profile.name && !profile.phone) return;

    const data: StoredCustomerProfile = {
      name: profile.name.trim(),
      phone: profile.phone.trim(),
      street: profile.street?.trim() || "",
      number: profile.number?.trim() || "",
      district: profile.district?.trim() || "",
      complement: profile.complement?.trim() || "",
      reference: profile.reference?.trim() || "",
      lastUpdated: Date.now(),
    };

    localStorage.setItem(CUSTOMER_PROFILE_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn("Falha ao salvar dados do cliente no localStorage:", err);
  }
}

/**
 * Recupera o perfil previamente salvo para auto-preenchimento instantâneo no checkout
 */
export function getCustomerProfile(): StoredCustomerProfile | null {
  try {
    const raw = localStorage.getItem(CUSTOMER_PROFILE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as StoredCustomerProfile;
    if (!parsed || (!parsed.name && !parsed.phone)) {
      return null;
    }

    return {
      name: parsed.name || "",
      phone: parsed.phone || "",
      street: parsed.street || "",
      number: parsed.number || "",
      district: parsed.district || "",
      complement: parsed.complement || "",
      reference: parsed.reference || "",
      lastUpdated: parsed.lastUpdated,
    };
  } catch {
    return null;
  }
}

/**
 * Limpa os dados de auto-preenchimento do cliente caso ele deseje redefinir
 */
export function clearCustomerProfile(): void {
  try {
    localStorage.removeItem(CUSTOMER_PROFILE_KEY);
  } catch (err) {
    console.warn("Falha ao limpar dados do cliente:", err);
  }
}
