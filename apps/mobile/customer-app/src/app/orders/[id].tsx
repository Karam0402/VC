import { formatDateTime, formatINR, formatPhone, orderStatusLabel, PAYMENT_STATUS_LABEL, type Order } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { StatusPill } from "@/components/order";
import { Button, Chip, FormError, Loading, s, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { CART_KEY, errorMessage } from "@/lib/cart";
import { shareInvoice } from "@/lib/invoice";
import { colors, radius } from "@/lib/theme";

const REASONS = ["Ordered by mistake", "Want to change items", "Delivery time is too late", "Other"];

function Tracking({ order }: { order: Order }) {
  if (order.tracking.cancelled) {
    return (
      <View style={{ backgroundColor: colors.neutral[100], padding: 12, borderRadius: radius.md }}>
        <Text style={{ fontWeight: "600" }}>Cancelled {formatDateTime(order.tracking.cancelled.at)}</Text>
        {order.tracking.cancelled.reason ? <Text style={s.muted}>{order.tracking.cancelled.reason}</Text> : null}
      </View>
    );
  }
  if (order.status === "PENDING_PAYMENT") return <Text style={s.muted}>Complete the payment to confirm this order. Unpaid orders are cancelled automatically after a few minutes.</Text>;
  return (
    <View>
      {order.tracking.steps.map((st, i) => {
        const next = order.tracking.steps[i + 1];
        const current = st.done && !next?.done;
        return (
          <View key={st.status} style={{ flexDirection: "row", gap: 12 }}>
            <View style={{ alignItems: "center" }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: st.done ? colors.primary[500] : "#fff", borderWidth: st.done ? 0 : 2, borderColor: colors.neutral[300] }}>
                {st.done ? <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>✓</Text> : null}
              </View>
              {next ? <View style={{ width: 2, flex: 1, minHeight: 18, backgroundColor: next.done ? colors.primary[500] : colors.neutral[200] }} /> : null}
            </View>
            <View style={{ paddingBottom: 14 }}>
              <Text style={{ fontWeight: current ? "700" : "400", color: st.done ? colors.neutral[900] : colors.neutral[400] }}>{orderStatusLabel(st.status, order.fulfillmentType)}</Text>
              {st.at ? <Text style={{ fontSize: 12, color: colors.neutral[500] }}>{formatDateTime(st.at)}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default function OrderScreen() {
  const { id, placed, payment } = useLocalSearchParams<{ id: string; placed?: string; payment?: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const key = ["orders", "detail", id];
  const q = useQuery({ queryKey: key, queryFn: () => api.orders.get(id), refetchInterval: (x) => (x.state.data && !["DELIVERED", "CANCELLED"].includes(x.state.data.status) ? 20_000 : false) });
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState<string>();
  const set = (o: Order) => {
    qc.setQueryData(key, o);
    void qc.invalidateQueries({ queryKey: ["orders"] });
  };
  const cancel = useMutation({ mutationFn: () => api.orders.cancel(id, reason!), onSuccess: (o) => (set(o), setCancelling(false)) });
  const reorder = useMutation({ mutationFn: () => api.orders.reorder(id), onSuccess: (r) => (qc.setQueryData(CART_KEY, r.cart), router.push("/cart")) });
  const invoice = useMutation({ mutationFn: () => shareInvoice(id, q.data!.invoice!.number) });

  const o = q.data;
  if (q.isLoading) return <Loading />;
  if (!o) return <FormError message={errorMessage(q.error)} />;
  const t = o.totals;

  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.pad, { paddingBottom: 40 }]} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      <Stack.Screen options={{ title: `Order #${o.orderNumber}` }} />
      {placed && o.status !== "PENDING_PAYMENT" && o.status !== "CANCELLED" ? (
        <View style={{ backgroundColor: colors.success[50], padding: 14, borderRadius: radius.md }} accessibilityRole="alert">
          <Text style={{ color: colors.success[700], fontWeight: "700" }}>Thank you! Your order is placed.</Text>
          <Text style={{ color: colors.success[700] }}>We&apos;ll notify you as it moves along.</Text>
        </View>
      ) : null}
      {payment && o.canPay ? <FormError message={payment} /> : null}

      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={s.muted}>
          {formatDateTime(o.placedAt ?? o.createdAt)} · {o.fulfillmentType === "PICKUP" ? "Pickup" : "Delivery"}
        </Text>
        <StatusPill status={o.status} label={orderStatusLabel(o.status, o.fulfillmentType)} />
      </View>
      {o.scheduledFor ? <Text>Scheduled for {formatDateTime(o.scheduledFor)}{o.slot ? ` (${o.slot})` : ""}</Text> : null}

      <View style={{ gap: 8 }}>
        {o.canPay ? <Button title={`Pay ${formatINR(t.total)}`} onPress={() => router.push({ pathname: "/pay/[id]", params: { id } })} testID="pay-now" /> : null}
        {o.invoice ? <Button title="Download invoice" variant="outline" loading={invoice.isPending} onPress={() => invoice.mutate()} /> : null}
        {["DELIVERED", "CANCELLED"].includes(o.status) ? <Button title="Order again" variant="outline" loading={reorder.isPending} onPress={() => reorder.mutate()} /> : null}
        {[invoice, reorder].map((m, i) => (m.isError ? <FormError key={i} message={errorMessage(m.error)} /> : null))}
      </View>

      <View style={[s.card, { padding: 16 }]}>
        <Tracking order={o} />
        {o.deliveryPartner ? (
          <Pressable onPress={() => o.deliveryPartner?.phone && Linking.openURL(`tel:${o.deliveryPartner.phone}`)}>
            <Text style={{ marginTop: 6 }}>
              Delivery partner: <Text style={{ fontWeight: "600" }}>{o.deliveryPartner.name}</Text>
              {o.deliveryPartner.phone ? <Text style={s.link}>  Call</Text> : null}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <SectionTitle>{o.fulfillmentType === "PICKUP" ? "Pickup" : "Delivering to"}</SectionTitle>
      {o.deliveryAddress ? (
        <Text>
          {o.deliveryAddress.recipientName}, {formatPhone(o.deliveryAddress.phone)}
          {"\n"}
          {[o.deliveryAddress.addressLine1, o.deliveryAddress.addressLine2, o.deliveryAddress.landmark].filter(Boolean).join(", ")}
          {"\n"}
          {o.deliveryAddress.city}, {o.deliveryAddress.state} {o.deliveryAddress.pincode}
        </Text>
      ) : (
        <Text>Collect from the store. Show this order number at the counter.</Text>
      )}
      <Text>
        Payment: <Text style={{ fontWeight: "600" }}>{PAYMENT_STATUS_LABEL[o.paymentStatus]}</Text>
      </Text>
      {o.refunds.map((r, i) => (
        <Text key={i} style={s.muted}>
          Refund of {formatINR(r.amount)}: {r.status === "COMPLETED" ? "sent to your original payment method" : r.status.toLowerCase()}
        </Text>
      ))}

      <SectionTitle>Items</SectionTitle>
      <View style={[s.card, { padding: 16, gap: 6 }]}>
        {o.items.map((i) => (
          <View key={i.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ flex: 1 }}>
              {i.quantity} × {i.productName} <Text style={s.muted}>({i.variantName})</Text>
              {i.cake ? <Text style={s.muted}>{`\n${i.cake.flavour}, ${i.cake.weightKg} kg${i.cake.messageOnCake ? `, “${i.cake.messageOnCake}”` : ""}`}</Text> : null}
            </Text>
            <Text>{formatINR(i.lineTotal)}</Text>
          </View>
        ))}
        <View style={{ height: 1, backgroundColor: colors.neutral[200], marginVertical: 4 }} />
        <Line label="Items" value={formatINR(t.subtotal)} />
        {Number(t.couponDiscount) > 0 ? <Line label={`Coupon ${o.couponCode ?? ""}`} value={`−${formatINR(t.couponDiscount)}`} /> : null}
        {Number(t.loyaltyDiscount) > 0 ? <Line label="Reward points" value={`−${formatINR(t.loyaltyDiscount)}`} /> : null}
        {o.fulfillmentType === "DELIVERY" ? <Line label="Delivery" value={Number(t.deliveryCharge) > 0 ? formatINR(t.deliveryCharge) : "Free"} /> : null}
        <Line label="GST included" value={formatINR(t.tax)} />
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ fontWeight: "800", fontSize: 17 }}>Total</Text>
          <Text style={{ fontWeight: "800", fontSize: 17 }}>{formatINR(t.total)}</Text>
        </View>
        {o.loyalty.earned > 0 ? <Text style={{ color: colors.success[700] }}>You earned {o.loyalty.earned} reward points.</Text> : null}
      </View>

      {o.canCancel ? (
        cancelling ? (
          <View style={[s.card, { padding: 16, gap: 10, borderColor: colors.error[500] }]}>
            <Text style={{ fontWeight: "600" }}>Why are you cancelling?</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {REASONS.map((r) => (
                <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />
              ))}
            </View>
            {o.paymentStatus === "PAID" ? <Text style={s.muted}>Your payment of {formatINR(t.paid)} will be refunded to the original method in 5 to 7 working days.</Text> : null}
            {cancel.isError ? <FormError message={errorMessage(cancel.error)} /> : null}
            <Button title="Cancel order" disabled={!reason} loading={cancel.isPending} onPress={() => cancel.mutate()} style={{ backgroundColor: colors.error[500] }} />
            <Button title="Keep order" variant="ghost" onPress={() => setCancelling(false)} />
          </View>
        ) : (
          <Button title="Cancel order" variant="outline" onPress={() => setCancelling(true)} />
        )
      ) : null}
    </ScrollView>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={s.muted}>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}
