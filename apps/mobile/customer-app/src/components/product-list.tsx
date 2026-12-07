import type { ProductQuery } from "@erp/api-client";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState, type ReactElement } from "react";
import { ActivityIndicator, FlatList, ScrollView, Text, View } from "react-native";
import { api } from "@/lib/api";
import { colors } from "@/lib/theme";
import { ProductCard } from "./product";
import { Chip, Empty } from "./ui";

const DIETS = [
  ["VEG", "Veg"],
  ["EGG", "Egg"],
  ["NON_VEG", "Non-veg"],
] as const;
const SORTS = [
  ["", "Recommended"],
  ["popular", "Popular"],
  ["rating", "Top rated"],
  ["price", "Price ↑"],
  ["-price", "Price ↓"],
  ["new", "Newest"],
] as const;

/** Two-column product grid with diet and sort filters and infinite scroll. */
export function ProductList({ query, header }: { query: ProductQuery; header?: ReactElement | null }) {
  const [diet, setDiet] = useState<string | undefined>();
  const [sort, setSort] = useState<string>(query.q ? "relevance" : "");
  const q: ProductQuery = { ...query, diet, sort: sort || undefined, pageSize: 20 };
  const list = useInfiniteQuery({
    queryKey: ["products", q],
    queryFn: ({ pageParam }) => api.catalog.products({ ...q, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((p) => p.data) ?? [];
  const total = list.data?.pages[0]?.meta.total;

  return (
    <FlatList
      data={items}
      keyExtractor={(p) => p.id}
      numColumns={2}
      columnWrapperStyle={{ gap: 12 }}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      renderItem={({ item }) => <ProductCard p={item} />}
      onEndReachedThreshold={0.4}
      onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && list.fetchNextPage()}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 4 }}>
          {header}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {DIETS.map(([v, l]) => (
              <Chip key={v} label={l} selected={diet === v} onPress={() => setDiet(diet === v ? undefined : v)} />
            ))}
            {SORTS.map(([v, l]) => (
              <Chip key={l} label={l} selected={sort === v} onPress={() => setSort(v)} />
            ))}
          </ScrollView>
          {total !== undefined ? <Text style={{ color: colors.neutral[500] }}>{total} items</Text> : null}
        </View>
      }
      ListEmptyComponent={list.isLoading ? <ActivityIndicator color={colors.primary[500]} style={{ marginTop: 32 }} /> : <Empty title="No items match these filters." />}
      ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator color={colors.primary[500]} /> : undefined}
    />
  );
}
