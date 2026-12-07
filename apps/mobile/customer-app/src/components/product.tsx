import { formatINR, type DietType, type ProductListItem } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { colors, radius } from "@/lib/theme";
import { SectionTitle } from "./ui";

const DIET_COLOR: Record<DietType, string> = { VEG: colors.veg, VEGAN: colors.veg, NON_VEG: colors.nonVeg, EGG: colors.egg };
const DIET_LABEL: Record<DietType, string> = { VEG: "Veg", VEGAN: "Vegan", NON_VEG: "Non-veg", EGG: "Contains egg" };

export function DietMark({ diet }: { diet: DietType }) {
  return (
    <View accessibilityLabel={DIET_LABEL[diet]} style={[st.diet, { borderColor: DIET_COLOR[diet] }]}>
      <View style={[st.dietDot, { backgroundColor: DIET_COLOR[diet] }]} />
    </View>
  );
}

export function Price({ selling, mrp, from, large }: { selling: string | null; mrp?: string | null; from?: boolean; large?: boolean }) {
  if (!selling) return null;
  const off = mrp && Number(mrp) > Number(selling) ? Math.round(((Number(mrp) - Number(selling)) / Number(mrp)) * 100) : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
      {from ? <Text style={{ fontSize: 11, color: colors.neutral[500] }}>from</Text> : null}
      <Text style={{ fontWeight: "700", fontSize: large ? 24 : 15 }}>{formatINR(selling)}</Text>
      {off > 0 ? (
        <>
          <Text style={{ textDecorationLine: "line-through", color: colors.neutral[400], fontSize: 13 }}>{formatINR(mrp)}</Text>
          <Text style={{ color: colors.veg, fontSize: 12, fontWeight: "600" }}>{off}% off</Text>
        </>
      ) : null}
    </View>
  );
}

export function useWishlist() {
  const { status, user } = useAuth();
  return useQuery({ queryKey: ["me", "wishlist"], queryFn: api.me.wishlist, enabled: status === "signedIn" && user?.type === "CUSTOMER" });
}

export function Heart({ productId, name }: { productId: string; name: string }) {
  const { status } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const { data } = useWishlist();
  const saved = data?.some((p) => p.id === productId) ?? false;
  const toggle = useMutation({
    mutationFn: () => (saved ? api.me.removeFromWishlist(productId) : api.me.addToWishlist(productId)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["me", "wishlist"] }),
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={saved ? `Remove ${name} from wishlist` : `Save ${name} to wishlist`}
      accessibilityState={{ selected: saved }}
      hitSlop={8}
      disabled={status === "loading" || toggle.isPending}
      onPress={() => (status === "signedIn" ? toggle.mutate() : router.push("/login"))}
      style={st.heart}
    >
      <Text style={{ fontSize: 18, color: saved ? colors.primary[500] : colors.neutral[500] }}>{saved ? "♥" : "♡"}</Text>
    </Pressable>
  );
}

export function ProductCard({ p, width }: { p: ProductListItem; width?: number }) {
  return (
    <Link href={{ pathname: "/product/[slug]", params: { slug: p.slug } }} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={p.name} style={[st.card, width ? { width } : { flex: 1 }]}>
        <View style={st.imageBox}>
          {p.imageUrl ? <Image source={p.imageUrl} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : <Text style={{ fontSize: 40 }}>{p.catalogType === "BAKERY" ? "🎂" : "🍽️"}</Text>}
          <View style={{ position: "absolute", top: 6, right: 6 }}>
            <Heart productId={p.id} name={p.name} />
          </View>
        </View>
        <View style={{ padding: 10, gap: 4 }}>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <DietMark diet={p.dietType} />
            <Text numberOfLines={2} style={{ flex: 1, fontSize: 14, fontWeight: "500" }}>
              {p.name}
            </Text>
          </View>
          {p.rating.count ? (
            <Text style={{ fontSize: 12, color: colors.neutral[500] }}>
              <Text style={{ color: colors.veg, fontWeight: "700" }}>★ {p.rating.average.toFixed(1)}</Text> ({p.rating.count})
            </Text>
          ) : null}
          <Price selling={p.priceFrom} mrp={p.variantCount > 1 ? null : p.mrp} from={p.variantCount > 1} />
        </View>
      </Pressable>
    </Link>
  );
}

export function ProductRail({ title, products }: { title: string; products: ProductListItem[] }) {
  if (!products.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ paddingHorizontal: 16 }}>
        <SectionTitle>{title}</SectionTitle>
      </View>
      <FlatList
        horizontal
        data={products}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => <ProductCard p={item} width={156} />}
        contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

const st = StyleSheet.create({
  diet: { width: 14, height: 14, borderWidth: 1.5, borderRadius: 3, alignItems: "center", justifyContent: "center", marginTop: 2 },
  dietDot: { width: 6, height: 6, borderRadius: 3 },
  card: { backgroundColor: "#fff", borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral[200], overflow: "hidden" },
  imageBox: { aspectRatio: 1, backgroundColor: colors.cream[100], alignItems: "center", justifyContent: "center" },
  heart: { width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" },
});
