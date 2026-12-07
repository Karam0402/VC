import { useQuery } from "@tanstack/react-query";
import { FlatList, Share, Text, View } from "react-native";
import { Button, Loading, s, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { colors, radius } from "@/lib/theme";

const TYPE_LABEL: Record<string, string> = { EARN: "Earned", REDEEM: "Redeemed", EXPIRE: "Expired", REFERRAL_BONUS: "Referral bonus", ADJUSTMENT: "Adjustment", REVERSAL: "Reversed" };
const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function Rewards() {
  const loyalty = useQuery({ queryKey: ["me", "loyalty", 1], queryFn: () => api.me.loyalty(1) });
  const referral = useQuery({ queryKey: ["me", "referral"], queryFn: api.me.referral });
  if (loyalty.isLoading || referral.isLoading) return <Loading />;
  return (
    <FlatList
      style={s.screen}
      contentContainerStyle={{ padding: 16, gap: 10 }}
      data={loyalty.data?.data.transactions ?? []}
      keyExtractor={(t) => t.id}
      ListHeaderComponent={
        <View style={{ gap: 16, marginBottom: 8 }}>
          <View style={{ backgroundColor: colors.primary[500], borderRadius: radius.xl, padding: 20 }}>
            <Text style={{ color: "rgba(255,255,255,0.85)" }}>Reward points</Text>
            <Text style={{ color: "#fff", fontSize: 36, fontWeight: "800" }}>{loyalty.data?.data.balance ?? 0}</Text>
            <Text style={{ color: "rgba(255,255,255,0.85)" }}>Use points at checkout on your next order.</Text>
          </View>
          {referral.data ? (
            <View style={[s.card, { padding: 16, gap: 10 }]}>
              <Text style={{ fontWeight: "700", fontSize: 16 }}>Invite friends</Text>
              <Text style={s.muted}>{referral.data.bonusPoints > 0 ? `You get ${referral.data.bonusPoints} points when a friend you invite places their first order.` : "Share your code with friends."}</Text>
              <Text style={{ fontSize: 24, fontWeight: "800", letterSpacing: 4, color: colors.chocolate[700] }}>{referral.data.code}</Text>
              <Button title="Share my code" variant="outline" onPress={() => Share.share({ message: `Order from us with my code ${referral.data!.code}` })} />
              <Text style={{ fontSize: 12, color: colors.neutral[500] }}>
                {referral.data.friends.length} friends joined · {referral.data.pointsEarned} points earned
              </Text>
            </View>
          ) : null}
          <SectionTitle>Points history</SectionTitle>
          {!loyalty.data?.data.transactions.length ? <Text style={s.muted}>No points activity yet. You earn points on every order.</Text> : null}
        </View>
      }
      renderItem={({ item: t }) => (
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.neutral[100] }}>
          <View>
            <Text style={{ fontWeight: "600" }}>{TYPE_LABEL[t.type] ?? t.type}</Text>
            <Text style={{ fontSize: 12, color: colors.neutral[500] }}>{dateFmt.format(new Date(t.createdAt))}</Text>
          </View>
          <Text style={{ fontWeight: "700", color: t.points < 0 ? colors.error[700] : colors.veg }}>
            {t.points > 0 ? "+" : ""}
            {t.points}
          </Text>
        </View>
      )}
    />
  );
}
