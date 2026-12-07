import { ApiError, formatDay, formatINR, newIdempotencyKey, type CheckoutInput } from "@erp/api-client";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Chip, FormError, Loading, s, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CART_KEY, errorMessage } from "@/lib/cart";
import { colors, radius } from "@/lib/theme";

function Option({ title, sub, selected, disabled, onPress, testID }: { title: string; sub?: string; selected: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={onPress} style={{ flex: 1, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: selected ? colors.primary[500] : colors.neutral[200], backgroundColor: selected ? colors.primary[50] : "#fff", opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontWeight: "600" }}>{title}</Text>
      {sub ? <Text style={[s.muted, { fontSize: 12 }]}>{sub}</Text> : null}
    </Pressable>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={tone ? { color: tone } : undefined}>{label}</Text>
      <Text style={[{ fontVariant: ["tabular-nums"] }, tone ? { color: tone } : null]}>{value}</Text>
    </View>
  );
}

export default function Checkout() {
  const { status } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const ready = status === "signedIn";
  const [fulfillmentType, setFulfillment] = useState<"DELIVERY" | "PICKUP">("DELIVERY");
  const [addressId, setAddressId] = useState<string>();
  const [when, setWhen] = useState<"now" | "later">("now");
  const [date, setDate] = useState<string>();
  const [slotId, setSlotId] = useState<string>();
  const [usePoints, setUsePoints] = useState(false);
  const [notes, setNotes] = useState("");
  const [method, setMethod] = useState<"ONLINE" | "COD">("ONLINE");
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string>();
  const attemptKey = useRef<string | null>(null);

  useEffect(() => {
    if (status === "signedOut") router.replace("/login");
  }, [status, router]);

  const addresses = useQuery({ queryKey: ["me", "addresses"], queryFn: api.me.addresses, enabled: ready });
  const store = useQuery({ queryKey: ["store"], queryFn: api.store.info, enabled: ready });
  const slots = useQuery({ queryKey: ["store", "slots"], queryFn: () => api.store.slots(), enabled: ready && when === "later" });
  useEffect(() => {
    if (!addressId && addresses.data?.length) setAddressId((addresses.data.find((a) => a.isDefault) ?? addresses.data[0])!.id);
  }, [addresses.data, addressId]);
  useEffect(() => {
    if (store.data && !store.data.delivery.enabled && store.data.pickup.enabled) setFulfillment("PICKUP");
  }, [store.data]);

  const input = useMemo<CheckoutInput>(
    () => ({ fulfillmentType, addressId: fulfillmentType === "DELIVERY" ? addressId : undefined, scheduledDate: when === "later" ? date : undefined, slotId: when === "later" ? slotId : undefined, loyaltyPoints: usePoints ? 1_000_000 : 0, notes: notes.trim() || undefined }),
    [fulfillmentType, addressId, when, date, slotId, usePoints, notes],
  );
  const quote = useQuery({ queryKey: ["checkout-quote", input], queryFn: () => api.orders.quote(input), enabled: ready, placeholderData: keepPreviousData });
  const q = quote.data;
  useEffect(() => {
    if (q && !q.payment.online && q.payment.cod) setMethod("COD");
    if (q && q.payment.online && !q.payment.cod) setMethod("ONLINE");
  }, [q]);

  if (!ready || !q) return quote.isError ? <FormError message={errorMessage(quote.error)} /> : <Loading />;

  async function place() {
    setError(undefined);
    setPlacing(true);
    attemptKey.current ??= newIdempotencyKey();
    try {
      const { order, payment } = await api.orders.place({ checkout: { ...input, loyaltyPoints: usePoints ? q!.loyalty.pointsUsed : 0 }, paymentMethod: method }, attemptKey.current);
      attemptKey.current = null;
      void qc.invalidateQueries({ queryKey: CART_KEY });
      void qc.invalidateQueries({ queryKey: ["orders"] });
      if (payment) router.replace({ pathname: "/pay/[id]", params: { id: order.id } });
      else router.replace({ pathname: "/orders/[id]", params: { id: order.id, placed: "1" } });
    } catch (e) {
      if (e instanceof ApiError) attemptKey.current = null;
      setError(errorMessage(e));
      void quote.refetch();
    } finally {
      setPlacing(false);
    }
  }

  const days = slots.data ?? [];
  const day = days.find((d) => d.date === date);
  const problems = [...q.issues.map((i) => i.message), ...q.blockers];
  const t = q.totals;

  return (
    <SafeAreaView style={s.screen} edges={["bottom"]}>
      <ScrollView contentContainerStyle={[s.pad, { paddingBottom: 32 }]} keyboardShouldPersistTaps="handled">
        <SectionTitle>How would you like it?</SectionTitle>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Option title="Delivery" sub={store.data?.delivery.enabled === false ? "Not available now" : `Within ${store.data?.delivery.radiusKm ?? "–"} km`} selected={fulfillmentType === "DELIVERY"} disabled={store.data?.delivery.enabled === false} onPress={() => setFulfillment("DELIVERY")} />
          <Option title="Pickup" sub={store.data ? store.data.branch.addressLine1 : "From the store"} selected={fulfillmentType === "PICKUP"} disabled={store.data?.pickup.enabled === false} onPress={() => setFulfillment("PICKUP")} testID="pickup" />
        </View>

        {fulfillmentType === "DELIVERY" ? (
          <View style={{ gap: 8 }}>
            <SectionTitle
              action={
                <Pressable onPress={() => router.push({ pathname: "/address/[id]", params: { id: "new" } })} hitSlop={8}>
                  <Text style={s.link}>Add new</Text>
                </Pressable>
              }
            >
              Deliver to
            </SectionTitle>
            {addresses.data?.length === 0 ? <Text style={s.muted}>Add an address to get your order delivered.</Text> : null}
            {addresses.data?.map((a) => (
              <Option key={a.id} title={`${a.label[0] + a.label.slice(1).toLowerCase()} · ${a.recipientName}`} sub={[a.addressLine1, a.city, a.pincode].join(", ")} selected={addressId === a.id} onPress={() => setAddressId(a.id)} />
            ))}
          </View>
        ) : null}

        <SectionTitle>When?</SectionTitle>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Chip label="As soon as possible" selected={when === "now"} onPress={() => setWhen("now")} />
          <Chip label="Schedule" selected={when === "later"} onPress={() => setWhen("later")} />
        </View>
        {when === "later" ? (
          slots.isLoading ? (
            <Loading />
          ) : (
            <View style={{ gap: 8 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {days.map((d) => (
                  <Chip key={d.date} label={formatDay(d.date)} selected={date === d.date} onPress={() => (setDate(d.date), setSlotId(undefined))} />
                ))}
              </ScrollView>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {day?.slots.map((sl) => (
                  <Chip key={sl.id} label={sl.label} sub={!sl.available ? (sl.reason === "FULL" ? "Full" : sl.reason === "CLOSED" ? "Closed" : "Too soon") : Number(sl.extraCharge) > 0 ? `+${formatINR(sl.extraCharge)}` : undefined} selected={slotId === sl.id} onPress={sl.available ? () => setSlotId(sl.id) : undefined} />
                ))}
              </View>
            </View>
          )
        ) : null}

        <SectionTitle>Payment</SectionTitle>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Option title="Pay online" sub={q.payment.online ? "UPI, cards, net banking" : "Not available now"} selected={method === "ONLINE"} disabled={!q.payment.online} onPress={() => setMethod("ONLINE")} />
          <Option title={fulfillmentType === "PICKUP" ? "Pay at store" : "Cash on delivery"} sub="Cash or UPI on receipt" selected={method === "COD"} disabled={!q.payment.cod} onPress={() => setMethod("COD")} testID="cod" />
        </View>
        <TextInput accessibilityLabel="Note for the store" placeholder="Note for the store (optional)" value={notes} onChangeText={setNotes} maxLength={500} multiline style={[s.input, { minHeight: 64, textAlignVertical: "top" }]} placeholderTextColor={colors.neutral[400]} />

        {q.loyalty.enabled && q.loyalty.balance > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.cream[100], padding: 12, borderRadius: radius.md }}>
            <Text style={{ flex: 1 }}>
              Use reward points ({q.loyalty.balance} available, 1 point = {formatINR(q.loyalty.pointValue)})
            </Text>
            <Switch value={usePoints} onValueChange={setUsePoints} accessibilityLabel="Use reward points" />
          </View>
        ) : null}

        <View style={[s.card, { padding: 16, gap: 6 }]}>
          {q.items.map((i) => (
            <Row key={i.id} label={`${i.quantity} × ${i.productName}`} value={formatINR(i.lineTotal)} />
          ))}
          <View style={{ height: 1, backgroundColor: colors.neutral[200], marginVertical: 4 }} />
          <Row label="Items" value={formatINR(t.subtotal)} />
          {Number(t.couponDiscount) > 0 ? <Row label={`Coupon ${q.coupon?.code ?? ""}`} value={`−${formatINR(t.couponDiscount)}`} tone={colors.success[700]} /> : null}
          {Number(t.loyaltyDiscount) > 0 ? <Row label={`Reward points (${q.loyalty.pointsUsed})`} value={`−${formatINR(t.loyaltyDiscount)}`} tone={colors.success[700]} /> : null}
          {fulfillmentType === "DELIVERY" ? <Row label="Delivery" value={Number(t.deliveryCharge) > 0 ? formatINR(t.deliveryCharge) : "Free"} /> : null}
          {Number(t.slotCharge) > 0 ? <Row label="Time slot" value={formatINR(t.slotCharge)} /> : null}
          <Row label="GST included" value={formatINR(t.tax)} tone={colors.neutral[500]} />
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
            <Text style={{ fontSize: 18, fontWeight: "800" }}>To pay</Text>
            <Text testID="checkout-total" style={{ fontSize: 18, fontWeight: "800" }}>
              {formatINR(t.total)}
            </Text>
          </View>
        </View>
        {problems.length ? <FormError message={problems.join("\n")} /> : null}
        <FormError message={error} />
        <Button testID="place-order" title={method === "ONLINE" ? `Pay ${formatINR(t.total)}` : `Place order · ${formatINR(t.total)}`} loading={placing} disabled={!q.canPlaceOrder || quote.isFetching || (when === "later" && !slotId)} onPress={place} />
      </ScrollView>
    </SafeAreaView>
  );
}
