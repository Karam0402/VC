import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Linking, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { Empty, Button, Loading, s } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/cart";
import { razorpayCheckoutHtml, type PaymentMessage } from "@/lib/razorpay-html";

const STORE_NAME = process.env.EXPO_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

/** Razorpay Checkout in a WebView; the API verifies the signature (and the webhook backs it up). */
export default function PayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [verifying, setVerifying] = useState(false);
  const [problem, setProblem] = useState<string>();
  const handled = useRef(false);
  const handoff = useQuery({ queryKey: ["pay", id], queryFn: () => api.orders.pay(id), gcTime: 0, retry: false });

  const toOrder = (params: Record<string, string> = {}) => router.replace({ pathname: "/orders/[id]", params: { id, ...params } });

  async function onMessage(e: WebViewMessageEvent) {
    if (handled.current) return;
    let m: PaymentMessage;
    try {
      m = JSON.parse(e.nativeEvent.data) as PaymentMessage;
    } catch {
      return;
    }
    handled.current = true;
    if (m.type !== "paid") return toOrder({ payment: m.type === "dismissed" ? "Payment was not completed. You can try again." : m.message });
    setVerifying(true);
    try {
      const order = await api.orders.verifyPayment(id, { razorpayOrderId: m.razorpayOrderId, razorpayPaymentId: m.razorpayPaymentId, razorpaySignature: m.razorpaySignature });
      qc.setQueryData(["orders", "detail", id], order);
      void qc.invalidateQueries({ queryKey: ["orders"] });
      toOrder({ placed: "1" });
    } catch (err) {
      // The webhook will still confirm a real payment; show the order with a note.
      setProblem(errorMessage(err));
      setVerifying(false);
    }
  }

  if (handoff.isError || problem) {
    return (
      <View style={s.pad}>
        <Empty title={problem ?? errorMessage(handoff.error)}>
          <Button title="View order" onPress={() => toOrder()} />
        </Empty>
      </View>
    );
  }
  if (!handoff.data || verifying) return <Loading />;
  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: `Pay for #${handoff.data.orderNumber}` }} />
      <WebView
        originWhitelist={["*"]}
        source={{ html: razorpayCheckoutHtml(handoff.data, { name: user?.fullName, email: user?.email, contact: user?.phone }, STORE_NAME), baseUrl: "https://checkout.razorpay.com" }}
        onMessage={onMessage}
        javaScriptEnabled
        setSupportMultipleWindows={false}
        // UPI apps (GPay, PhonePe, Paytm…) are opened through intent links: hand those to the OS.
        onShouldStartLoadWithRequest={(req) => {
          if (/^(https?|about|data|blob):/i.test(req.url)) return true;
          void Linking.openURL(req.url).catch(() => undefined);
          return false;
        }}
        startInLoadingState
        renderLoading={() => <Loading />}
      />
    </View>
  );
}
