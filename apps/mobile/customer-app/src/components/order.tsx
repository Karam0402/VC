import { orderStatusColor } from "@erp/ui";
import { Text, View } from "react-native";

export function StatusPill({ status, label }: { status: keyof typeof orderStatusColor; label: string }) {
  return (
    <View style={{ backgroundColor: orderStatusColor[status], borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
      <Text testID="order-status" style={{ color: "#fff", fontSize: 12, fontWeight: "700" }}>
        {label}
      </Text>
    </View>
  );
}
