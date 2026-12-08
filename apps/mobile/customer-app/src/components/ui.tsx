import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { colors, radius, semantic } from "@/lib/theme";

type ButtonProps = { title: string; onPress?: () => void; variant?: "primary" | "outline" | "ghost"; disabled?: boolean; loading?: boolean; style?: ViewStyle; testID?: string };

export function Button({ title, onPress, variant = "primary", disabled, loading, style, testID }: ButtonProps) {
  const off = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [s.btn, variant === "primary" ? s.btnPrimary : variant === "outline" ? s.btnOutline : s.btnGhost, off && { opacity: 0.5 }, pressed && { opacity: 0.85 }, style]}
    >
      {loading ? <ActivityIndicator color={variant === "primary" ? "#fff" : colors.primary[600]} /> : <Text style={[s.btnText, variant === "primary" ? { color: "#fff" } : { color: colors.neutral[800] }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, error, hint, ...input }: { label: string; error?: string; hint?: string } & TextInputProps) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.neutral[400]} style={[s.input, error ? { borderColor: colors.error[500] } : null, input.editable === false && { backgroundColor: colors.neutral[100] }]} {...input} />
      {error ? <Text style={s.error}>{error}</Text> : hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={s.formError}>
      <Text style={{ color: colors.error[700] }}>{message}</Text>
    </View>
  );
}

export function Chip({ label, selected, onPress, sub }: { label: string; selected?: boolean; onPress?: () => void; sub?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!selected }} onPress={onPress} style={[s.chip, selected && s.chipOn]}>
      <Text style={[s.chipText, selected && { color: colors.primary[700] }]}>{label}</Text>
      {sub ? <Text style={s.chipSub}>{sub}</Text> : null}
    </Pressable>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.section}>{children}</Text>
      {action}
    </View>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={s.empty}>
      <Text style={{ fontWeight: "600", fontSize: 16, textAlign: "center" }}>{title}</Text>
      {children}
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ padding: 40, alignItems: "center" }}>
      <ActivityIndicator color={colors.primary[500]} size="large" />
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: semantic.background },
  pad: { padding: 16, gap: 16 },
  btn: { minHeight: 48, paddingHorizontal: 16, borderRadius: radius.md, alignItems: "center", justifyContent: "center", flexDirection: "row" },
  btnPrimary: { backgroundColor: colors.primary[500] },
  btnOutline: { borderWidth: 1, borderColor: colors.neutral[300], backgroundColor: "#fff" },
  btnGhost: { backgroundColor: "transparent" },
  btnText: { fontSize: 15, fontWeight: "600" },
  label: { fontSize: 14, fontWeight: "500", color: colors.neutral[700] },
  input: { borderWidth: 1, borderColor: colors.neutral[300], borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, color: colors.neutral[900], backgroundColor: "#fff" },
  error: { color: colors.error[700], fontSize: 13 },
  hint: { color: colors.neutral[500], fontSize: 12 },
  formError: { backgroundColor: colors.error[50], padding: 12, borderRadius: radius.md },
  chip: { borderWidth: 1, borderColor: colors.neutral[300], borderRadius: radius.full, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", gap: 6, alignItems: "center", backgroundColor: "#fff" },
  chipOn: { borderColor: colors.primary[500], backgroundColor: colors.primary[50] },
  chipText: { fontSize: 14, color: colors.neutral[800] },
  chipSub: { fontSize: 12, color: colors.neutral[500] },
  sectionRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  section: { fontSize: 20, fontWeight: "700", color: colors.chocolate[700] },
  h1: { fontSize: 26, fontWeight: "800", color: colors.chocolate[700] },
  muted: { color: colors.neutral[600] },
  card: { backgroundColor: "#fff", borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral[200] },
  empty: { padding: 24, borderRadius: radius.lg, backgroundColor: colors.cream[100], alignItems: "center", gap: 12 },
  link: { color: colors.primary[700], fontWeight: "600" },
});
