import type { z } from "zod";
import type {
  addressSchema,
  emailLoginSchema,
  googleLoginSchema,
  productQuerySchema,
  registerSchema,
  requestOtpSchema,
  updateAddressSchema,
  updateProfileSchema,
  verifyOtpSchema,
  changePasswordSchema,
  resetPasswordSchema,
  uploadSignSchema,
} from "@erp/validation";
import { HttpClient, type ClientOptions } from "./client";
import type {
  Address,
  AuthResponse,
  CakeOptions,
  CategoryNode,
  HomeFeed,
  LoyaltyTransaction,
  OtpSent,
  Paged,
  Platform,
  ProductDetail,
  ProductListItem,
  Profile,
  ReferralInfo,
  Review,
  SessionUser,
  WishlistItem,
  CatalogType,
  Banner,
} from "./types";

export interface UploadTicket {
  uploadUrl: string;
  fields: Record<string, string | number>;
  storageKey: string;
  expiresAt: string;
  maxBytes: number;
}

type In<S extends z.ZodType> = z.input<S>;
type Data<T> = { data: T };

export type ProductQuery = Partial<Record<keyof In<typeof productQuerySchema>, string | number | boolean | undefined>>;

/** Typed endpoint groups on top of HttpClient. One instance per app. */
export function createApi(options: ClientOptions) {
  const http = new HttpClient(options);
  const get = <T>(path: string, query?: Record<string, string | number | boolean | undefined | null>) => http.request<T>(path, { query });
  const unwrap = <T>(p: Promise<Data<T>>) => p.then((r) => r.data);

  const signIn = async (p: Promise<Data<AuthResponse>>) => {
    const res = (await p).data;
    await http.setSession(res);
    return res;
  };

  return {
    http,

    auth: {
      requestOtp: (body: In<typeof requestOtpSchema>) => unwrap(http.request<Data<OtpSent>>("/auth/otp/request", { method: "POST", body, anonymous: true })),
      verifyOtp: (body: In<typeof verifyOtpSchema>) => signIn(http.request("/auth/otp/verify", { method: "POST", body, anonymous: true })),
      register: (body: In<typeof registerSchema>) => signIn(http.request("/auth/register", { method: "POST", body, anonymous: true })),
      login: (body: In<typeof emailLoginSchema>) => signIn(http.request("/auth/login", { method: "POST", body, anonymous: true })),
      google: (body: In<typeof googleLoginSchema>) => signIn(http.request("/auth/google", { method: "POST", body, anonymous: true })),
      forgotPassword: (email: string) => http.request<void>("/auth/password/forgot", { method: "POST", body: { email }, anonymous: true }),
      resetPassword: (body: In<typeof resetPasswordSchema>) => http.request<void>("/auth/password/reset", { method: "POST", body, anonymous: true }),
      changePassword: (body: In<typeof changePasswordSchema>) => http.request<void>("/auth/password/change", { method: "POST", body }),
      /** Restore a session on app start. Resolves false when the visitor is signed out. */
      restore: () => http.refresh(),
      session: () => unwrap(http.request<Data<SessionUser>>("/auth/me")),
      logout: async () => {
        try {
          if (http.hasAccessToken) await http.request<void>("/auth/logout", { method: "POST" });
        } finally {
          await http.clearSession();
        }
      },
    },

    me: {
      profile: () => unwrap(get<Data<Profile>>("/me")),
      updateProfile: (body: In<typeof updateProfileSchema>) => unwrap(http.request<Data<Profile>>("/me", { method: "PATCH", body })),
      addresses: () => unwrap(get<Data<Address[]>>("/me/addresses")),
      addAddress: (body: In<typeof addressSchema>) => unwrap(http.request<Data<Address>>("/me/addresses", { method: "POST", body })),
      updateAddress: (id: string, body: In<typeof updateAddressSchema>) => unwrap(http.request<Data<Address>>(`/me/addresses/${id}`, { method: "PATCH", body })),
      setDefaultAddress: (id: string) => unwrap(http.request<Data<Address>>(`/me/addresses/${id}/default`, { method: "POST" })),
      deleteAddress: (id: string) => http.request<void>(`/me/addresses/${id}`, { method: "DELETE" }),
      wishlist: () => unwrap(get<Data<WishlistItem[]>>("/me/wishlist")),
      addToWishlist: (productId: string) => http.request<void>(`/me/wishlist/${productId}`, { method: "PUT" }),
      removeFromWishlist: (productId: string) => http.request<void>(`/me/wishlist/${productId}`, { method: "DELETE" }),
      recentlyViewed: () => unwrap(get<Data<ProductListItem[]>>("/me/recently-viewed")),
      clearRecentlyViewed: () => http.request<void>("/me/recently-viewed", { method: "DELETE" }),
      loyalty: (page = 1) => get<{ data: { balance: number; transactions: LoyaltyTransaction[] }; meta: Paged<unknown>["meta"] }>("/me/loyalty", { page }),
      referral: () => unwrap(get<Data<ReferralInfo>>("/me/referral")),
      registerDevice: (token: string, platform: Platform) => http.request<void>("/me/devices", { method: "POST", body: { token, platform } }),
      removeDevice: (token: string) => http.request<void>(`/me/devices/${encodeURIComponent(token)}`, { method: "DELETE" }),
    },

    uploads: {
      sign: (body: In<typeof uploadSignSchema>) => unwrap(http.request<Data<UploadTicket>>("/uploads/sign", { method: "POST", body })),
      /**
       * Sign, then send the file straight to Cloudinary (it never passes through our API).
       * `file` is a browser File/Blob, or on React Native a { uri, name, type } object.
       */
      upload: async (file: Blob | { uri: string; name: string; type: string }, purpose: In<typeof uploadSignSchema>["purpose"], sizeBytes: number) => {
        const contentType = (file as { type: string }).type as In<typeof uploadSignSchema>["contentType"];
        const ticket = (await http.request<Data<UploadTicket>>("/uploads/sign", { method: "POST", body: { purpose, contentType, sizeBytes } })).data;
        const form = new FormData();
        for (const [k, v] of Object.entries(ticket.fields)) form.append(k, String(v));
        form.append("file", file as Blob);
        const res = await (options.fetch ?? globalThis.fetch)(ticket.uploadUrl, { method: "POST", body: form });
        if (!res.ok) throw new Error("Image upload failed. Please try again.");
        const json = (await res.json()) as { secure_url: string };
        return { url: json.secure_url, storageKey: ticket.storageKey };
      },
    },

    catalog: {
      home: () => unwrap(get<Data<HomeFeed>>("/home")),
      categories: (catalogType?: CatalogType) => unwrap(get<Data<CategoryNode[]>>("/categories", { catalogType })),
      category: (slug: string) => unwrap(get<Data<CategoryNode & { parent: { id: string; name: string; slug: string } | null }>>(`/categories/${encodeURIComponent(slug)}`)),
      products: (query: ProductQuery = {}) => get<Paged<ProductListItem>>("/products", query),
      product: (slug: string) => unwrap(get<Data<ProductDetail>>(`/products/${encodeURIComponent(slug)}`)),
      reviews: (productId: string, page = 1) => get<Paged<Review, { distribution: Record<string, number> }>>(`/products/${productId}/reviews`, { page }),
      cakeOptions: () => unwrap(get<Data<CakeOptions>>("/cake-options")),
      banners: (placement?: Banner["placement"]) => unwrap(get<Data<Banner[]>>("/banners", { placement })),
    },
  };
}

export type Api = ReturnType<typeof createApi>;
