import type { Context, Dispatch, ReactNode, SetStateAction } from "react";
import type { Order, OrderStatus, OrderType } from "@/types";
import type { StoredActiveOrder } from "@/utils/orderStorage";

export interface SetOrderIdExtra {
  tenantSlug?: string;
  storeName?: string;
  total?: number;
  status?: OrderStatus | string;
  orderType?: OrderType;
}

export interface OrderContextValue {
  orders: StoredActiveOrder[];
  orderDetailsById: Record<string, Order>;
  expandedOrderId: string | null;
  orderId: string | null;
  activeOrderData: StoredActiveOrder | null;
  orderStatus: OrderStatus;
  activeOrder: Order | null;
  tenantSlug: string | null;
  isDismissed: boolean;
  setOrderId: (nextId: string | null, extra?: SetOrderIdExtra) => void;
  addOrderToTracker: (nextId: string | null, extra?: SetOrderIdExtra) => void;
  setActiveOrder: Dispatch<SetStateAction<Order | null>>;
  syncOrderStatus: (
    rawStatus: OrderStatus | string,
    updatedOrder?: Order | null,
    targetOrderId?: string
  ) => void;
  removeOrder: (targetOrderId: string) => void;
  clearOrder: (targetOrderId?: string) => void;
  recoverOrderState: () => string | null;
  setExpandedOrderId: Dispatch<SetStateAction<string | null>>;
  toggleExpandOrder: (targetOrderId: string | null) => void;
  setIsDismissed: Dispatch<SetStateAction<boolean>>;
}

export declare const OrderContext: Context<OrderContextValue | null>;
export declare function OrderProvider({ children }: { children: ReactNode }): JSX.Element;
export declare function useOrder(): OrderContextValue;
export default OrderContext;
