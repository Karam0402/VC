import { formatDateTime, formatINR, orderStatusLabel } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { StatusPill } from "@/components/order";
import { Chip, Empty, Loading, s } from "@/components/ui";
import { api } from "@/lib/api";
import { colors } from "@/lib/theme";

export default function Orders() {
  const router = useRouter();
  const [tab, setTab] = useState<"active" | "past">("active");
  const q = useQuery({ queryKey: ["orders", tab], queryFn: () => api.orders.list({ status: tab, pageSize: 30 }), refetchInterval: tab === "active" ? 30_000 : false });
  return (
    <View style={s.screen}>
      <View style={{ flexDirection: "row", gap: 8, padding: 16, paddingBottom: 8 }}>
        <Chip label="Ongoing" selected={tab === "active"} onPress={() => setTab("active")} />
        <Chip label="Past orders" selected={tab === "past"} onPress={() => setTab("past")} />
      </View>
      {q.isLoading ? (
        <Loading />
      ) : (
        <FlatList
          data={q.data?.data ?? []}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
          ListEmptyComponent={<Empty title={tab === "active" ? "No ongoing orders" : "No past orders yet"} />}
          renderItem={({ item: o }) => (
            <Pressable onPress={() => router.push({ pathname: "/orders/[id]", params: { id: o.id } })} style={[s.card, { padding: 14, gap: 4 }]}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontWeight: "700" }}>#{o.orderNumber}</Text>
                <StatusPill status={o.status} label={orderStatusLabel(o.status, o.fulfillmentType)} />
              </View>
              <Text numberOfLines={1} style={s.muted}>
                {o.summary}
              </Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: colors.neutral[500], fontSize: 13 }}>
                  {formatDateTime(o.createdAt)} · {o.fulfillmentType === "PICKUP" ? "Pickup" : "Delivery"}
                </Text>
                <Text style={{ fontWeight: "700" }}>{formatINR(o.total)}</Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
