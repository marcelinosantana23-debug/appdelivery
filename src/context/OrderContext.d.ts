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
  orderId: string | null;
  activeOrderData: StoredActiveOrder | null;
  orderStatus: OrderStatus;
  activeOrder: Order | null;
  tenantSlug: string | null;
  isDismissed: boolean;
  setOrderId: (nextId: string | null, extra?: SetOrderIdExtra) => void;
  setActiveOrder: Dispatch<SetStateAction<Order | null>>;
  syncOrderStatus: (rawStatus: OrderStatus | string, updatedOrder?: Order | null) => void;
  clearOrder: () => void;
  recoverOrderState: () => string | null;
  setIsDismissed: Dispatch<SetStateAction<boolean>>;
}

export declare const OrderContext: Context<OrderContextValue | null>;
export declare function OrderProvider({ children }: { children: ReactNode }): JSX.Element;
export declare function useOrder(): OrderContextValue;
export default OrderContext;
