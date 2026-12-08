import type { CatalogType } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { ProductList } from "@/components/product-list";
import { Chip } from "@/components/ui";
import { api } from "@/lib/api";
import { colors } from "@/lib/theme";

export default function Menu() {
  const [type, setType] = useState<CatalogType>("BAKERY");
  const cats = useQuery({ queryKey: ["categories", type], queryFn: () => api.catalog.categories(type) });
  return (
    <View style={{ flex: 1, backgroundColor: "#fff" }}>
      <ProductList
        key={type}
        query={{ catalogType: type }}
        header={
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", gap: 8, backgroundColor: colors.neutral[100], padding: 4, borderRadius: 10 }}>
              <Chip label="Bakery" selected={type === "BAKERY"} onPress={() => setType("BAKERY")} />
              <Chip label="Kitchen" selected={type === "FOOD"} onPress={() => setType("FOOD")} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {cats.data?.map((c) => (
                <Link key={c.id} href={{ pathname: "/category/[slug]", params: { slug: c.slug } }} asChild>
                  <Chip label={c.name} sub={String(c.productCount)} />
                </Link>
              ))}
            </ScrollView>
          </View>
        }
      />
    </View>
  );
}
