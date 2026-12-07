import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "@/lib/auth";
import { useNotificationRouting } from "@/lib/push";
import { colors } from "@/lib/theme";

function NotificationRouter() {
  const router = useRouter();
  useNotificationRouting(useCallback((id: string) => router.push({ pathname: "/orders/[id]", params: { id } }), [router]));
  return null;
}

export default function RootLayout() {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }));
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <StatusBar style="dark" />
          <NotificationRouter />
          <Stack screenOptions={{ headerTintColor: colors.chocolate[700], headerTitleStyle: { fontWeight: "700" }, contentStyle: { backgroundColor: "#fff" } }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ title: "Sign in", presentation: "modal" }} />
            <Stack.Screen name="search" options={{ title: "Search" }} />
            <Stack.Screen name="category/[slug]" options={{ title: "" }} />
            <Stack.Screen name="product/[slug]" options={{ title: "" }} />
            <Stack.Screen name="account/profile" options={{ title: "My profile" }} />
            <Stack.Screen name="account/addresses" options={{ title: "Saved addresses" }} />
            <Stack.Screen name="account/rewards" options={{ title: "Rewards & referrals" }} />
            <Stack.Screen name="address/[id]" options={{ title: "Address" }} />
            <Stack.Screen name="checkout" options={{ title: "Checkout" }} />
            <Stack.Screen name="pay/[id]" options={{ title: "Payment", gestureEnabled: false }} />
            <Stack.Screen name="orders/index" options={{ title: "My orders" }} />
            <Stack.Screen name="orders/[id]" options={{ title: "Order" }} />
          </Stack>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
