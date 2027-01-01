import type { ReactNode } from "react";
import { useInventory, useSettings } from "@/lib/api";
import type { InventoryData } from "@/lib/types";
import { ErrorBlock, LoadingBlock } from "./ui-bits";

/** Loads all inventory data once, then renders the page with it. */
export function InventoryGate({ children }: { children: (d: InventoryData, currency: string) => ReactNode }) {
  const { data, error } = useInventory();
  const { currency } = useSettings();
  if (error) return <ErrorBlock error={error} />;
  if (!data) return <LoadingBlock />;
  return <>{children(data, currency)}</>;
}
