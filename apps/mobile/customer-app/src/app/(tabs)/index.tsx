import { formatINR, type HomeCategory } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ProductRail } from "@/components/product";
import { Button, Empty, Loading, s, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { colors, radius } from "@/lib/theme";

function Categories({ title, items }: { title: string; items: HomeCategory[] }) {
  if (!items.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ paddingHorizontal: 16 }}>
        <SectionTitle>{title}</SectionTitle>
      </View>
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        data={items}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ gap: 14, paddingHorizontal: 16 }}
        renderItem={({ item }) => (
          <Link href={{ pathname: "/category/[slug]", params: { slug: item.slug } }} asChild>
            <Pressable accessibilityRole="link" style={{ width: 76, alignItems: "center", gap: 6 }}>
              <View style={st.catCircle}>{item.imageUrl ? <Image source={item.imageUrl} style={StyleSheet.absoluteFill} /> : <Text style={{ fontSize: 28 }}>{item.catalogType === "BAKERY" ? "🧁" : "🍛"}</Text>}</View>
              <Text numberOfLines={2} style={{ fontSize: 12, textAlign: "center", fontWeight: "500" }}>
                {item.name}
              </Text>
            </Pressable>
          </Link>
        )}
      />
    </View>
  );
}

export default function Home() {
  const router = useRouter();
  const { data, isLoading, refetch, isRefetching, error } = useQuery({ queryKey: ["home"], queryFn: api.catalog.home });
  return (
    <SafeAreaView style={s.screen} edges={["top"]}>
      <ScrollView refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.primary[500]} />} contentContainerStyle={{ paddingBottom: 32, gap: 24 }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 8, gap: 12 }}>
          <View style={st.brand}>
            <Image source={require("../../../assets/logo.png")} style={st.logo} accessibilityIgnoresInvertColors />
            <View>
              <Text style={st.brandName}>{Constants.expoConfig?.name}</Text>
              <Text style={st.brandTag}>HOMEMADE BAKERY</Text>
            </View>
          </View>
          <Pressable testID="home-search" accessibilityRole="search" onPress={() => router.push("/search")} style={st.search}>
            <Text style={{ color: colors.neutral[400] }}>Search cakes, snacks, meals…</Text>
          </Pressable>
        </View>
        {isLoading ? <Loading /> : null}
        {error ? (
          <View style={{ paddingHorizontal: 16 }}>
            <Empty title="Can't load the menu">
              <Button title="Try again" variant="outline" onPress={() => refetch()} />
            </Empty>
          </View>
        ) : null}
        {data ? (
          <>
            {data.banners.hero.length ? (
              <FlatList
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                data={data.banners.hero}
                keyExtractor={(b) => b.id}
                contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}
                renderItem={({ item }) => (
                  <View style={st.banner}>
                    <Image source={item.mobileImageUrl ?? item.imageUrl} style={StyleSheet.absoluteFill} contentFit="cover" />
                    <View style={st.bannerText}>
                      <Text style={{ color: "#fff", fontSize: 20, fontWeight: "700" }}>{item.title}</Text>
                      {item.subtitle ? <Text style={{ color: "#fff" }}>{item.subtitle}</Text> : null}
                    </View>
                  </View>
                )}
              />
            ) : (
              <View style={st.hero}>
                <Text style={{ color: "#fff", fontSize: 24, fontWeight: "800" }}>Baked fresh, every day</Text>
                <Text style={{ color: "rgba(255,255,255,0.9)" }}>Celebration cakes, pastries and hot meals.</Text>
                <Button title="Design your cake" variant="outline" onPress={() => router.push("/cake")} style={{ alignSelf: "flex-start", marginTop: 8 }} />
              </View>
            )}
            <Categories title="Bakery" items={data.categories.bakery} />
            <Categories title="Kitchen" items={data.categories.food} />
            {data.festivalOffers.length ? (
              <View style={{ gap: 10 }}>
                <View style={{ paddingHorizontal: 16 }}>
                  <SectionTitle>Offers for you</SectionTitle>
                </View>
                <FlatList
                  horizontal
                  data={data.festivalOffers}
                  keyExtractor={(o) => o.code}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}
                  renderItem={({ item: o }) => (
                    <View style={st.offer}>
                      <Text style={{ fontWeight: "700", color: colors.primary[700] }}>{o.title}</Text>
                      <Text style={s.muted}>
                        {o.discountType === "PERCENTAGE" ? `${Number(o.discountValue)}% off` : `${formatINR(o.discountValue)} off`}
                        {Number(o.minOrderValue) > 0 ? ` above ${formatINR(o.minOrderValue)}` : ""}
                      </Text>
                      <Text style={{ fontFamily: "monospace", fontWeight: "700", letterSpacing: 2 }}>{o.code}</Text>
                    </View>
                  )}
                />
              </View>
            ) : null}
            <ProductRail title="Featured" products={data.featured} />
            <ProductRail title="Best sellers" products={data.bestSellers} />
            <ProductRail title="Recommended" products={data.recommended} />
            <ProductRail title="Top rated" products={data.popular} />
            <ProductRail title="New arrivals" products={data.newArrivals} />
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { width: 52, height: 52, borderRadius: 26 },
  brandName: { fontSize: 22, fontWeight: "800", color: colors.chocolate[700], letterSpacing: -0.3 },
  brandTag: { fontSize: 11, fontWeight: "600", color: colors.neutral[500], letterSpacing: 1.6 },
  search: { borderWidth: 1, borderColor: colors.neutral[200], backgroundColor: colors.neutral[50], borderRadius: radius.full, paddingHorizontal: 16, paddingVertical: 12 },
  catCircle: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.cream[200], overflow: "hidden", alignItems: "center", justifyContent: "center" },
  banner: { width: 320, aspectRatio: 16 / 8, borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.cream[200] },
  bannerText: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 14, backgroundColor: "rgba(0,0,0,0.35)" },
  hero: { marginHorizontal: 16, padding: 20, borderRadius: radius.xl, backgroundColor: colors.primary[500], gap: 6 },
  offer: { width: 230, padding: 14, borderRadius: radius.lg, borderWidth: 1, borderStyle: "dashed", borderColor: colors.primary[300], backgroundColor: colors.primary[50], gap: 6 },
});
