import { formatINR, type CartLine } from "@erp/api-client";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { DietMark } from "@/components/product";
import { Button, Empty, Loading, s } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { errorMessage, useCart } from "@/lib/cart";
import { colors, radius } from "@/lib/theme";

function Line({ line, issue }: { line: CartLine; issue?: string }) {
  const { update, remove } = useCart();
  const busy = update.isPending || remove.isPending;
  return (
    <View style={{ flexDirection: "row", gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.neutral[100] }} testID="cart-line">
      {line.imageUrl ? <Image source={line.imageUrl} style={{ width: 64, height: 64, borderRadius: radius.md }} /> : <View style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.cream[100] }} />}
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flex: 1, flexDirection: "row", gap: 6, alignItems: "center" }}>
            <DietMark diet={line.dietType} />
            <Text style={{ fontWeight: "600", flexShrink: 1 }}>{line.productName}</Text>
          </View>
          <Text style={{ fontWeight: "700" }}>{formatINR(line.lineTotal)}</Text>
        </View>
        <Text style={s.muted}>{line.variantName}</Text>
        {line.cake ? (
          <Text style={[s.muted, { fontSize: 13 }]}>
            {line.cake.flavour} · {line.cake.weightKg} kg · {line.cake.isEggless ? "Eggless" : "With egg"}
            {line.cake.messageOnCake ? ` · “${line.cake.messageOnCake}”` : ""}
          </Text>
        ) : null}
        {line.addons.length ? <Text style={[s.muted, { fontSize: 13 }]}>+ {line.addons.map((a) => a.name).join(", ")}</Text> : null}
        {issue ? <Text style={s.error}>{issue}</Text> : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: colors.neutral[300], borderRadius: radius.md }}>
            <Pressable accessibilityLabel={`Fewer ${line.productName}`} disabled={busy || line.quantity <= 1} onPress={() => update.mutate({ id: line.id, quantity: line.quantity - 1 })} style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
              <Text style={{ fontSize: 18 }}>−</Text>
            </Pressable>
            <Text style={{ minWidth: 24, textAlign: "center", fontWeight: "600" }}>{line.quantity}</Text>
            <Pressable accessibilityLabel={`More ${line.productName}`} disabled={busy || line.quantity >= 50} onPress={() => update.mutate({ id: line.id, quantity: line.quantity + 1 })} style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
              <Text style={{ fontSize: 18 }}>+</Text>
            </Pressable>
          </View>
          <Pressable onPress={() => remove.mutate(line.id)} disabled={busy} hitSlop={8}>
            <Text style={{ color: colors.error[700] }}>Remove</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function Coupon() {
  const { cart, applyCoupon, removeCoupon } = useCart();
  const [code, setCode] = useState("");
  if (cart?.coupon) {
    return (
      <View style={{ borderWidth: 1, borderStyle: "dashed", borderColor: colors.neutral[300], borderRadius: radius.md, padding: 12, gap: 2 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ fontWeight: "700" }}>{cart.coupon.code}</Text>
          <Pressable onPress={() => removeCoupon.mutate()} hitSlop={8}>
            <Text style={s.link}>Remove</Text>
          </Pressable>
        </View>
        <Text style={{ color: cart.coupon.applied ? colors.success[700] : colors.neutral[600] }}>{cart.coupon.applied ? "Coupon applied" : (cart.coupon.message ?? "Doesn't apply to your cart yet")}</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput accessibilityLabel="Coupon code" placeholder="Coupon code" autoCapitalize="characters" value={code} onChangeText={setCode} style={[s.input, { flex: 1 }]} placeholderTextColor={colors.neutral[400]} />
        <Button title="Apply" variant="outline" disabled={!code.trim()} loading={applyCoupon.isPending} onPress={() => applyCoupon.mutate(code.trim().toUpperCase(), { onSuccess: () => setCode("") })} />
      </View>
      {applyCoupon.isError ? <Text style={s.error}>{errorMessage(applyCoupon.error)}</Text> : null}
    </View>
  );
}

export default function CartTab() {
  const { cart, isLoading, refetch, isRefetching } = useCart();
  const { status } = useAuth();
  const router = useRouter();
  if (isLoading || !cart) return <Loading />;
  if (!cart.items.length) {
    return (
      <View style={s.pad}>
        <Empty title="Your cart is empty">
          <Button title="Browse the menu" onPress={() => router.push("/menu")} />
        </Empty>
      </View>
    );
  }
  const blocking = cart.issues.length > 0;
  return (
    <View style={s.screen}>
      <FlatList
        data={cart.items}
        keyExtractor={(l) => l.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
        renderItem={({ item }) => <Line line={item} issue={cart.issues.find((i) => i.itemId === item.id)?.message} />}
        ListFooterComponent={
          <View style={{ gap: 12, paddingTop: 16 }}>
            <Coupon />
            {cart.totals ? (
              <View style={{ gap: 4 }}>
                <Row label={`Items (${cart.itemCount})`} value={formatINR(cart.totals.subtotal)} />
                {Number(cart.totals.discount) > 0 ? <Row label="Coupon discount" value={`−${formatINR(cart.totals.discount)}`} green /> : null}
                <Text style={[s.muted, { fontSize: 12 }]}>{cart.totals.note}.</Text>
              </View>
            ) : null}
          </View>
        }
      />
      <View style={{ borderTopWidth: 1, borderColor: colors.neutral[200], padding: 12, gap: 8, backgroundColor: "#fff" }}>
        {blocking ? <Text style={s.error}>Remove or change the items marked above to continue.</Text> : null}
        <Button
          testID="go-checkout"
          title={status === "signedIn" ? `Checkout · ${formatINR(cart.totals?.total)}` : "Sign in to checkout"}
          disabled={blocking}
          onPress={() => (status === "signedIn" ? router.push("/checkout") : router.push("/login"))}
        />
      </View>
    </View>
  );
}

function Row({ label, value, green }: { label: string; value: string; green?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={green ? { color: colors.success[700] } : undefined}>{label}</Text>
      <Text style={[{ fontWeight: "600" }, green ? { color: colors.success[700] } : null]}>{value}</Text>
    </View>
  );
}
