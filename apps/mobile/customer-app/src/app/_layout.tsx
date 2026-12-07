import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "@/lib/auth";
import { colors } from "@/lib/theme";

export default function RootLayout() {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }));
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <StatusBar style="dark" />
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
          </Stack>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
