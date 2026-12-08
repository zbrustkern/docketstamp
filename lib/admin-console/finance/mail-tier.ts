export function orderMailTier(order: { serviceLevel?: unknown }): "first_class" | "certified" | "certified_return_receipt" | undefined {
  const serviceLevel = String(order.serviceLevel || "").toUpperCase();
  if (serviceLevel === "FIRST_CLASS" || serviceLevel === "FIRST-CLASS") return "first_class";
  if (serviceLevel === "CERTIFIED_RETURN_RECEIPT") return "certified_return_receipt";
  if (serviceLevel === "CERTIFIED") return "certified";
  return undefined;
}
