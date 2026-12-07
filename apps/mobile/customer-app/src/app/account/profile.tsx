import { formatPhone } from "@erp/api-client";
import { updateProfileSchema } from "@erp/validation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import { Button, Field, FormError, Loading, s } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { colors } from "@/lib/theme";

export default function Profile() {
  const qc = useQueryClient();
  const { reload } = useAuth();
  const { data: p } = useQuery({ queryKey: ["me", "profile"], queryFn: api.me.profile });
  const [f, setF] = useState({ fullName: "", email: "", dateOfBirth: "", anniversaryDate: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [offers, setOffers] = useState<boolean | null>(null);
  const [offersError, setOffersError] = useState<string>();

  useEffect(() => {
    if (p) setF({ fullName: p.fullName ?? "", email: p.email ?? "", dateOfBirth: p.dateOfBirth?.slice(0, 10) ?? "", anniversaryDate: p.anniversaryDate?.slice(0, 10) ?? "" });
  }, [p]);
  if (!p) return <Loading />;
  const set = (k: keyof typeof f) => (t: string) => (setSaved(false), setF({ ...f, [k]: t }));

  /** Offers are switched on or off straight away; no need to press Save. */
  async function toggleOffers(on: boolean) {
    setOffers(on);
    setOffersError(undefined);
    try {
      await api.me.updateProfile({ promoOptIn: on });
      await qc.invalidateQueries({ queryKey: ["me", "profile"] });
    } catch {
      setOffers(!on);
      setOffersError("Couldn't change this. Please try again.");
    }
  }

  async function save() {
    const v = validate(updateProfileSchema, { fullName: f.fullName, email: f.email || null, dateOfBirth: f.dateOfBirth || null, anniversaryDate: f.anniversaryDate || null });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      await api.me.updateProfile(v.data);
      await qc.invalidateQueries({ queryKey: ["me", "profile"] });
      await reload();
      setSaved(true);
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      {!p.fullName ? <Text style={{ color: colors.primary[700] }}>Welcome! Tell us your name so we know who the cake is for.</Text> : null}
      <FormError message={errors._} />
      <Field label="Full name" value={f.fullName} onChangeText={set("fullName")} error={errors.fullName} />
      <Field label="Mobile number" value={formatPhone(p.phone)} editable={false} hint={p.phoneVerified ? "Verified" : "Not verified"} />
      <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={f.email} onChangeText={set("email")} error={errors.email} />
      <Field label="Birthday (YYYY-MM-DD)" placeholder="1995-08-15" value={f.dateOfBirth} onChangeText={set("dateOfBirth")} error={errors.dateOfBirth} />
      <Field label="Anniversary (YYYY-MM-DD)" value={f.anniversaryDate} onChangeText={set("anniversaryDate")} error={errors.anniversaryDate} />
      <Button title="Save changes" loading={busy} onPress={save} />
      {saved ? <Text style={{ color: colors.veg, textAlign: "center" }}>Saved</Text> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderColor: colors.neutral[100] }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: "700" }}>Offers and new arrivals</Text>
          <Text style={{ color: colors.neutral[600], fontSize: 13 }}>Occasional messages about deals and new cakes. Order updates are always sent.</Text>
        </View>
        <Switch testID="offers-switch" value={offers ?? p.promoOptIn} onValueChange={toggleOffers} accessibilityLabel="Offers and new arrivals" />
      </View>
      <FormError message={offersError} />
    </ScrollView>
  );
}
