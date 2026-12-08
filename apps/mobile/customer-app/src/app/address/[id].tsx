import type { Address } from "@erp/api-client";
import { addressSchema } from "@erp/validation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Location from "expo-location";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Switch, Text, View } from "react-native";
import { Button, Chip, Field, FormError, s } from "@/components/ui";
import { api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { colors } from "@/lib/theme";

type F = { label: Address["label"]; recipientName: string; phone: string; addressLine1: string; addressLine2: string; landmark: string; city: string; state: string; pincode: string; isDefault: boolean; latitude?: number; longitude?: number };
const empty: F = { label: "HOME", recipientName: "", phone: "", addressLine1: "", addressLine2: "", landmark: "", city: "", state: "", pincode: "", isDefault: false };

export default function AddressForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const router = useRouter();
  const qc = useQueryClient();
  const { data: list } = useQuery({ queryKey: ["me", "addresses"], queryFn: api.me.addresses, enabled: !isNew });
  const [f, setF] = useState<F>(empty);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const a = list?.find((x) => x.id === id);
    if (a)
      setF({
        label: a.label,
        recipientName: a.recipientName,
        phone: a.phone.replace(/^\+91/, ""),
        addressLine1: a.addressLine1,
        addressLine2: a.addressLine2 ?? "",
        landmark: a.landmark ?? "",
        city: a.city,
        state: a.state,
        pincode: a.pincode,
        isDefault: a.isDefault,
        latitude: a.latitude ? Number(a.latitude) : undefined,
        longitude: a.longitude ? Number(a.longitude) : undefined,
      });
  }, [list, id]);
  const set = (k: keyof F) => (t: string) => setF({ ...f, [k]: t });
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string>();

  /** GPS pin for exact delivery distance; also fills city, state and PIN from the phone's geocoder. */
  async function pinLocation() {
    setLocError(undefined);
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") return setLocError("Location permission was denied. You can still save the address.");
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const latitude = Number(pos.coords.latitude.toFixed(6));
      const longitude = Number(pos.coords.longitude.toFixed(6));
      const [place] = await Location.reverseGeocodeAsync({ latitude, longitude }).catch(() => []);
      setF((cur) => ({
        ...cur,
        latitude,
        longitude,
        city: cur.city || place?.city || place?.subregion || "",
        state: cur.state || place?.region || "",
        pincode: cur.pincode || (place?.postalCode && /^\d{6}$/.test(place.postalCode) ? place.postalCode : ""),
        addressLine2: cur.addressLine2 || place?.district || "",
      }));
    } catch {
      setLocError("Couldn't get your location. Try again or save without it.");
    } finally {
      setLocating(false);
    }
  }

  async function save() {
    const v = validate(addressSchema, { ...f, addressLine2: f.addressLine2 || undefined, landmark: f.landmark || undefined });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      if (isNew) await api.me.addAddress(v.data);
      else await api.me.updateAddress(id, v.data);
      await qc.invalidateQueries({ queryKey: ["me", "addresses"] });
      router.back();
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Stack.Screen options={{ title: isNew ? "New address" : "Edit address" }} />
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <FormError message={errors._} />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["HOME", "WORK", "OTHER"] as const).map((l) => (
            <Chip key={l} label={l[0] + l.slice(1).toLowerCase()} selected={f.label === l} onPress={() => setF({ ...f, label: l })} />
          ))}
        </View>
        <View style={{ gap: 6 }}>
          <Button title={f.latitude !== undefined ? "Location pinned ✓ (update)" : "Use my current location"} variant="outline" loading={locating} onPress={pinLocation} />
          {locError ? <Text style={s.error}>{locError}</Text> : <Text style={s.hint}>Helps us work out the exact delivery charge.</Text>}
        </View>
        <Field label="Recipient name" autoComplete="name" value={f.recipientName} onChangeText={set("recipientName")} error={errors.recipientName} />
        <Field label="Mobile number" keyboardType="phone-pad" value={f.phone} onChangeText={set("phone")} error={errors.phone} />
        <Field label="Flat, house no., building, street" value={f.addressLine1} onChangeText={set("addressLine1")} error={errors.addressLine1} />
        <Field label="Area, locality (optional)" value={f.addressLine2} onChangeText={set("addressLine2")} />
        <Field label="Landmark (optional)" value={f.landmark} onChangeText={set("landmark")} />
        <Field label="City" value={f.city} onChangeText={set("city")} error={errors.city} />
        <Field label="State" value={f.state} onChangeText={set("state")} error={errors.state} />
        <Field label="PIN code" keyboardType="number-pad" maxLength={6} value={f.pincode} onChangeText={set("pincode")} error={errors.pincode} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text>Make this my default address</Text>
          <Switch value={f.isDefault} onValueChange={(v) => setF({ ...f, isDefault: v })} trackColor={{ true: colors.primary[400] }} />
        </View>
        <Button title="Save address" loading={busy} onPress={save} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
