import { formatPaise, type CakeOption } from "@erp/api-client";
import { perKgFromVariant, quoteCustomCake, type CakeOptionKind } from "@erp/shared-types";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Chip, Empty, Field, Loading, s, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errorMessage, useCart } from "@/lib/cart";
import { apiErrors } from "@/lib/form";
import { colors, radius } from "@/lib/theme";

const STEPS: Array<{ type: CakeOptionKind; title: string; required: boolean }> = [
  { type: "FLAVOUR", title: "Flavour", required: true },
  { type: "WEIGHT", title: "Weight", required: true },
  { type: "EGG_PREFERENCE", title: "Egg or eggless", required: true },
  { type: "SHAPE", title: "Shape", required: true },
  { type: "DESIGN", title: "Design", required: false },
];

function optionSub(o: CakeOption): string | undefined {
  if (o.pricePerKg) return `${formatPaise(Number(o.pricePerKg) * 100)}/kg`;
  if (Number(o.priceAdjustment) > 0) return `+${formatPaise(Number(o.priceAdjustment) * 100)}`;
  return undefined;
}

export default function CakeBuilder() {
  const params = useLocalSearchParams<{ product?: string }>();
  const router = useRouter();
  const { status } = useAuth();
  const options = useQuery({ queryKey: ["cake-options"], queryFn: api.catalog.cakeOptions });
  const bases = useQuery({
    queryKey: ["custom-cake-bases"],
    queryFn: async () => Promise.all((await api.catalog.products({ customCake: "true", catalogType: "BAKERY", pageSize: 20 })).data.map((p) => api.catalog.product(p.slug))),
  });
  const [baseSlug, setBaseSlug] = useState<string>();
  const [picked, setPicked] = useState<Partial<Record<CakeOptionKind, string>>>({});
  const [message, setMessage] = useState("");
  const [instructions, setInstructions] = useState("");
  const [reference, setReference] = useState<{ url: string } | null>(null);
  const [uploadError, setUploadError] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const { add } = useCart();

  useEffect(() => {
    if (params.product) setBaseSlug(params.product);
  }, [params.product]);

  const base = bases.data?.find((b) => b.slug === baseSlug) ?? bases.data?.[0];
  const find = (t: CakeOptionKind) => options.data?.[t]?.find((o) => o.id === picked[t]);
  const quote = useMemo(() => {
    const flavour = find("FLAVOUR");
    const weight = find("WEIGHT");
    if (!flavour || !weight) return null;
    const v = base?.variants.find((x) => x.isDefault) ?? base?.variants[0];
    try {
      return quoteCustomCake({ flavour, weight, eggPreference: find("EGG_PREFERENCE"), shape: find("SHAPE"), design: find("DESIGN") }, v ? perKgFromVariant(v.sellingPrice, v.weightGrams) : null);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, base, options.data]);

  async function pickImage() {
    setUploadError(undefined);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, allowsEditing: true });
    const asset = res.assets?.[0];
    if (res.canceled || !asset) return;
    const type = asset.mimeType === "image/png" || asset.mimeType === "image/webp" ? asset.mimeType : "image/jpeg";
    const size = asset.fileSize ?? 0;
    if (size > 5 * 1024 * 1024) return setUploadError("Please choose an image under 5 MB.");
    setUploading(true);
    try {
      const uploaded = await api.uploads.upload({ uri: asset.uri, name: asset.fileName ?? "reference.jpg", type }, "CAKE_REFERENCE", size || 1);
      setReference({ url: uploaded.url });
    } catch (e) {
      setUploadError(apiErrors(e)._ ?? "Upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  if (options.isLoading || bases.isLoading) return <Loading />;
  if (!options.data?.FLAVOUR?.length || !options.data.WEIGHT?.length) {
    return (
      <View style={s.pad}>
        <Empty title="Custom cakes are not available in the app right now." />
      </View>
    );
  }
  const missing = STEPS.filter((st) => st.required && options.data?.[st.type]?.length && !picked[st.type]).map((st) => st.title);

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={[s.pad, { paddingBottom: 140 }]}>
        <Text style={s.muted}>Build it step by step. The price updates as you choose.</Text>
        {bases.data && bases.data.length > 1 ? (
          <View style={{ gap: 8 }}>
            <SectionTitle>Cake type</SectionTitle>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {bases.data.map((b) => (
                <Chip key={b.slug} label={b.name} selected={b.slug === base?.slug} onPress={() => setBaseSlug(b.slug)} />
              ))}
            </View>
          </View>
        ) : null}
        {STEPS.map((step, i) =>
          options.data?.[step.type]?.length ? (
            <View key={step.type} style={{ gap: 8 }}>
              <SectionTitle>
                {i + 1}. {step.title}
                {!step.required ? <Text style={{ fontSize: 13, color: colors.neutral[500], fontWeight: "400" }}> optional</Text> : null}
              </SectionTitle>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {options.data[step.type]!.map((o) => (
                  <Chip key={o.id} label={o.name} sub={optionSub(o)} selected={picked[step.type] === o.id} onPress={() => setPicked({ ...picked, [step.type]: picked[step.type] === o.id && !step.required ? undefined : o.id })} />
                ))}
              </View>
            </View>
          ) : null,
        )}
        <SectionTitle>{STEPS.length + 1}. Personal touch</SectionTitle>
        <Field label="Message on cake" maxLength={80} placeholder="Happy Birthday Riya!" value={message} onChangeText={setMessage} hint={`${80 - message.length} characters left`} />
        <View style={{ gap: 6 }}>
          <Text style={s.label}>Reference or photo (optional)</Text>
          {status === "signedIn" ? (
            <Button title={uploading ? "Uploading…" : reference ? "Choose a different photo" : "Choose a photo"} variant="outline" loading={uploading} onPress={pickImage} />
          ) : (
            <Pressable onPress={() => router.push("/login")}>
              <Text style={s.link}>Sign in to upload a photo</Text>
            </Pressable>
          )}
          {uploadError ? <Text style={s.error}>{uploadError}</Text> : null}
          {reference ? <Image source={reference.url} style={{ width: 96, height: 96, borderRadius: radius.md }} /> : null}
        </View>
        <Field label="Instructions for the baker" multiline maxLength={500} placeholder="Colours, theme, candles…" value={instructions} onChangeText={setInstructions} style={[s.input, { minHeight: 90, textAlignVertical: "top" }]} />
      </ScrollView>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#fff", borderTopWidth: 1, borderColor: colors.neutral[200], padding: 12, gap: 8 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
          <Text style={s.muted}>{quote ? `${quote.weightKg} kg${quote.extras.length ? ` + ${quote.extras.length} extras` : ""}` : missing.length ? `Choose: ${missing.join(", ")}` : ""}</Text>
          <Text testID="cake-total" style={{ fontSize: 22, fontWeight: "800" }}>
            {quote ? formatPaise(quote.total) : "—"}
          </Text>
        </View>
        <Button
          title="Add to cart"
          loading={add.isPending}
          disabled={!quote || missing.length > 0 || !base}
          onPress={() => {
            const v = base?.variants.find((x) => x.isDefault) ?? base?.variants[0];
            if (!v || !picked.FLAVOUR || !picked.WEIGHT) return;
            add.mutate(
              {
                variantId: v.id,
                quantity: 1,
                cake: { flavourId: picked.FLAVOUR, weightId: picked.WEIGHT, eggPreferenceId: picked.EGG_PREFERENCE, shapeId: picked.SHAPE, designId: picked.DESIGN, messageOnCake: message.trim() || undefined, referenceImageUrl: reference?.url, instructions: instructions.trim() || undefined },
              },
              {
                onSuccess: () => Alert.alert("Added to cart", "Your cake is in the cart.", [{ text: "Keep browsing" }, { text: "View cart", onPress: () => router.push("/cart") }]),
                onError: (e) => Alert.alert("Couldn't add to cart", errorMessage(e)),
              },
            );
          }}
        />
      </View>
    </View>
  );
}
