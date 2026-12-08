import type { Banner } from "@erp/api-client";

export function bannerHref(b: Banner): string | null {
  if (!b.linkType || !b.linkValue) return null;
  switch (b.linkType) {
    case "PRODUCT":
      return `/p/${b.linkValue}`;
    case "CATEGORY":
      return `/c/${b.linkValue}`;
    case "COUPON":
      return `/search?offer=${encodeURIComponent(b.linkValue)}`;
    case "URL":
      return /^https:\/\//.test(b.linkValue) || b.linkValue.startsWith("/") ? b.linkValue : null;
    default:
      return null;
  }
}
