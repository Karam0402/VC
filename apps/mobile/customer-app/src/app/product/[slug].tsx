import { availabilityMessage, formatINR, formatPaise } from "@erp/api-client";
import { rupeesToPaise } from "@erp/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Dimensions, FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { DietMark, Heart, Price } from "@/components/product";
import { Button, Chip, Loading, s, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage, useCart } from "@/lib/cart";
import { colors } from "@/lib/theme";

const W = Dimensions.get("window").width;

export default function ProductScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  // Fetched with the session, so signed-in customers' views land in "recently viewed".
  const { data: p, isLoading } = useQuery({ queryKey: ["product", slug], queryFn: () => api.catalog.product(slug) });
  const reviews = useQuery({ queryKey: ["reviews", p?.id], queryFn: () => api.catalog.reviews(p!.id), enabled: !!p });
  const [variantId, setVariantId] = useState<string>();
  const [addons, setAddons] = useState<Record<string, number>>({});
  const [qty, setQty] = useState(1);
  const { add } = useCart();
  const [added, setAdded] = useState(false);
  useEffect(() => setAdded(false), [variantId, addons, qty]);

  const variant = p?.variants.find((v) => v.id === variantId) ?? p?.variants.find((v) => v.isDefault) ?? p?.variants[0];
  const total = useMemo(() => {
    if (!p || !variant) return 0;
    return (rupeesToPaise(variant.sellingPrice) + p.addons.reduce((sum, a) => sum + rupeesToPaise(a.price) * (addons[a.id] ?? 0), 0)) * qty;
  }, [p, variant, addons, qty]);

  if (isLoading || !p) return <Loading />;
  const unavailable = availabilityMessage(p.availability);
  const maxQty = p.maxQtyPerOrder ?? 20;

  return (
    <SafeAreaView style={s.screen} edges={["bottom"]}>
      <Stack.Screen options={{ title: p.name, headerRight: () => <Heart productId={p.id} name={p.name} /> }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        {p.images.length ? (
          <FlatList horizontal pagingEnabled data={p.images} keyExtractor={(i) => i.id} showsHorizontalScrollIndicator={false} renderItem={({ item }) => <Image source={item.url} style={{ width: W, height: W }} contentFit="cover" accessibilityLabel={item.altText ?? p.name} />} />
        ) : (
          <View style={{ width: W, height: W * 0.7, backgroundColor: colors.cream[100], alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 80 }}>{p.catalogType === "BAKERY" ? "🎂" : "🍽️"}</Text>
          </View>
        )}
        <View style={s.pad}>
          <View style={{ gap: 6 }}>
            <Text style={s.h1}>{p.name}</Text>
            <View style={{ flexDirection: "row", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <DietMark diet={p.dietType} />
              {p.rating.count ? <Text style={{ color: colors.veg, fontWeight: "700" }}>★ {p.rating.average.toFixed(1)} ({p.rating.count})</Text> : null}
              {p.prepTimeMinutes ? <Text style={s.muted}>Ready in ~{p.prepTimeMinutes} min</Text> : null}
            </View>
            {p.shortDescription ? <Text style={[s.muted, { fontSize: 15 }]}>{p.shortDescription}</Text> : null}
          </View>
          {variant ? <Price selling={variant.sellingPrice} mrp={variant.mrp} large /> : null}
          {p.variants.length > 1 ? (
            <View style={{ gap: 8 }}>
              <Text style={s.label}>Choose size</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {p.variants.map((v) => (
                  <Chip key={v.id} label={v.name} sub={formatINR(v.sellingPrice)} selected={v.id === variant?.id} onPress={() => setVariantId(v.id)} />
                ))}
              </View>
            </View>
          ) : null}
          {p.addons.length ? (
            <View style={{ gap: 8 }}>
              <Text style={s.label}>Add-ons</Text>
              {p.addons.map((a) => {
                const n = addons[a.id] ?? 0;
                return (
                  <View key={a.id} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text>
                      {a.name} <Text style={s.muted}>+{formatINR(a.price)}</Text>
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <Pressable accessibilityLabel={`Fewer ${a.name}`} disabled={n === 0} onPress={() => setAddons({ ...addons, [a.id]: n - 1 })} hitSlop={8}>
                        <Text style={{ fontSize: 22, opacity: n === 0 ? 0.3 : 1 }}>−</Text>
                      </Pressable>
                      <Text style={{ minWidth: 16, textAlign: "center" }}>{n}</Text>
                      <Pressable accessibilityLabel={`More ${a.name}`} disabled={n >= a.maxQuantity} onPress={() => setAddons({ ...addons, [a.id]: n + 1 })} hitSlop={8}>
                        <Text style={{ fontSize: 22, opacity: n >= a.maxQuantity ? 0.3 : 1 }}>+</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}
          {p.isCustomCake ? <Button title="Design this cake your way" variant="outline" onPress={() => router.push({ pathname: "/cake", params: { product: p.slug } })} /> : null}
          {p.advanceOrderHours ? <Text style={s.muted}>Order at least {p.advanceOrderHours} hours ahead.</Text> : null}
          {p.description ? (
            <View style={{ gap: 6 }}>
              <SectionTitle>About this item</SectionTitle>
              <Text style={{ lineHeight: 21, color: colors.neutral[700] }}>{p.description}</Text>
            </View>
          ) : null}
          <View style={{ gap: 8 }}>
            <SectionTitle>Reviews</SectionTitle>
            {reviews.data?.data.length ? (
              reviews.data.data.map((r) => (
                <View key={r.id} style={{ gap: 4, paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.neutral[100] }}>
                  <Text style={{ fontWeight: "600" }}>
                    {"★".repeat(r.rating)} {r.title ?? ""}
                  </Text>
                  {r.comment ? <Text>{r.comment}</Text> : null}
                  <Text style={{ fontSize: 12, color: colors.neutral[500] }}>{r.customerName} · Verified purchase</Text>
                </View>
              ))
            ) : (
              <Text style={s.muted}>No reviews yet.</Text>
            )}
          </View>
        </View>
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 12, padding: 12, borderTopWidth: 1, borderColor: colors.neutral[200], alignItems: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: colors.neutral[300], borderRadius: 10 }}>
          <Pressable accessibilityLabel="Decrease quantity" disabled={qty <= 1} onPress={() => setQty(qty - 1)} style={{ padding: 12 }}>
            <Text style={{ fontSize: 18 }}>−</Text>
          </Pressable>
          <Text style={{ minWidth: 20, textAlign: "center" }}>{qty}</Text>
          <Pressable accessibilityLabel="Increase quantity" disabled={qty >= maxQty} onPress={() => setQty(qty + 1)} style={{ padding: 12 }}>
            <Text style={{ fontSize: 18 }}>+</Text>
          </Pressable>
        </View>
        <Button
          testID="add-to-cart"
          title={unavailable ?? (added ? "Added ✓ View cart" : `Add to cart · ${formatPaise(total)}`)}
          disabled={!!unavailable || !variant}
          loading={add.isPending}
          style={{ flex: 1 }}
          onPress={() => {
            if (added) return router.push("/cart");
            add.mutate(
              { variantId: variant!.id, quantity: qty, addons: Object.entries(addons).filter(([, n]) => n > 0).map(([addonId, quantity]) => ({ addonId, quantity })) },
              { onSuccess: () => setAdded(true), onError: (e) => Alert.alert("Couldn't add to cart", errorMessage(e)) },
            );
          }}
        />
      </View>
    </SafeAreaView>
  );
}
