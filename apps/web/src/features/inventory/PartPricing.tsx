import { ServiceCard, ServiceFacts } from "../workspace/ServiceDetailUI";

import { priceText } from "./prices";

export type Prices = {
  standardPrice: string | null;
  costPrice?: string | null;
  currency: string;
  pricingVersion: number;
};
export function PartPricing({ part, canManage }: { part: Prices; canManage: boolean }) {
  return (
    <ServiceCard title="Đơn giá tham khảo">
      <ServiceFacts items={[
        { label: "Giá niêm yết", value: priceText(part.standardPrice, part.currency) },
        ...(canManage ? [{ label: "Giá vốn nội bộ", value: priceText(part.costPrice, part.currency) }] : []),
      ]} />
    </ServiceCard>
  );
}
