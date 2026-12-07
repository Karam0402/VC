import { Tabs } from "expo-router";
import { Text, type ColorValue } from "react-native";
import { useCart } from "@/lib/cart";
import { colors } from "@/lib/theme";

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ fontSize: 20, color }}>{glyph}</Text>;

export default function TabsLayout() {
  const { cart } = useCart();
  const count = cart?.itemCount ?? 0;
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.primary[600], tabBarInactiveTintColor: colors.neutral[500], headerTitleStyle: { color: colors.chocolate[700], fontWeight: "700" } }}>
      <Tabs.Screen name="index" options={{ title: "Home", headerShown: false, tabBarIcon: icon("⌂") }} />
      <Tabs.Screen name="menu" options={{ title: "Menu", tabBarIcon: icon("☰") }} />
      <Tabs.Screen name="cake" options={{ title: "Custom cake", tabBarIcon: icon("🎂") }} />
      <Tabs.Screen name="cart" options={{ title: "Cart", tabBarIcon: icon("🛒"), tabBarBadge: count > 0 ? count : undefined, tabBarBadgeStyle: { backgroundColor: colors.primary[500] } }} />
      {/* Wishlist moved under Account to make room for the cart. */}
      <Tabs.Screen name="wishlist" options={{ title: "Wishlist", href: null }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: icon("☺") }} />
    </Tabs>
  );
}
