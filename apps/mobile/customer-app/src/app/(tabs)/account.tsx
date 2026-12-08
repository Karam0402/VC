import { formatPhone } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { ProductRail } from "@/components/product";
import { Button, Empty, s } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { colors } from "@/lib/theme";

function Row({ href, label }: { href: "/orders" | "/wishlist" | "/account/profile" | "/account/addresses" | "/account/rewards"; label: string }) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" style={{ paddingVertical: 16, borderBottomWidth: 1, borderColor: colors.neutral[100], flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ fontSize: 16 }}>{label}</Text>
        <Text style={{ color: colors.neutral[400] }}>›</Text>
      </Pressable>
    </Link>
  );
}

export default function Account() {
  const { status, user, signOut } = useAuth();
  const router = useRouter();
  const profile = useQuery({ queryKey: ["me", "profile"], queryFn: api.me.profile, enabled: status === "signedIn" });
  const recent = useQuery({ queryKey: ["me", "recent"], queryFn: api.me.recentlyViewed, enabled: status === "signedIn" && user?.type === "CUSTOMER" });

  if (status !== "signedIn") {
    return (
      <View style={s.pad}>
        <Empty title="Track orders, save addresses and earn reward points.">
          <Button title="Sign in or create an account" onPress={() => router.push("/login")} disabled={status === "loading"} />
        </Empty>
      </View>
    );
  }
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 32, gap: 20 }}>
      <View style={[s.pad, { paddingBottom: 0 }]}>
        <Text style={s.h1}>{user?.fullName ?? "Welcome"}</Text>
        <Text style={s.muted}>{formatPhone(user?.phone) || user?.email}</Text>
        <View style={{ marginTop: 8, alignSelf: "flex-start", backgroundColor: colors.cream[200], borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ fontWeight: "700", color: colors.chocolate[700] }}>{profile.data?.loyaltyBalance ?? 0} reward points</Text>
        </View>
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <Row href="/orders" label="My orders" />
        <Row href="/wishlist" label="Wishlist" />
        <Row href="/account/profile" label="My profile" />
        <Row href="/account/addresses" label="Saved addresses" />
        <Row href="/account/rewards" label="Rewards & referrals" />
      </View>
      {recent.data?.length ? <ProductRail title="Recently viewed" products={recent.data} /> : null}
      <View style={{ paddingHorizontal: 16 }}>
        <Button title="Sign out" variant="outline" onPress={signOut} />
      </View>
    </ScrollView>
  );
}
