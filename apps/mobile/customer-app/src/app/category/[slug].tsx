import { useQuery } from "@tanstack/react-query";
import { Link, Stack, useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { ProductList } from "@/components/product-list";
import { Chip, Loading, s } from "@/components/ui";
import { api } from "@/lib/api";

export default function Category() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { data: c, isLoading } = useQuery({ queryKey: ["category", slug], queryFn: () => api.catalog.category(slug) });
  if (isLoading || !c) return <Loading />;
  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: c.name }} />
      <ProductList
        query={{ category: slug }}
        header={
          <View style={{ gap: 10 }}>
            {c.description ? <Text style={s.muted}>{c.description}</Text> : null}
            {c.children.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {c.children.map((ch) => (
                  <Link key={ch.id} href={{ pathname: "/category/[slug]", params: { slug: ch.slug } }} asChild>
                    <Chip label={ch.name} />
                  </Link>
                ))}
              </ScrollView>
            ) : null}
          </View>
        }
      />
    </View>
  );
}
