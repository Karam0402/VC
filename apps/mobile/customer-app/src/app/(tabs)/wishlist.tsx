import { useRouter } from "expo-router";
import { FlatList, View } from "react-native";
import { ProductCard, useWishlist } from "@/components/product";
import { Button, Empty, Loading, s } from "@/components/ui";
import { useAuth } from "@/lib/auth";

export default function Wishlist() {
  const { status } = useAuth();
  const router = useRouter();
  const { data, isLoading, refetch, isRefetching } = useWishlist();
  if (status === "signedOut") {
    return (
      <View style={s.pad}>
        <Empty title="Sign in to see your saved items">
          <Button title="Sign in" onPress={() => router.push("/login")} />
        </Empty>
      </View>
    );
  }
  if (status === "loading" || isLoading) return <Loading />;
  return (
    <FlatList
      style={s.screen}
      data={data}
      numColumns={2}
      keyExtractor={(p) => p.id}
      columnWrapperStyle={{ gap: 12 }}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      renderItem={({ item }) => <ProductCard p={item} />}
      ListEmptyComponent={
        <Empty title="Tap the heart on any item to save it here.">
          <Button title="Browse the menu" variant="outline" onPress={() => router.push("/menu")} />
        </Empty>
      }
    />
  );
}
