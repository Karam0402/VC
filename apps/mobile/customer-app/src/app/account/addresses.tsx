import { formatPhone } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Alert, FlatList, Text, View } from "react-native";
import { Button, Empty, Loading, s } from "@/components/ui";
import { api } from "@/lib/api";
import { colors } from "@/lib/theme";

export default function Addresses() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["me", "addresses"], queryFn: api.me.addresses });
  const refresh = () => qc.invalidateQueries({ queryKey: ["me", "addresses"] });
  const makeDefault = useMutation({ mutationFn: api.me.setDefaultAddress, onSuccess: refresh });
  const remove = useMutation({ mutationFn: api.me.deleteAddress, onSuccess: refresh });
  if (isLoading) return <Loading />;
  return (
    <FlatList
      style={s.screen}
      data={data}
      keyExtractor={(a) => a.id}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      ListHeaderComponent={<Button title="Add address" onPress={() => router.push({ pathname: "/address/[id]", params: { id: "new" } })} />}
      ListEmptyComponent={<Empty title="No saved addresses yet." />}
      renderItem={({ item: a }) => (
        <View style={[s.card, { padding: 14, gap: 6 }]}>
          <Text style={{ fontWeight: "700" }}>
            {a.label[0] + a.label.slice(1).toLowerCase()}
            {a.isDefault ? <Text style={{ color: colors.veg }}> · Default</Text> : null}
          </Text>
          <Text style={{ color: colors.neutral[700] }}>
            {a.recipientName}, {formatPhone(a.phone)}
            {"\n"}
            {[a.addressLine1, a.addressLine2, a.landmark].filter(Boolean).join(", ")}
            {"\n"}
            {a.city}, {a.state} {a.pincode}
          </Text>
          <View style={{ flexDirection: "row", gap: 16, marginTop: 4 }}>
            <Text style={s.link} onPress={() => router.push({ pathname: "/address/[id]", params: { id: a.id } })}>
              Edit
            </Text>
            {!a.isDefault ? (
              <Text style={s.link} onPress={() => makeDefault.mutate(a.id)}>
                Set as default
              </Text>
            ) : null}
            <Text
              style={[s.link, { color: colors.error[700] }]}
              onPress={() => Alert.alert("Delete address?", undefined, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => remove.mutate(a.id) }])}
            >
              Delete
            </Text>
          </View>
        </View>
      )}
    />
  );
}
